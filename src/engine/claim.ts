/**
 * How a robot answers a claim or a concession.
 *
 * Once a player claims, their cards lie face up, so a robot with a say in the
 * claim sees its own hand, dummy and the claimer's: the fourth hand is what is
 * left. Nothing about the cards is unknown, and the question is only how the
 * rest of the hand would go.
 *
 * The answer is semi-strict. After the laws (Law 70), a doubtful point goes
 * against the claimer, and a claim must hold however declarer's side plays
 * the rest, so long as that play is normal. But a player who has just laid
 * their cards down is not playing at random either, so the lines tried leave
 * out the plainly bad: trumps the defenders still hold are drawn first, and
 * once they have none declarer's own are kept for ruffing and cashed last; a
 * ruff goes in high enough not to be overruffed, a trick is won as cheaply as
 * it can be and partner's winner is not overtaken. What is left to chance is
 * the order the side suits are played in, which is where a claim that has
 * not counted its entries or its losers comes unstuck. Each such line is
 * played out against the best defence the solver can find, and the claim
 * stands only if it holds in every one of them.
 *
 * A claim that fails that way is looked at once more with declarer minding
 * their winners: a hand does not give up the lead with a sure winner in it that
 * nothing could get back to, and a losing card is not led while another suit
 * would keep the trick. If every order holds then, the claim stands: a player
 * who claims with a bare king in dummy may be trusted to cash it first.
 *
 * `toDeclarer` is how many of the tricks still to come (the one in progress
 * included) declarer's side takes under the claim, whoever made it.
 */
import { SUITS, cardRank, cardSuit, legalPlays, partnerOf, sideOf, type Card, type Seat, type Suit } from './cards';
import { applyPlay, trickWinner, type PlayState } from './play';
import type { Solve } from './dds';

/** Who is answering: declarer's side, or the defence. */
export type ClaimRole = 'declarer' | 'defence';

export interface ClaimVerdict {
  accept: boolean;
  /** Tricks still to come that declarer's side takes with best play all round. */
  best: number;
  /** The fewest declarer's side took on any of the careless lines tried (defence only). */
  careless: number | null;
  /** How many careless lines were played out. */
  lines: number;
}

export interface JudgeOptions {
  solve: Solve;
  /** Careless lines to try, besides the plain one. */
  lines?: number;
  /** Stop trying more lines after this long: what was tried decides. */
  budgetMs?: number;
  now?: () => number;
}

const left = (p: PlayState): number => 13 - p.declarerTricks - p.defenderTricks;
const declaring = (p: PlayState, s: Seat): boolean => sideOf(s) === sideOf(p.contract.declarer);

/** Tricks still to come for declarer's side, with best play from here by everybody. */
export function bestForDeclarer(p: PlayState, solve: Solve): number {
  const trickCards = p.trick.map((t) => t.card);
  const leader = p.trick[0]?.seat ?? p.turn;
  const solved = solve(p.hands, p.contract.strain, leader, trickCards);
  const most = Math.max(...solved.map((r) => r.tricks));
  /* The solver counts the remaining tricks for the side on play. */
  return declaring(p, p.turn) ? most : left(p) - most;
}

/** The defence's card: the one the solver says holds declarer to the fewest tricks. */
function defenceCard(p: PlayState, solve: Solve): Card {
  const legal = legalPlays(p.hands[p.turn], p.trick);
  if (legal.length === 1) return legal[0] as Card;
  const solved = solve(p.hands, p.contract.strain, p.trick[0]?.seat ?? p.turn, p.trick.map((t) => t.card))
    .filter((r) => legal.includes(r.card));
  if (solved.length === 0) return legal[0] as Card;
  const most = Math.max(...solved.map((r) => r.tricks));
  /* Of the cards that do best, the lowest: it gives nothing away. */
  return solved.filter((r) => r.tricks === most).map((r) => r.card).sort((a, b) => cardRank(a) - cardRank(b))[0] as Card;
}

/** The card winning the trick so far, and who played it. */
function winning(p: PlayState): { seat: Seat; card: Card } | null {
  if (p.trick.length === 0) return null;
  const seat = trickWinner(p.trick, p.contract.strain);
  return p.trick.find((t) => t.seat === seat) ?? null;
}

/** Whether `c` would take the trick from `w`, the card winning it so far. */
const beats = (c: Card, w: Card, trump: string): boolean => {
  const cs = cardSuit(c);
  const ws = cardSuit(w);
  if (cs === ws) return cardRank(c) > cardRank(w);
  return cs === trump && ws !== trump;
};

/** The cards the defenders still hold. */
const defenders = (p: PlayState): Card[] =>
  (['N', 'E', 'S', 'W'] as Seat[]).filter((s) => !declaring(p, s)).flatMap((s) => p.hands[s]);

/** Whether no defender can beat `c` in its own suit. */
const isWinner = (p: PlayState, c: Card): boolean =>
  !defenders(p).some((d) => cardSuit(d) === cardSuit(c) && cardRank(d) > cardRank(c));

/** Whether a lead of this suit by the hand on lead is won by one hand of declarer's side or the other. */
const holds = (p: PlayState, s: Suit): boolean =>
  [...p.hands[p.turn], ...p.hands[partnerOf(p.turn)]].some((c) => cardSuit(c) === s && isWinner(p, c));

/**
 * The winner to cash before `card` is led, if leading it would leave this hand
 * for good with a winner still in it. Even a careless player does not walk
 * away from a bare king in dummy. Only for when the defenders have no trumps.
 */
function strandedBy(p: PlayState, card: Card): Card | null {
  const hand = p.hands[p.turn];
  const partner = p.hands[partnerOf(p.turn)];
  const wins = (c: Card): boolean => isWinner(p, c);
  const across = (s: Suit): Card[] => partner.filter((c) => cardSuit(c) === s);
  /* The lead stays here if the card wins and partner has nothing that must go over it. */
  const over = across(cardSuit(card));
  if (wins(card) && (over.length === 0 || over.some((c) => cardRank(c) < cardRank(card)))) return null;
  const rest = hand.filter((c) => c !== card && wins(c));
  /* A winner partner can lead to is a way back. */
  if (rest.some((c) => across(cardSuit(c)).length > 0)) return null;
  return rest.sort((a, b) => cardRank(b) - cardRank(a))[0] ?? null;
}

/**
 * A plain, careless line for declarer's side. Leading, it cashes the top card
 * of the first suit in `order` it still holds. Following suit it plays from the
 * top when `topDown` (cashing without a thought for entries or blockages), or
 * else wins as cheaply as it can, or plays low when partner has the trick.
 * Out of the suit it ruffs if that wins the trick, or throws its lowest card.
 * `minding`, it cashes what it would otherwise strand, and leads losers last.
 */
function carelessCard(p: PlayState, order: readonly Suit[], topDown: boolean, minding = false): Card {
  const hand = p.hands[p.turn];
  const legal = legalPlays(hand, p.trick);
  if (legal.length === 1) return legal[0] as Card;
  const low = (cs: Card[]): Card => [...cs].sort((a, b) => cardRank(a) - cardRank(b))[0] as Card;
  const high = (cs: Card[]): Card => [...cs].sort((a, b) => cardRank(b) - cardRank(a))[0] as Card;
  const trump = p.contract.strain;
  /* The defenders' trumps: drawn first, and not ruffed under. */
  const theirTrumps = trump === 'N' ? [] : (['N', 'E', 'S', 'W'] as Seat[])
    .filter((s) => !declaring(p, s)).flatMap((s) => p.hands[s].filter((c) => cardSuit(c) === trump));
  if (p.trick.length === 0) {
    if (theirTrumps.length > 0 && hand.some((c) => cardSuit(c) === trump)) {
      return high(hand.filter((c) => cardSuit(c) === trump));
    }
    const held = order.filter((s) => hand.some((c) => cardSuit(c) === s));
    const mind = minding && theirTrumps.length === 0;
    const suit = (mind ? held.find((s) => holds(p, s)) : undefined) ?? held[0] as Suit;
    const card = high(hand.filter((c) => cardSuit(c) === suit));
    return (mind ? strandedBy(p, card) : null) ?? card;
  }
  const led = cardSuit((p.trick[0] as { card: Card }).card);
  const w = winning(p) as { seat: Seat; card: Card };
  /* Partner's card is only as good as the trick is safe: a defender still to
     play who can beat it means the trick still needs winning. */
  const toPlay = (['N', 'E', 'S', 'W'] as Seat[]).filter((s) => !declaring(p, s) && !p.trick.some((t) => t.seat === s));
  const canBeat = (s: Seat, card: Card): boolean => {
    const follow = p.hands[s].filter((c) => cardSuit(c) === led);
    return (follow.length ? follow : p.hands[s]).some((c) => beats(c, card, trump));
  };
  /* A card that takes the trick whatever the defenders still to play hold. */
  const sure = (card: Card): boolean => !toPlay.some((s) => canBeat(s, card));
  const partnerHas = w.seat === partnerOf(p.turn) && sure(w.card);
  const following = legal.every((c) => cardSuit(c) === led);
  if (following) {
    if (topDown) return high(legal);
    if (partnerHas) return low(legal);
    /* Win it for certain as cheaply as possible; if it cannot be won for
       certain, nothing is thrown away trying. */
    const winners = legal.filter((c) => beats(c, w.card, trump) && sure(c));
    return winners.length ? low(winners) : low(legal);
  }
  if (!partnerHas && trump !== 'N') {
    const ruffs = legal.filter((c) => cardSuit(c) === trump && beats(c, w.card, trump));
    /* High enough that a defender still to play cannot overruff, if it can be. */
    const safe = ruffs.filter(sure);
    if (safe.length) return low(safe);
    if (ruffs.length) return low(ruffs);
  }
  const throws = legal.filter((c) => cardSuit(c) !== trump);
  return low(throws.length ? throws : legal);
}

/** Play the hand out: declarer's side carelessly, the defence as well as it can. */
function playOut(p: PlayState, solve: Solve, order: readonly Suit[], topDown: boolean, minding = false): number {
  let q = p;
  const start = q.declarerTricks;
  while (left(q) > 0) {
    const seat = q.turn;
    const card = declaring(q, seat) ? carelessCard(q, order, topDown, minding) : defenceCard(q, solve);
    q = applyPlay(q, seat, card);
  }
  return q.declarerTricks - start;
}

/** A fixed shuffle for a given seed, so the same claim is always judged the same way. */
function orders(p: PlayState, n: number): Suit[][] {
  const trump = p.contract.strain;
  const out: Suit[][] = [];
  /* The plain line first: trumps drawn first, then the other suits. */
  const plain = trump === 'N' ? [...SUITS].reverse() : [trump as Suit, ...[...SUITS].reverse().filter((s) => s !== trump)];
  out.push(plain);
  /* Then other orders, side suits before trumps among them: a claimer who has
     not said "drawing trumps" may be ruffed (Law 70C). */
  let seed = p.played.reduce((a, c) => (a * 31 + c + 7) >>> 0, 17);
  const rand = (): number => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 2 ** 32; };
  const seen = new Set([plain.join('')]);
  for (let tries = 0; out.length < n + 1 && tries < 200; tries++) {
    const o = [...SUITS];
    for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [o[i], o[j]] = [o[j] as Suit, o[i] as Suit]; }
    if (seen.has(o.join(''))) continue;
    seen.add(o.join(''));
    out.push(o);
  }
  /* With the defenders out of trumps, declarer's own are kept for ruffing
     and cashed last: nobody claims and then throws their ruffers away. */
  const theirs = trump !== 'N' && (['N', 'E', 'S', 'W'] as Seat[])
    .some((s) => !declaring(p, s) && p.hands[s].some((c) => cardSuit(c) === trump));
  if (trump !== 'N' && !theirs) {
    const last = out.map((o) => [...o.filter((x) => x !== trump), trump as Suit]);
    return last.filter((o, i) => last.findIndex((x) => x.join('') === o.join('')) === i);
  }
  return out;
}

export function judgeClaim(p: PlayState, toDeclarer: number, role: ClaimRole, o: JudgeOptions): ClaimVerdict {
  const best = bestForDeclarer(p, o.solve);
  /* Declarer's side being offered tricks: it takes them if they are at least
     what best play would bring. It needs no protecting from its own claim. */
  if (role === 'declarer') return { accept: toDeclarer >= best, best, careless: null, lines: 0 };
  /* The defence: never more than declarer could make even with perfect play. */
  if (toDeclarer > best) return { accept: false, best, careless: null, lines: 0 };
  const now = o.now ?? (() => Date.now());
  const until = now() + (o.budgetMs ?? 4000);
  let fewest = left(p);
  let lines = 0;
  const all = orders(p, o.lines ?? 7);
  /* The careless lines first; if one of them fails, the same with winners minded. */
  for (const minding of [false, true]) {
    let holding = true;
    fewest = left(p);
    for (const order of all) {
      const made = playOut(p, o.solve, order, false, minding);
      lines++;
      fewest = Math.min(fewest, made);
      if (made < toDeclarer) { holding = false; break; }
      if (now() > until) break;
    }
    if (holding) return { accept: true, best, careless: fewest, lines };
  }
  return { accept: false, best, careless: fewest, lines };
}

/* Exported for the tests: the careless line on its own. */
export const _test = { carelessCard, playOut, orders };
