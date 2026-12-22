/**
 * How a robot answers a claim or a concession.
 *
 * Once a player claims, their cards lie face up, so a robot with a say in the
 * claim sees its own hand, dummy and the claimer's: the fourth hand is what is
 * left. Nothing about the cards is unknown, and the question is only how the
 * rest of the hand would go.
 *
 * The answer follows the laws of bridge (Law 70): a doubtful point goes
 * against the claimer, and a claim must hold however declarer's side plays
 * the rest, so long as that play is normal — careless or inferior, but not
 * irrational. So the claimer's side is played out a number of plain, careless
 * ways — cashing winners from the top in some order, ruffing when it can,
 * throwing its lowest card — against the best defence the solver can find,
 * and the claim stands only if it holds in every one of them.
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

/**
 * A plain, careless line for declarer's side. Leading, it cashes the top card
 * of the first suit in `order` it still holds. Following suit it plays from the
 * top when `topDown` (cashing without a thought for entries or blockages), or
 * else wins as cheaply as it can, or plays low when partner has the trick.
 * Out of the suit it ruffs if that wins the trick, or throws its lowest card.
 */
function carelessCard(p: PlayState, order: readonly Suit[], topDown: boolean): Card {
  const hand = p.hands[p.turn];
  const legal = legalPlays(hand, p.trick);
  if (legal.length === 1) return legal[0] as Card;
  const low = (cs: Card[]): Card => [...cs].sort((a, b) => cardRank(a) - cardRank(b))[0] as Card;
  const high = (cs: Card[]): Card => [...cs].sort((a, b) => cardRank(b) - cardRank(a))[0] as Card;
  const trump = p.contract.strain;
  if (p.trick.length === 0) {
    const suit = order.find((s) => hand.some((c) => cardSuit(c) === s)) as Suit;
    return high(hand.filter((c) => cardSuit(c) === suit));
  }
  const led = cardSuit((p.trick[0] as { card: Card }).card);
  const w = winning(p) as { seat: Seat; card: Card };
  const partnerHas = w.seat === partnerOf(p.turn);
  const following = legal.every((c) => cardSuit(c) === led);
  if (following) {
    if (topDown) return high(legal);
    if (partnerHas) return low(legal);
    const winners = legal.filter((c) => beats(c, w.card, trump));
    return winners.length ? low(winners) : low(legal);
  }
  if (!partnerHas && trump !== 'N') {
    const ruffs = legal.filter((c) => cardSuit(c) === trump && beats(c, w.card, trump));
    if (ruffs.length) return low(ruffs);
  }
  const throws = legal.filter((c) => cardSuit(c) !== trump);
  return low(throws.length ? throws : legal);
}

/** Play the hand out: declarer's side carelessly, the defence as well as it can. */
function playOut(p: PlayState, solve: Solve, order: readonly Suit[], topDown: boolean): number {
  let q = p;
  const start = q.declarerTricks;
  while (left(q) > 0) {
    const seat = q.turn;
    const card = declaring(q, seat) ? carelessCard(q, order, topDown) : defenceCard(q, solve);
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
  for (const order of orders(p, o.lines ?? 7)) {
    for (const topDown of [false, true]) {
      const made = playOut(p, o.solve, order, topDown);
      lines++;
      fewest = Math.min(fewest, made);
      if (made < toDeclarer) return { accept: false, best, careless: fewest, lines };
    }
    if (now() > until) break;
  }
  return { accept: true, best, careless: fewest, lines };
}

/* Exported for the tests: the careless line on its own. */
export const _test = { carelessCard, playOut, orders };
