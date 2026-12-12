/**
 * Card play for the robots: picture the hands it cannot see, many times over,
 * work out the best play for each picture, and play the card that does best
 * across them all. This is the method GIB made standard.
 *
 * The robot sees only what a player in its seat sees: its own cards, dummy
 * once it is down, and every card played so far. From those it knows who has
 * shown out of which suit; from the auction it knows roughly what each hidden
 * hand must look like. Every picture it deals respects all of that.
 */
import { SEATS, SUITS, cardRank, cardSuit, hcp, legalPlays, nextSeat, partnerOf, sideOf, type Card, type Seat, type Suit } from './cards';
import { controllerOf, isDummyVisible, trickWinner, type PlayState, type TrickCard } from './play';
import { chooseCard as simpleCard } from './bot';
import type { Solve } from './dds';
import type { Shape } from './sayc';

export interface ThinkOptions {
  solve: Solve;
  /** What each seat's bidding showed, if anything is known. */
  know?: Record<Seat, Shape>;
  rng?: () => number;
  /** Stop dealing new layouts after this long. */
  budgetMs?: number;
  maxSamples?: number;
  minSamples?: number;
  now?: () => number;
}

export interface Thought { card: Card; samples: number; ms: number }

/** Who played each card so far, worked out by replaying the tricks. */
export function playHistory(p: PlayState): TrickCard[] {
  const out: TrickCard[] = [];
  let seat: Seat = nextSeat(p.contract.declarer);
  let trick: TrickCard[] = [];
  for (const card of p.played) {
    trick.push({ seat, card });
    out.push({ seat, card });
    if (trick.length === 4) { seat = trickWinner(trick, p.contract.strain); trick = []; } else seat = nextSeat(seat);
  }
  return out;
}

/** The suits each seat has shown out of. */
function shownOut(p: PlayState, history: TrickCard[]): Record<Seat, Set<Suit>> {
  const out: Record<Seat, Set<Suit>> = { N: new Set(), E: new Set(), S: new Set(), W: new Set() };
  for (let i = 0; i < history.length; i += 4) {
    const led = cardSuit((history[i] as TrickCard).card);
    for (const tc of history.slice(i, i + 4)) if (cardSuit(tc.card) !== led) out[tc.seat].add(led);
  }
  void p;
  return out;
}

const shuffle = <T>(xs: T[], rng: () => number): T[] => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [xs[i], xs[j]] = [xs[j] as T, xs[i] as T];
  }
  return xs;
};

/** Does this hand, as it was dealt, look like what its bidding showed? */
function plausible(original: readonly Card[], shape: Shape | undefined, slack: number): boolean {
  if (!shape) return true;
  const points = hcp(original);
  if (points < shape.hcp[0] - slack || points > shape.hcp[1] + slack) return false;
  for (const s of SUITS) {
    const n = original.filter((c) => cardSuit(c) === s).length;
    const r = shape.len[s];
    if (n < r[0] - (slack > 1 ? 1 : 0) || n > r[1] + (slack > 1 ? 1 : 0)) return false;
  }
  return true;
}

/**
 * Deal the unseen cards to the hidden seats: the right number each, nobody
 * given a suit they have shown out of, and — as far as luck allows — hands
 * that fit their bidding. If the bidding cannot be matched in a reasonable
 * number of tries it is believed a little less, then not at all: a player may
 * have bid off the system, and a picture is better than none.
 */
function dealHidden(
  unseen: readonly Card[], hidden: readonly Seat[], sizes: Record<Seat, number>, voids: Record<Seat, Set<Suit>>,
  playedBy: Record<Seat, Card[]>, know: Record<Seat, Shape> | undefined, rng: () => number,
  lead: LeadPicture | null = null,
): Record<Seat, Card[]> | null {
  let fallback: Record<Seat, Card[]> | null = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    const slack = attempt < 200 ? 1 : attempt < 320 ? 3 : 99;
    const hands: Record<Seat, Card[]> = { N: [], E: [], S: [], W: [] };
    /* Cards only one hidden seat can hold go first, so they are never stranded. */
    const cards = shuffle([...unseen], rng).sort((a, b) =>
      hidden.filter((h) => !voids[h].has(cardSuit(a))).length - hidden.filter((h) => !voids[h].has(cardSuit(b))).length);
    let ok = true;
    for (const card of cards) {
      const able = hidden.filter((h) => hands[h].length < sizes[h] && !voids[h].has(cardSuit(card)));
      if (able.length === 0) { ok = false; break; }
      /* Weighted by room left, which keeps the deal uniform. */
      const room = able.map((h) => sizes[h] - hands[h].length);
      let pick = rng() * room.reduce((x, y) => x + y, 0);
      let who = able[0] as Seat;
      for (let i = 0; i < able.length; i++) { pick -= room[i] as number; if (pick < 0) { who = able[i] as Seat; break; } }
      hands[who].push(card);
    }
    if (!ok) continue;
    fallback ??= hands;
    if (slack >= 99 || hidden.every((h) => plausible([...hands[h], ...playedBy[h]], know?.[h], slack)
      && (!lead || h !== lead.from || fitsLead([...hands[h], ...playedBy[h]], lead)))) return hands;
  }
  return fallback;
}

/**
 * What an opening lead against no-trump says. A suit nobody bid is led from
 * length: four cards or more, and a spot card (2 to 9) is fourth best, so the
 * leader holds exactly three cards higher than it in the suit — the Rule of
 * Eleven. A small card — the 2, 3, 4 or 5 — also promises an honour (ace,
 * king, queen or jack), in any suit. An honour or the ten is led from a
 * sequence and promises length only. It is how
 * the robots lead and what they take a lead to mean, so their layouts give
 * the leader such a holding, and a defender sees the suit as partner's to
 * set up rather than one of four to choose from.
 */
export interface LeadPicture {
  from: Seat; suit: Suit; honour: boolean;
  /** Fourth best: exactly three cards higher than this rank in the suit. */
  fourth?: number;
}
export function leadPicture(play: PlayState, history: readonly TrickCard[], know?: Record<Seat, Shape>): LeadPicture | null {
  if (play.contract.strain !== 'N') return null;
  const first = history[0];
  if (!first) return null;
  const suit = cardSuit(first.card);
  const small = cardRank(first.card) <= 5;
  const unbid = !SEATS.some((x) => (know?.[x]?.len[suit][0] ?? 0) >= 4);
  if (!unbid && !small) return null;
  const rank = cardRank(first.card);
  return { from: first.seat, suit, honour: small, ...(rank <= 9 ? { fourth: rank } : {}) };
}
/** Whether a hand, as dealt plus as played, holds what the lead promised. */
export function fitsLead(original: readonly Card[], lead: LeadPicture): boolean {
  const suit = original.filter((c) => cardSuit(c) === lead.suit);
  if (suit.length < 4 || (lead.honour && !suit.some((c) => cardRank(c) >= 11))) return false;
  return lead.fourth === undefined || suit.filter((c) => cardRank(c) > (lead.fourth as number)).length === 3;
}

/**
 * Against no-trump, the suit partner led is the defence's to set up: when a
 * defender gets the lead it goes back to it, unless it is a suit this
 * defender bid, or unless something else is clearly better across the
 * layouts (by more than half a trick on average, which is how cashing the
 * setting tricks or a killing switch shows itself).
 */
const RETURN_MARGIN = 0.5;
function partnersSuit(play: PlayState, seat: Seat, history: readonly TrickCard[], know?: Record<Seat, Shape>): Suit | null {
  if (play.contract.strain !== 'N' || play.trick.length !== 0) return null;
  if (sideOf(seat) === sideOf(play.contract.declarer)) return null;
  const first = history[0];
  if (!first || first.seat !== partnerOf(seat)) return null;
  const s = cardSuit(first.card);
  if ((know?.[seat]?.len[s][0] ?? 0) >= 4) return null;
  return play.hands[seat].some((c) => cardSuit(c) === s) ? s : null;
}

/**
 * Standard carding, for a defender choosing between cards that do equally
 * well. The layouts cannot tell such cards apart, so whichever is played
 * costs nothing — and the choice can tell partner something:
 *
 *  - Leading an unbid suit: a small card from a suit with an honour (ace,
 *    king, queen or jack) asks for it back; the highest spot card from a suit
 *    without one is "top of nothing".
 *  - Following to partner's lead: attitude. High encourages (an honour left
 *    in the suit, or a doubleton to ruff in a trump contract); low discourages.
 *  - Following to declarer's lead: count, the first time in the suit. High
 *    then low shows an even number of cards; low shows an odd number.
 *  - The first discard: attitude. A high spot card in a suit with the ace or
 *    king-queen asks for it; otherwise the lowest card of a suit not wanted.
 *
 * Trumps are not signalled with, and declarer does not signal. Returns null
 * where there is no signal to give, leaving the usual choice.
 */
export function carding(play: PlayState, seat: Seat, close: readonly Card[], know?: Record<Seat, Shape>): Card | null {
  const declarer = play.contract.declarer;
  if (sideOf(seat) === sideOf(declarer) || close.length < 2) return null;
  const trump = play.contract.strain === 'N' ? null : play.contract.strain as Suit;
  const hand = play.hands[seat];
  const partner = partnerOf(seat);
  const inSuit = (s: Suit): Card[] => hand.filter((c) => cardSuit(c) === s);
  const has = (s: Suit, ...ranks: number[]): boolean => inSuit(s).some((c) => ranks.includes(cardRank(c)));
  const low = (cs: readonly Card[]): Card => [...cs].sort((a, b) => cardRank(a) - cardRank(b))[0] as Card;
  const high = (cs: readonly Card[]): Card => [...cs].sort((a, b) => cardRank(b) - cardRank(a))[0] as Card;
  const spots = (cs: readonly Card[]): Card[] => cs.filter((c) => cardRank(c) <= 10);
  const history = playHistory(play);

  /* Leading. */
  if (play.trick.length === 0) {
    /* The suit is the layouts' choice; only the card within it is ours. */
    const s = cardSuit(close[0] as Card);
    const same = close.filter((c) => cardSuit(c) === s);
    if (same.length < 2) return null;
    /* From a doubleton, the higher card, whatever the two are: the king from
       king-queen, the eight from eight-seven. */
    const ranks = inSuit(s).map(cardRank).sort((a, b) => b - a);
    if (ranks.length === 2) {
      const top = same.find((c) => cardRank(c) === ranks[0]);
      if (top !== undefined) return top;
    }
    /* Touching honours (or the ten) are led from the top: the king from
       king-queen, the queen from queen-jack, in any suit and at any length. */
    for (const c of [...same].sort((a, b) => cardRank(b) - cardRank(a))) {
      const r = cardRank(c);
      if (r >= 10 && ranks.includes(r - 1) && !ranks.includes(r + 1)) return c;
    }
    if (s === trump) return null;
    /* Only a suit nobody has bid: in a bid suit other leads apply. */
    if (know && SEATS.some((x) => (know[x]?.len[s][0] ?? 0) >= 4)) return null;
    /* Against no-trump, from four or more: fourth best, as partner will read it. */
    const all = inSuit(s).sort((a, b) => cardRank(b) - cardRank(a));
    const fourth = all[3];
    if (play.contract.strain === 'N' && fourth !== undefined && cardRank(fourth) <= 9 && same.includes(fourth)) return fourth;
    const honour = has(s, 14, 13, 12, 11);
    if (honour) return low(same);
    const nothing = spots(same);
    return nothing.length ? high(nothing) : null;
  }

  const led = cardSuit((play.trick[0] as TrickCard).card);
  const following = close.every((c) => cardSuit(c) === led);
  if (following) {
    if (led === trump) return null;
    const leader = (play.trick[0] as TrickCard).seat;
    if (leader === partner) {
      /* Attitude, the first time partner leads the suit. */
      const before = history.slice(0, history.length - play.trick.length);
      if (before.some((t) => t.seat === seat && cardSuit(t.card) === led)) return low(close);
      const ruff = trump !== null && inSuit(led).length === 2 && inSuit(trump).length > 0;
      const encourage = has(led, 14, 13, 12) || ruff;
      const pool = spots(close).length ? spots(close) : [...close];
      return encourage ? high(pool) : low(pool);
    }
    /* Count, the first time declarer's side leads the suit. */
    const before = history.slice(0, history.length - play.trick.length);
    if (before.some((t) => t.seat === seat && cardSuit(t.card) === led)) return low(close);
    const pool = spots(close).length ? spots(close) : [...close];
    return inSuit(led).length % 2 === 0 ? high(pool) : low(pool);
  }

  /* Discarding (not ruffing). */
  if (close.some((c) => cardSuit(c) === trump)) return null;
  const discardedBefore = history.some((t, i) => {
    if (t.seat !== seat) return false;
    const lead = history[i - (i % 4)] as TrickCard;
    return cardSuit(t.card) !== cardSuit(lead.card);
  });
  const wanted = (s: Suit): boolean => has(s, 14) || (has(s, 13) && has(s, 12));
  if (!discardedBefore) {
    const ask = spots(close).filter((c) => wanted(cardSuit(c)) && cardRank(c) >= 6);
    if (ask.length) return high(ask);
  }
  const unwanted = close.filter((c) => !wanted(cardSuit(c)));
  return low(unwanted.length ? unwanted : close);
}

/** The card to play, chosen by sampling the unseen hands. */
export function thinkCard(play: PlayState, seat: Seat, o: ThinkOptions): Thought {
  const now = o.now ?? (() => Date.now());
  const started = now();
  const rng = o.rng ?? Math.random;
  const hand = play.hands[seat];
  const legal = legalPlays(hand, play.trick);
  const done = (card: Card, samples: number): Thought => ({ card, samples, ms: now() - started });
  if (legal.length === 1) return done(legal[0] as Card, 0);

  /* Touching cards are the same card. Solve for one of each run. */
  const viewer = controllerOf(play, seat);
  const dummyUp = isDummyVisible(play);
  const seen = new Set<Seat>([viewer]);
  if (dummyUp) seen.add(play.dummy);
  if (seat === play.dummy) seen.add(play.dummy);
  const hidden = SEATS.filter((s) => !seen.has(s));

  const history = playHistory(play);
  const voids = shownOut(play, history);
  const playedBy: Record<Seat, Card[]> = { N: [], E: [], S: [], W: [] };
  for (const tc of history) playedBy[tc.seat].push(tc.card);

  const known = new Set<Card>([...play.played]);
  for (const s of seen) for (const c of play.hands[s]) known.add(c);
  const unseen: Card[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) unseen.push(c);
  const sizes: Record<Seat, number> = { N: play.hands.N.length, E: play.hands.E.length, S: play.hands.S.length, W: play.hands.W.length };

  const leader = play.trick.length ? (play.trick[0] as TrickCard).seat : seat;
  const trickCards = play.trick.map((t) => t.card);
  const declaring = sideOf(seat) === sideOf(play.contract.declarer);
  const need = play.contract.level + 6;
  /* Tricks from here that reach the goal: the contract, or its defeat. */
  const goal = declaring ? need - play.declarerTricks : 14 - need - play.defenderTricks;

  const lead = leadPicture(play, history, o.know);
  const sum = new Map<Card, number>(legal.map((c) => [c, 0]));
  const made = new Map<Card, number>(legal.map((c) => [c, 0]));
  const full = hand.length >= 12;
  const budget = o.budgetMs ?? (full ? 3500 : 2000);
  const max = o.maxSamples ?? (full ? 24 : hand.length >= 9 ? 40 : 60);
  const min = o.minSamples ?? 5;
  let samples = 0;

  while (samples < max) {
    const elapsed = now() - started;
    if (samples >= min && elapsed > budget) break;
    if (elapsed > budget * 2.5 && samples >= 2) break;
    const dealt = dealHidden(unseen, hidden, sizes, voids, playedBy, o.know, rng, lead && hidden.includes(lead.from) ? lead : null);
    if (!dealt) break;
    const hands: Record<Seat, readonly Card[]> = { N: dealt.N, E: dealt.E, S: dealt.S, W: dealt.W };
    for (const s of seen) hands[s] = play.hands[s];
    let solved;
    try { solved = o.solve(hands, play.contract.strain, leader, trickCards); } catch { break; }
    if (solved.length === 0) break;
    for (const card of legal) {
      /* The solver names one card of each touching run; a neighbour stands for the rest. */
      const suit = cardSuit(card);
      let best: { tricks: number; gap: number } | null = null;
      for (const r of solved) {
        if (cardSuit(r.card) !== suit) continue;
        const gap = Math.abs(cardRank(r.card) - cardRank(card)) + (cardRank(r.card) < cardRank(card) ? 0.5 : 0);
        if (!best || gap < best.gap) best = { tricks: r.tricks, gap };
      }
      const tricks = best?.tricks ?? 0;
      sum.set(card, (sum.get(card) as number) + tricks);
      if (tricks >= goal) made.set(card, (made.get(card) as number) + 1);
    }
    samples++;
  }
  if (samples === 0) return done(simpleCard(play, seat), 0);

  /* Mostly tricks, with a lean towards the plays that make or break the contract. */
  const score = (c: Card): number => (sum.get(c) as number) / samples + 0.75 * (made.get(c) as number) / samples;
  const top = Math.max(...legal.map(score));
  const close = legal.filter((c) => score(c) >= top - 0.04);
  /* Back to partner's suit against no-trump, unless something is clearly better. */
  const back = partnersSuit(play, seat, history, o.know);
  if (back) {
    const inBack = legal.filter((c) => cardSuit(c) === back);
    const best = Math.max(...inBack.map(score));
    if (best >= top - RETURN_MARGIN) {
      const near = inBack.filter((c) => score(c) >= best - 0.04);
      /* With two left, the higher; with more, the lower: partner can tell how many. */
      const left = inBack.length;
      const pick = [...near].sort((a, b) => (left === 2 ? cardRank(b) - cardRank(a) : cardRank(a) - cardRank(b)))[0] as Card;
      return done(pick, samples);
    }
  }
  /* Between plays the layouts cannot separate, a defender signals; otherwise
     common sense breaks the tie: the simple robot's choice if it is among
     them, else the cheapest card. */
  const signal = carding(play, seat, [...close].sort((a, b) => score(b) - score(a)), o.know);
  if (signal !== null) return done(signal, samples);
  const habit = simpleCard(play, seat);
  if (close.includes(habit)) return done(habit, samples);
  return done(close.sort((a, b) => cardRank(a) - cardRank(b))[0] as Card, samples);
}
