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

  it('leads the top of touching honours, from a doubleton or longer, bid or not', () => {
    /* West holds KQ doubleton in clubs here. */
    const p = startPlay({ level: 4, strain: 'S', declarer: 'S', doubled: 0 }, {
      N: cards('KQ43.432.432.432'), S: cards('AJT98.AK5.AK5.A5'), W: cards('76.QJT9.QJT9.KQ'), E: cards('52.876.876.JT9876'),
    } as never);
    expect(carding(p, 'W', [K('Q'), K('K')])).toBe(K('K'));
    /* QJT9: the queen, not the nine. */
    expect(carding(p, 'W', [H('9'), H('T'), H('J'), H('Q')])).toBe(H('Q'));
    const know = { N: { hcp: [0, 37], len: { S: [0, 13], H: [0, 13], D: [0, 13], C: [5, 13] } } } as unknown as Record<Seat, Shape>;
    expect(carding(p, 'W', [K('Q'), K('K')], know)).toBe(K('K'));
    /* Any doubleton: the higher card, in a bid suit too. */
    const small = startPlay({ level: 4, strain: 'S', declarer: 'S', doubled: 0 }, {
      N: cards('KQ43.432.432.432'), S: cards('AJT98.AK5.AK5.AK'), W: cards('76.QJT9.QJT9.Q87'), E: cards('52.876.876.JT965'),
    } as never);
    expect(carding(small, 'W', [S('6'), S('7')])).toBe(S('7'));
    expect(carding(small, 'W', [S('6'), S('7')], know)).toBe(S('7'));
    /* Only cards the layouts rate equal are considered: with the queen not among them, low as before. */
    expect(carding(fresh(), 'W', [D('T'), D('9')])).toBe(D('9'));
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

import { fitsLead, leadPicture, playHistory, thinkCard } from '../src/engine/playEngine';
import { cardSuit } from '../src/engine/cards';

describe('against no-trump: reading partner\'s lead and returning it', () => {
  /* 3NT by South; West leads. "KJ842" etc.: spades first. */
  const nt = (w = 'KJ842.QJ9.T98.76', e = 'A5.8765.765.Q985', s = 'Q73.AK4.AKQ4.KJ3'): PlayState =>
    startPlay({ level: 3, strain: 'N', declarer: 'S', doubled: 0 }, {
      N: cards('T96.T32.J32.AT42'), E: cards(e), S: cards(s), W: cards(w),
    } as never);

  it('leads fourth best from four or more in a suit nobody bid', () => {
    /* KJ842: the fourth best is the 4, whichever of the spot cards the layouts rate equal. */
    expect(carding(nt(), 'W', [S('8'), S('4'), S('2')])).toBe(S('4'));
    /* If the layouts rule the 4 out, the usual choice: low from an honour. */
    expect(carding(nt(), 'W', [S('8'), S('2')])).toBe(S('2'));
  });

  it('a small lead is from four or more with an honour; any lead in an unbid suit from four or more', () => {
    const small = play(nt(), ['W', S('4')]);
    expect(leadPicture(small, playHistory(small))).toEqual({ from: 'W', suit: 'S', honour: true, fourth: 4 });
    const four = { from: 'W' as Seat, suit: 'S' as Suit, honour: true, fourth: 4 };
    expect(fitsLead(cards('KJ842...'), four)).toBe(true);          // K, J, 8 above the 4
    expect(fitsLead(cards('9842...'), four)).toBe(false);          // no honour
    expect(fitsLead(cards('K84...'), four)).toBe(false);           // three cards
    expect(fitsLead(cards('AKJ84...'), four)).toBe(false);         // four higher: the 4 is fifth best
    expect(fitsLead(cards('KJ4...'), four)).toBe(false);
    const high = play(nt(), ['W', S('8')]);
    expect(leadPicture(high, playHistory(high))).toEqual({ from: 'W', suit: 'S', honour: false, fourth: 8 });
    /* From a sequence: an honour or the ten promises length only. */
    const top = play(nt(), ['W', S('K')]);
    expect(leadPicture(top, playHistory(top))).toEqual({ from: 'W', suit: 'S', honour: false });
    /* A high card in a suit somebody bid says nothing. */
    const bid = { S: { hcp: [12, 21], len: { S: [5, 13], H: [0, 13], D: [0, 13], C: [0, 13] } } } as unknown as Record<Seat, Shape>;
    expect(leadPicture(high, playHistory(high), bid)).toBeNull();
    /* Not against a suit contract. */
    const suited = startPlay({ level: 4, strain: 'H', declarer: 'S', doubled: 0 }, deal('52.876.876.T9876', 'AJT98.AK5.AK5.AK') as never);
    expect(leadPicture(play(suited, ['W', D('9')]), playHistory(play(suited, ['W', D('9')])))).toBeNull();
  });

  /* West leads the ♠4, East wins the ace and is on lead. */
  const won = (): PlayState => play(nt(), ['W', S('4')], ['N', S('6')], ['E', S('A')], ['S', S('3')]);
  const solver = (by: Partial<Record<Suit, number>>) => (_h: unknown, _s: unknown, leader: Seat) =>
    ((won().hands[leader] as Card[]).map((card) => ({ card, tricks: by[cardSuit(card)] ?? 3 })));
  const think = (by: Partial<Record<Suit, number>>) =>
    thinkCard(won(), 'E', { solve: solver(by) as never, maxSamples: 6, minSamples: 6, rng: () => 0.42 }).card;

  it('returns partner\'s suit when it is about as good as anything else', () => {
    expect(think({ S: 4, C: 4.3 })).toBe(S('5'));
  });

  it('switches only when something else is clearly better', () => {
    expect(cardSuit(think({ S: 4, C: 5 }))).toBe('C');
  });

  it('does not insist on a suit it bid itself', () => {
    const mine = { E: { hcp: [6, 10], len: { S: [5, 13], H: [0, 13], D: [0, 13], C: [0, 13] } } } as unknown as Record<Seat, Shape>;
    const card = thinkCard(won(), 'E', { solve: solver({ S: 4, C: 4.3 }) as never, know: mine, maxSamples: 6, minSamples: 6, rng: () => 0.42 }).card;
    expect(cardSuit(card)).toBe('C');
  });
});
