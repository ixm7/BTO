import { describe, expect, it } from 'vitest';
import { makeCard, type Card, type Seat, type Suit } from '../src/engine/cards';
import { applyPlay, startPlay, type PlayState } from '../src/engine/play';
import { carding } from '../src/engine/playEngine';
import type { Shape } from '../src/engine/sayc';

/* "KQ43.432.432.432" — spades, hearts, diamonds, clubs; T for ten. */
const cards = (text: string): Card[] => text.split('.').flatMap((holding, i) =>
  [...holding].map((ch) => makeCard((['S', 'H', 'D', 'C'] as Suit[])[i] as Suit, '23456789TJQKA'.indexOf(ch) + 2)));
const C = (text: string): Card => cards(text.length === 2 ? text : text)[0] as Card;
const S = (r: string) => C(`${r}...`); const H = (r: string) => C(`.${r}..`); const D = (r: string) => C(`..${r}.`); const K = (r: string) => C(`...${r}`);

/* South plays 4♠; West leads. Dummy is North. */
const deal = (e: string, s: string) => ({
  N: cards('KQ43.432.432.432'), S: cards(s), W: cards('76.QJT9.QJT9.QJ5'), E: cards(e),
});
const fresh = (e = '52.876.876.T9876', s = 'AJT98.AK5.AK5.AK'): PlayState =>
  startPlay({ level: 4, strain: 'S', declarer: 'S', doubled: 0 }, deal(e, s) as never);
const play = (p: PlayState, ...moves: [Seat, Card][]): PlayState => moves.reduce((q, [seat, c]) => applyPlay(q, seat, c), p);

describe('standard carding, between cards that do equally well', () => {
  it('leads low from a suit with an honour, top of nothing from one without', () => {
    expect(carding(fresh(), 'W', [D('T'), D('9')])).toBe(D('9'));
    /* East on lead (as if it had won a trick): no honour in clubs. */
    const p = { ...fresh(), turn: 'E' } as PlayState;
    expect(carding(p, 'E', [K('8'), K('6')])).toBe(K('8'));
  });

  it('leaves leads in a suit somebody bid to the usual choice', () => {
    const know = { N: { hcp: [0, 37], len: { S: [0, 13], H: [0, 13], D: [0, 13], C: [5, 13] } } } as unknown as Record<Seat, Shape>;
    const p = { ...fresh(), turn: 'E' } as PlayState;
    expect(carding(p, 'E', [K('8'), K('6')], know)).toBeNull();
  });

  it('attitude on partner\'s lead: high with an honour, low without', () => {
    /* West leads the ♥Q, dummy plays low. East with K76 encourages; with 876 discourages. */
    const withKing = play(fresh('52.K76.876.T9876', 'AJT98.A85.AK5.AK'), ['W', H('Q')], ['N', H('2')]);
    expect(carding(withKing, 'E', [H('7'), H('6')])).toBe(H('7'));
    const without = play(fresh(), ['W', H('Q')], ['N', H('2')]);
    expect(carding(without, 'E', [H('8'), H('7'), H('6')])).toBe(H('6'));
  });

  it('count when declarer leads: high from an even number, low from an odd', () => {
    /* Trick one: West's ♥Q is won by South's ace. South leads the ♦A. */
    const p = play(fresh(), ['W', H('Q')], ['N', H('2')], ['E', H('6')], ['S', H('A')], ['S', D('A')]);
    /* West has four diamonds: high. */
    expect(carding(p, 'W', [D('T'), D('9')])).toBe(D('T'));
    /* East has three: low. */
    const q = play(p, ['W', D('9')], ['N', D('2')]);
    expect(carding(q, 'E', [D('8'), D('7'), D('6')])).toBe(D('6'));
  });

  it('the first discard asks for a suit with the ace, otherwise throws the lowest card of a suit not wanted', () => {
    const at = (eClubs: string): PlayState => ({
      contract: { level: 4, strain: 'S', declarer: 'S', doubled: 0 }, dummy: 'N',
      hands: { N: [], S: [], W: [], E: cards(`52.876..${eClubs}`) },
      trick: [{ seat: 'S', card: D('A') }, { seat: 'W', card: D('9') }, { seat: 'N', card: D('2') }],
      lastTrick: null, lastWinner: null, turn: 'E', played: [D('A'), D('9'), D('2')],
      declarerTricks: 0, defenderTricks: 0, cardsPlayed: 3,
    } as unknown as PlayState);
    expect(carding(at('A9876'), 'E', [K('9'), H('6')])).toBe(K('9'));
    expect(carding(at('T9876'), 'E', [K('9'), H('6')])).toBe(H('6'));
  });

  it('does not signal for declarer, nor with trumps', () => {
    expect(carding(fresh(), 'S', [D('5'), D('K')])).toBeNull();
    const p = play(fresh(), ['W', H('Q')], ['N', H('2')], ['E', H('6')], ['S', H('A')], ['S', S('A')]);
    expect(carding(p, 'W', [S('7'), S('6')])).toBeNull();
  });
});
