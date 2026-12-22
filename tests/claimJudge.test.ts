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
  const mod = await (require(file) as (o: object) => Promise<DdsModule>)({ locateFile: (f: string) => path.join(path.dirname(file), f), print: () => {}, printErr: () => {} });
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

  it('refuses a claim that needs trumps drawn first, as the laws do when the claimer has not said so', () => {
    /* Hearts are trumps and West still holds one. Drawing it first makes all
       three tricks, so with perfect play the claim is good, but cashing the
       clubs first lets West ruff: a careless line, and a normal one. */
    const p = ending('H', { S: 'HA CA CK', N: 'D2 D3 D4', E: 'S2 S3 S4', W: 'HJ S5 S6' }, 'S', 7);
    expect(bestForDeclarer(p, solve)).toBe(3);
    const v = judgeClaim(p, 3, 'defence', { solve });
    expect(v.accept).toBe(false);
    expect(v.careless).toBe(2);
    /* Two of the three is safe on any line. */
    expect(judgeClaim(p, 2, 'defence', { solve }).accept).toBe(true);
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
