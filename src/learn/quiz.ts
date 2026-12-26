/**
 * Quiz hands, dealt as they are needed.
 *
 * A topic is a set of spots: a point in an auction where the player has to
 * call. Each spot lists the kinds of hand it asks about, and for each the one
 * right call and why. A hand is found by dealing until one of that kind turns
 * up, which takes a few thousandths of a second, so nothing is stored.
 *
 * The kinds leave gaps between them on purpose. A hand that good players
 * would argue about fits none of them, and is never asked.
 */
import { SUITS, SUIT_SYMBOLS, makeCard, type Card, type Seat, type Strain, type Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import { viewOf } from '../engine/sayc';

export type Hand = ReturnType<typeof viewOf>;

export interface Kind {
  id: string;
  call: Call;
  /** How often to ask it, beside the others of the topic. */
  weight: number;
  fits(v: Hand): boolean;
  /** Another call that is just as good. */
  also?(c: Call, v: Hand): boolean;
  /** Why this is the call, to follow a line saying what the hand is. */
  why: string;
}

export interface Spot {
  id: string;
  /** The auction so far. The player is always South, and the dealer where nobody has called yet. */
  auction: { seat: Seat; call: Call; alert?: string }[];
  kinds: Kind[];
  /** What another call would have told partner; null if it has no meaning worth naming. */
  shows(call: Call): string | null;
}

export interface Question { spot: Spot; kind: Kind; hand: Card[] }

export const bid = (level: number, strain: Strain): Call => ({ type: 'bid', level, strain });
export const PASSED: Call = { type: 'pass' };
export const DOUBLED: Call = { type: 'double' };

export const sameCall = (a: Call, b: Call): boolean =>
  a.type === b.type && (a.type !== 'bid' || (b.type === 'bid' && a.level === b.level && a.strain === b.strain));

/** Whether a call is right for the hand. */
export const isRight = (q: Question, c: Call): boolean => sameCall(c, q.kind.call) || !!q.kind.also?.(c, viewOf(q.hand));

export const callText = (c: Call): string =>
  c.type === 'bid' ? `${c.level}${SUIT_SYMBOLS[c.strain]}` : c.type === 'pass' ? 'Pass' : c.type === 'double' ? 'Double' : 'Redouble';

/** Thirteen cards off a shuffled pack. */
function dealt(rand: () => number): Card[] {
  const pack: Card[] = [];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) pack.push(makeCard(s, r));
  for (let i = 0; i < 13; i++) {
    const j = i + Math.floor(rand() * (52 - i));
    [pack[i], pack[j]] = [pack[j] as Card, pack[i] as Card];
  }
  return pack.slice(0, 13);
}

/** A hand of this kind, or null if none turned up. */
export function handFor(kind: Kind, rand: () => number, tries = 400_000): Card[] | null {
  for (let i = 0; i < tries; i++) {
    const hand = dealt(rand);
    if (kind.fits(viewOf(hand))) return hand;
  }
  return null;
}

/**
 * The questions of one quiz. Every kind of hand is asked once before any is
 * asked again, the likelier ones first in the draw, so ten questions cover
 * the topic instead of asking the commonest hand five times.
 */
export function makeQuiz(spots: readonly Spot[], count: number, rand: () => number = Math.random): Question[] {
  const all = spots.flatMap((spot) => spot.kinds.map((kind) => ({ spot, kind })));
  const picked: { spot: Spot; kind: Kind }[] = [];
  while (picked.length < count) {
    picked.push(...all.map((x) => ({ x, key: rand() ** (1 / x.kind.weight) })).sort((a, b) => b.key - a.key)
      .slice(0, count - picked.length).map((k) => k.x));
  }
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [picked[i], picked[j]] = [picked[j] as typeof picked[0], picked[i] as typeof picked[0]];
  }
  return picked.flatMap(({ spot, kind }) => { const hand = handFor(kind, rand); return hand ? [{ spot, kind, hand }] : []; });
}

const WORD: Record<Suit, [string, string]> = { S: ['spade', 'spades'], H: ['heart', 'hearts'], D: ['diamond', 'diamonds'], C: ['club', 'clubs'] };
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen'];

/** "Five spades, five hearts, two diamonds, one club, and 9 high-card points." */
export function describe(v: Hand): string {
  const parts = (['S', 'H', 'D', 'C'] as Suit[]).map((s) => `${NUMBER[v.len[s]]} ${WORD[s][v.len[s] === 1 ? 0 : 1]}`);
  const text = `${parts.join(', ')}, and ${v.hcp} high-card point${v.hcp === 1 ? '' : 's'}.`;
  return text[0]!.toUpperCase() + text.slice(1);
}
