import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeCard, type Card, type Seat, type Strain, type Suit } from '../src/engine/cards';
import { makeSolver, type DdsModule, type Solve } from '../src/engine/dds';
import { judgeClaim, bestForDeclarer } from '../src/engine/claim';
import type { PlayState } from '../src/engine/play';

let solve: Solve;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const file = require.resolve('@bridge-tools/dd/wasm/compiled.js');
  const mod = await (require(file) as (o: object) => Promise<DdsModule>)({ locateFile: () => path.resolve('public/dds/solver.wasm'), print: () => {}, printErr: () => {} });
  solve = makeSolver(mod);
});

/** "SA SK H2" → cards. */
const cards = (s: string): Card[] => s.split(' ').filter(Boolean).map((x) => makeCard(x[0] as Suit, '23456789TJQKA'.indexOf(x[1] as string) + 2));

/** An end position: South declares, `turn` is on lead, the earlier tricks already won. */
function ending(strain: Strain, hands: Record<Seat, string>, turn: Seat, declarerTricks: number): PlayState {
  const h = { N: cards(hands.N), E: cards(hands.E), S: cards(hands.S), W: cards(hands.W) };
  const n = h.N.length;
  return {
    contract: { level: 3, strain, declarer: 'S', doubled: 0 } as PlayState['contract'],
    dummy: 'N', hands: h, trick: [], lastTrick: null, lastWinner: null, turn,
    played: [], declarerTricks, defenderTricks: 13 - n - declarerTricks, cardsPlayed: (13 - n) * 4,
  };
}

describe('a robot weighing a claim', () => {
  it('accepts a claim that holds however declarer plays it', () => {
    /* No-trump, three top spades in hand: nothing can go wrong. */
    const p = ending('N', { S: 'SA SK SQ', N: 'C2 C3 C4', E: 'H2 H3 H4', W: 'D2 D3 D4' }, 'S', 7);
    const v = judgeClaim(p, 3, 'defence', { solve });
    expect(v.accept).toBe(true);
    expect(v.best).toBe(3);
  });

  it('takes it that a claimer draws the defenders\' last trump first', () => {
    /* Hearts are trumps and West still holds one: drawn first, all three tricks are there. */
    const p = ending('H', { S: 'HA CA CK', N: 'D2 D3 D4', E: 'S2 S3 S4', W: 'HJ S5 S6' }, 'S', 7);
    expect(judgeClaim(p, 3, 'defence', { solve }).accept).toBe(true);
  });

  it('accepts a cross-ruff claim, ruffing high enough not to be overruffed', () => {
    /* From a table: declarer North in diamonds, eight tricks left, all of them his. */
    const h = { N: cards('S7 S6 H9 DA D9 D7 D4 D2'), S: cards('HA HT DK DQ DJ DT D8 D3'), E: cards('HK HQ HJ H8 D6 CK CQ CJ'), W: cards('H7 H6 H4 H3 D5 CA CT C9') };
    const p: PlayState = { contract: { level: 5, strain: 'D', declarer: 'N', doubled: 0 } as PlayState['contract'], dummy: 'S', hands: h,
      trick: [], lastTrick: null, lastWinner: 'N', turn: 'N', played: [], declarerTricks: 5, defenderTricks: 0, cardsPlayed: 20 };
    expect(judgeClaim(p, 8, 'defence', { solve })).toMatchObject({ accept: true, best: 8 });
  });

  it('takes it that winners are cashed before a hand is left for good', () => {
    /* Two aces here and three clubs in dummy, with no way back: the aces first. */
    const p = ending('N', { S: 'C2 SA HA H2', N: 'CA CK CQ D2', E: 'S2 S3 S4 S5', W: 'D3 D4 D5 D6' }, 'S', 6);
    expect(judgeClaim(p, 4, 'defence', { solve })).toMatchObject({ accept: true, best: 4 });
  });

  it('accepts five top tricks with a bare king in dummy, as claimed at a table', () => {
    /* 6NT by North, dummy on lead: diamonds first and the king of hearts is stranded.
       East and West hold the clubs, so North's eight of clubs is a loser. */
    const hands = { N: cards('CK C8 DK DT D9'), S: cards('HK C7 DA DQ D7') };
    for (const [E, W] of [['CJ CT D8 D6 HJ', 'CQ C9 DJ D4 HT'], ['CJ D8 D6 D5 D3', 'CQ C9 C4 HT H9'], ['HJ H4 H3 CT CJ', 'DJ D4 D2 CQ C9']]) {
      const p: PlayState = { contract: { level: 6, strain: 'N', declarer: 'N', doubled: 0 } as PlayState['contract'], dummy: 'S',
        hands: { ...hands, E: cards(E!), W: cards(W!) }, trick: [], lastTrick: null, lastWinner: 'S', turn: 'S',
        played: [], declarerTricks: 8, defenderTricks: 0, cardsPlayed: 32 };
      expect(judgeClaim(p, 5, 'defence', { solve, lines: 23 })).toMatchObject({ accept: true, best: 5 });
      expect(judgeClaim({ ...p, hands: { ...p.hands, S: cards('HQ C7 DA DQ D7'), E: cards('HK CJ CT D8 D6') } }, 5, 'defence', { solve }).accept).toBe(false);
    }
  });

  it('still refuses a claim that needs a winner overtaken, or an entry saved', () => {
    /* The king of clubs must be overtaken with the ace to reach the queen. */
    const over = ending('N', { S: 'CK D2 D3', N: 'CA CQ S2', E: 'S3 S4 DA', W: 'C2 C3 DK' }, 'S', 7);
    expect(judgeClaim(over, 2, 'defence', { solve })).toMatchObject({ accept: false, best: 2 });
    /* The small diamond must go to dummy's king, the only way to the hearts: the ace first would drop it. */
    const save = ending('N', { S: 'DA D2 SA', N: 'DK HA HK', E: 'DQ S3 S4', W: 'C3 C4 C5' }, 'S', 7);
    expect(judgeClaim(save, 3, 'defence', { solve })).toMatchObject({ accept: false, best: 3 });
  });

  it('refuses a claim for more than declarer could make even with perfect play', () => {
    /* The defence holds the ace of spades. */
    const p = ending('N', { S: 'SK SQ SJ', N: 'C2 C3 C4', E: 'SA S2 S3', W: 'D2 D3 D4' }, 'S', 7);
    expect(judgeClaim(p, 3, 'defence', { solve })).toMatchObject({ accept: false, best: 2 });
    expect(judgeClaim(p, 2, 'defence', { solve }).accept).toBe(true);
  });

  it('as declarer, takes a concession only of at least what best play would bring', () => {
    const p = ending('N', { S: 'SK SQ SJ', N: 'C2 C3 C4', E: 'SA S2 S3', W: 'D2 D3 D4' }, 'E', 7);
    expect(judgeClaim(p, 2, 'declarer', { solve }).accept).toBe(true);
    expect(judgeClaim(p, 3, 'declarer', { solve }).accept).toBe(true);
    expect(judgeClaim(p, 1, 'declarer', { solve }).accept).toBe(false);
  });

  it('judges a claim made in the middle of a trick', () => {
    /* West has led a small diamond to the trick; South's ace will win it, then the top spades. */
    const p = ending('N', { S: 'DA SA SK', N: 'C2 C3 C4', E: 'H2 H3 H4', W: 'D2 H5 H6' }, 'W', 7);
    const d2 = cards('D2')[0] as Card;
    const q: PlayState = { ...p, hands: { ...p.hands, W: cards('H5 H6') }, trick: [{ seat: 'W', card: d2 }], turn: 'N', played: [d2], cardsPlayed: p.cardsPlayed + 1 };
    expect(bestForDeclarer(q, solve)).toBe(3);
    expect(judgeClaim(q, 3, 'defence', { solve }).accept).toBe(true);
    /* And from the defence's chair: a concession of only two is refused by a robot declarer. */
    expect(judgeClaim(q, 2, 'declarer', { solve }).accept).toBe(false);
  });
});
