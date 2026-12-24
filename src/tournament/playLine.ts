/**
 * A line of play on a finished deal: a contract picked from the solver's box,
 * and the cards played in it so far, for a reader to walk through card by
 * card. Only the arithmetic; the solver's answers are handed in.
 */
import { cardRank, cardSuit, legalPlays, sideOf, type Card, type Seat, type Side, type Strain } from '../engine/cards';
import { applyPlay, isPlayOver, startPlay, trickWinner, type PlayState, type TrickCard } from '../engine/play';
import type { Solved } from '../engine/dds';
import type { Hands } from '../engine/deal';
import type { Square } from './doubleDummy';

/** The play as it stands after these cards. The level is no matter: only tricks are counted. */
export function lineAt(hands: Hands, square: Square, played: readonly Card[]): PlayState {
  let p = startPlay({ level: 1, strain: square[1] as Strain, declarer: square[0] as Seat, doubled: 0 }, hands);
  for (const c of played) p = applyPlay(p, p.turn, c);
  return p;
}

/** Tricks a side has in. */
export const tricksOf = (p: PlayState, side: Side): number =>
  (side === sideOf(p.contract.declarer) ? p.declarerTricks : p.defenderTricks);

/**
 * For each card the player on turn may play, the tricks their side ends up
 * with, best play by everyone from there: what is in already, and what the
 * solver says is still to come. Of cards that are as good as each other, a
 * king and queen together, the solver answers for the highest alone, so each
 * card it leaves out goes by the next one up that it did not.
 */
export function lineTotals(p: PlayState, solved: readonly Solved[]): Map<Card, number> {
  const have = tricksOf(p, sideOf(p.turn));
  const out = new Map<Card, number>();
  for (const card of legalPlays(p.hands[p.turn], p.trick)) {
    const by = solved.filter((s) => cardSuit(s.card) === cardSuit(card) && cardRank(s.card) >= cardRank(card))
      .sort((a, b) => cardRank(a.card) - cardRank(b.card))[0];
    if (by) out.set(card, have + by.tricks);
  }
  return out;
}

/** The card to play on with: the lowest of those that give nothing away. */
export function bestCard(totals: ReadonlyMap<Card, number>): Card | null {
  const top = Math.max(...totals.values());
  return [...totals].filter(([, n]) => n === top).map(([c]) => c).sort((a, b) => cardRank(a) - cardRank(b))[0] ?? null;
}

/** The tricks so far, the one in progress last. */
export function lineTricks(hands: Hands, square: Square, played: readonly Card[]): { cards: TrickCard[]; winner: Seat | null }[] {
  const out: { cards: TrickCard[]; winner: Seat | null }[] = [];
  let p = lineAt(hands, square, []);
  for (const card of played) {
    if (p.trick.length === 0) out.push({ cards: [], winner: null });
    const now = out[out.length - 1]!;
    now.cards.push({ seat: p.turn, card });
    if (now.cards.length === 4) now.winner = trickWinner(now.cards, square[1] as string);
    p = applyPlay(p, p.turn, card);
  }
  return out;
}
