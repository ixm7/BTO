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
  /** The reason given with the answer; a function where it depends on the cards. */
  why: string | ((v: Hand) => string);
}

export interface Spot {
  id: string;
  /** The auction so far. The player is always South, and the dealer where nobody has called yet. */
  auction: { seat: Seat; call: Call; alert?: string }[];
  kinds: Kind[];
  /** What another call would have told partner; null if it has no meaning worth naming. */
  shows(call: Call): string | null;
}

/** A question answered with a card from the hand: a lead or a discard. */
export interface CardKind {
  id: string;
  weight: number;
  fits(v: Hand, cards: readonly Card[]): boolean;
  /** The cards that are right, the best first. */
  right(cards: readonly Card[]): Card[];
  why(cards: readonly Card[]): string;
}
export interface CardSpot {
  id: string;
  asks: 'card';
  /** The whole auction, where it matters. South leads. */
  auction: Spot['auction'];
  /** What is going on, in words. */
  scene: string;
  question: string;
  /** Partner's discard, where that is what has to be read. */
  partner?: Card;
  /** A hand part-way through the play: how many cards, and which are elsewhere. */
  deal?: { size: number; gone: (c: Card) => boolean };
  kinds: CardKind[];
  /** What is wrong with another card. */
  shows(card: Card, cards: readonly Card[]): string;
}

export type AnySpot = Spot | CardSpot;
export type CallQuestion = { spot: Spot; kind: Kind; hand: Card[] };
export type CardQuestion = { spot: CardSpot; kind: CardKind; hand: Card[] };
export type Question = CallQuestion | CardQuestion;
export const isCardSpot = (s: AnySpot): s is CardSpot => 'asks' in s;
export const asksCard = (q: Question): q is CardQuestion => isCardSpot(q.spot);

export const bid = (level: number, strain: Strain): Call => ({ type: 'bid', level, strain });
export const PASSED: Call = { type: 'pass' };
export const DOUBLED: Call = { type: 'double' };

export const sameCall = (a: Call, b: Call): boolean =>
  a.type === b.type && (a.type !== 'bid' || (b.type === 'bid' && a.level === b.level && a.strain === b.strain));

/** Whether a call is right for the hand. */
export const reason = (k: Kind, v: Hand): string => (typeof k.why === 'string' ? k.why : k.why(v));
export const isRight = (q: CallQuestion, c: Call): boolean => sameCall(c, q.kind.call) || !!q.kind.also?.(c, viewOf(q.hand));

export const callText = (c: Call): string =>
  c.type === 'bid' ? `${c.level}${SUIT_SYMBOLS[c.strain]}` : c.type === 'pass' ? 'Pass' : c.type === 'double' ? 'Double' : 'Redouble';

/** Thirteen cards off a shuffled pack. */
function dealt(rand: () => number, size = 13, gone?: (c: Card) => boolean): Card[] {
  const pack: Card[] = [];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) if (!gone?.(makeCard(s, r))) pack.push(makeCard(s, r));
  for (let i = 0; i < size; i++) {
    const j = i + Math.floor(rand() * (pack.length - i));
    [pack[i], pack[j]] = [pack[j] as Card, pack[i] as Card];
  }
  return pack.slice(0, size);
}

/** A hand of this kind, or null if none turned up. */
export function handFor(kind: Kind | CardKind, rand: () => number, deal?: CardSpot['deal'], tries = 400_000): Card[] | null {
  for (let i = 0; i < tries; i++) {
    const hand = dealt(rand, deal?.size, deal?.gone);
    if (kind.fits(viewOf(hand), hand)) return hand;
  }
  return null;
}

/**
 * The questions of one quiz. Every kind of hand is asked once before any is
 * asked again, the likelier ones first in the draw, so ten questions cover
 * the topic instead of asking the commonest hand five times.
 */
export function makeQuiz(spots: readonly AnySpot[], count: number, rand: () => number = Math.random): Question[] {
  const all = spots.flatMap((spot) => (spot.kinds as (Kind | CardKind)[]).map((kind) => ({ spot, kind })));
  const picked: { spot: AnySpot; kind: Kind | CardKind }[] = [];
  while (picked.length < count) {
    picked.push(...all.map((x) => ({ x, key: rand() ** (1 / x.kind.weight) })).sort((a, b) => b.key - a.key)
      .slice(0, count - picked.length).map((k) => k.x));
  }
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [picked[i], picked[j]] = [picked[j] as typeof picked[0], picked[i] as typeof picked[0]];
  }
  return picked.flatMap(({ spot, kind }) => { const hand = handFor(kind, rand, isCardSpot(spot) ? spot.deal : undefined); return hand ? [{ spot, kind, hand } as Question] : []; });
}

const WORD: Record<Suit, [string, string]> = { S: ['spade', 'spades'], H: ['heart', 'hearts'], D: ['diamond', 'diamonds'], C: ['club', 'clubs'] };
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen'];

/** "Five spades, five hearts, two diamonds, one club, and 9 high-card points." */
export function describe(v: Hand): string {
  const parts = (['S', 'H', 'D', 'C'] as Suit[]).map((s) => `${NUMBER[v.len[s]]} ${WORD[s][v.len[s] === 1 ? 0 : 1]}`);
  const text = `${parts.join(', ')}, and ${v.hcp} high-card point${v.hcp === 1 ? '' : 's'}.`;
  return text[0]!.toUpperCase() + text.slice(1);
}
