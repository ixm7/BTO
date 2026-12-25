import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { SEATS, STRAINS, SUITS, makeCard, type Card, type Seat } from '../src/engine/cards';
import { makeSolver, type DdsModule, type Solve } from '../src/engine/dds';
import { resultToString } from '../src/engine/scoring';
import { ALL_SQUARES, ddPercents, overTarget, ddRecords, pairsOfRanking, parOf, readResult, solveSquare, squaresPlayed, type Square, type Tricks } from '../src/tournament/doubleDummy';
import { buildConfig, pairName, standings, type BoardResult, type TState } from '../src/tournament/state';

let solve: Solve;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const file = require.resolve('@bridge-tools/dd/wasm/compiled.js');
  const mod = await (require(file) as (o: object) => Promise<DdsModule>)({ locateFile: () => path.resolve('public/dds/solver.wasm'), print: () => {}, printErr: () => {} });
  solve = makeSolver(mod);
});

const pbn = (s: string): Record<Seat, Card[]> => Object.fromEntries(s.split(' ').map((hand, i) => [SEATS[i],
  hand.split('.').flatMap((ranks, k) => [...ranks].map((r) => makeCard((['S', 'H', 'D', 'C'] as const)[k]!, '23456789TJQKA'.indexOf(r) + 2)))])) as Record<Seat, Card[]>;
/** Rows by declarer, columns clubs to no trumps, as the box prints them. */
const table = (rows: Record<Seat, number[]>): Tricks => Object.fromEntries(SEATS.flatMap((d) => STRAINS.map((s, i) => [`${d}${s}`, rows[d][i]])));

describe('the double-dummy table and par', () => {
  it('agrees with the example deal published with the solver', () => {
    const hands = pbn('QJ6.K652.J85.T98 873.J97.AT764.Q4 K5.T83.KQ9.A7652 AT942.AQ4.32.KJ3');
    const got = Object.fromEntries(ALL_SQUARES.map((q) => [q, solveSquare(solve, hands, q)])) as Tricks;
    expect(got).toEqual(table({ N: [7, 5, 6, 5, 6], S: [7, 5, 6, 5, 6], E: [5, 7, 6, 8, 6], W: [5, 7, 6, 8, 6] }));
    expect(parOf(got, 'N', 'None')).toEqual({ score: -110, contracts: ['EW 2♠'] });
  }, 60000);

  it('solves for the strain and the declarer asked about', () => {
    /* North holds every spade, and so on round: a suit is worth thirteen to
       the side that has it and nothing to the other, whoever leads. */
    const hands = { N: [] as Card[], E: [] as Card[], S: [] as Card[], W: [] as Card[] };
    SEATS.forEach((d, i) => { for (let r = 2; r <= 14; r++) hands[d].push(makeCard(SUITS[3 - i]!, r)); });
    expect(solveSquare(solve, hands, 'NS')).toBe(13);
    expect(solveSquare(solve, hands, 'SS')).toBe(13);
    expect(solveSquare(solve, hands, 'ES')).toBe(0);
    expect(solveSquare(solve, hands, 'NN')).toBe(0);
  });

  it('finds par: a game, a sacrifice, one hand only, the dealer first, and a pass', () => {
    /* The box in the request: three no trumps, vulnerable. */
    const asked = table({ N: [3, 3, 6, 4, 3], S: [3, 3, 6, 4, 3], E: [10, 10, 7, 9, 9], W: [10, 10, 7, 8, 9] });
    expect(parOf(asked, 'N', 'Both')).toEqual({ score: -600, contracts: ['EW 3NT'] });
    expect(parOf(asked, 'S', 'EW')).toEqual({ score: -600, contracts: ['EW 3NT'] });
    /* Four spades is there, and five diamonds doubled two down is cheaper. */
    const sac = table({ N: [3, 3, 4, 10, 4], S: [3, 3, 4, 10, 4], E: [4, 9, 5, 3, 4], W: [4, 9, 5, 3, 4] });
    expect(parOf(sac, 'N', 'None')).toEqual({ score: 300, contracts: ['EW 5♦x -2'] });
    expect(parOf(sac, 'N', 'EW')).toEqual({ score: 420, contracts: ['NS 4♠'] });
    const one = table({ N: [6, 6, 6, 6, 9], S: [6, 6, 6, 6, 4], E: [6, 6, 6, 6, 4], W: [6, 6, 6, 6, 4] });
    expect(parOf(one, 'E', 'None')).toEqual({ score: 400, contracts: ['N 3NT'] });
    /* Seven tricks in no trumps for whoever bids it first. */
    const race = table({ N: [6, 6, 6, 6, 7], S: [6, 6, 6, 6, 7], E: [6, 6, 6, 6, 7], W: [6, 6, 6, 6, 7] });
    expect(parOf(race, 'N', 'None')!.score).toBe(90);
    expect(parOf(race, 'E', 'None')!.score).toBe(-90);
    /* A trick more than game needs is still bid as the game. */
    const eleven = table({ N: [5, 5, 5, 11, 5], S: [5, 5, 5, 11, 5], E: [4, 4, 4, 2, 4], W: [4, 4, 4, 2, 4] });
    expect(parOf(eleven, 'N', 'None')).toEqual({ score: 450, contracts: ['NS 4♠ +1'] });
    const flat = table({ N: [6, 6, 6, 6, 6], S: [6, 6, 6, 6, 6], E: [6, 6, 6, 6, 6], W: [6, 6, 6, 6, 6] });
    expect(parOf(flat, 'N', 'None')).toEqual({ score: 0, contracts: [] });
    expect(parOf({ NN: 7 }, 'N', 'None')).toBeNull();
  });
});

describe('a pair against the double-dummy result', () => {
  it('reads every result back as it is written', () => {
    for (const strain of STRAINS) for (const doubled of [0, 1, 2] as const) for (const took of [0, 9, 10, 13]) {
      expect(readResult(resultToString({ level: 4, strain, declarer: 'W', doubled }, took))).toEqual({ square: `W${strain}`, took });
    }
    expect(readResult('Pass')).toBeNull();
    expect(readResult('nonsense')).toBeNull();
  });

  const config = buildConfig({ id: 'r', name: 'R', seed: 's', players: [{ id: 'a', name: 'Ann', joinedAt: 1 }], boardsPerRound: 4, rounds: 1, minTables: 2 });
  const line = (board: number, text: string, nsScore = 0, table = 0): BoardResult => ({ board, round: 0, table, nsPair: table * 2, ewPair: table * 2 + 1, contract: null, declarerTricks: 0, nsScore, text });
  const state = (results: BoardResult[]): TState => ({ config, results, finished: true, tables: [] } as unknown as TState);

  it('gives defenders the rest of the thirteen as their target', () => {
    /* Four hearts by North is worth ten: BSOL's own example. */
    const s = state([line(1, '4♥ N +1'), line(2, '4♥ N ='), line(3, '4♥ N -1'), line(4, 'Pass')]);
    expect([...squaresPlayed(s)]).toEqual([[1, ['NH']], [2, ['NH']], [3, ['NH']]]);
    const [ns, ew, idle] = ddRecords(s, () => ({ NH: 10 }));
    expect(ns).toEqual({ exceeded: 1, met: 1, short: 1, none: 1 });
    expect(ew).toEqual({ exceeded: 1, met: 1, short: 1, none: 1 });
    expect(idle).toEqual({ exceeded: 0, met: 0, short: 0, none: 0 });
    const over = ddRecords(state([line(1, '4♥ N +1')]), () => ({ NH: 10 }));
    expect(over[0]).toMatchObject({ exceeded: 1, short: 0 });
    expect(over[1]).toMatchObject({ exceeded: 0, short: 1 });
    /* East declaring turns it round, and no answer from the solver counts for nobody. */
    expect(ddRecords(state([line(1, '3NT E +1')]), () => ({ EN: 9 } as Record<Square, number>))[1]).toMatchObject({ exceeded: 1 });
    expect(ddRecords(state([line(1, '3NT E +1')]), () => null)[1]).toMatchObject({ exceeded: 0, none: 1 });
  });

  it('gives shares that add up to exactly a hundred, leaving out the boards passed out', () => {
    for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) for (let c = 0; c < 9; c++) {
      if (a + b + c) expect(ddPercents({ exceeded: a, met: b, short: c, none: 5 })!.reduce((x, y) => x + y)).toBe(100);
    }
    expect(ddPercents({ exceeded: 2, met: 3, short: 5, none: 1 })).toEqual([20, 30, 50]);
    expect(ddPercents({ exceeded: 0, met: 0, short: 0, none: 3 })).toBeNull();
  });

  it('places each line of a published ranking, names shared or not', () => {
    const s = state([line(1, '4♥ N =', 420), line(1, '4♥ N -1', -50, 1), line(2, '4♥ N =', 420), line(2, '4♥ N +1', 450, 1)]);
    for (const p of s.config.pairs) p.players = [{ id: `x${p.id}`, name: 'Al | B' }, { id: `y${p.id}`, name: 'Cy' }];
    s.results[2]!.nsScore = 450;
    const rank = standings(s);
    const rows = rank.map((x) => ({ players: pairName(x.pair).replace('|', ' '), direction: x.direction, percent: x.percent }));
    expect(pairsOfRanking(rows, s)).toEqual(rank.map((x) => x.pair.id));
    expect(pairsOfRanking([{ players: 'Nobody & None', direction: 'NS', percent: 50 }], s)).toEqual([null]);
  });

  it('measures one result against the target from either side', () => {
    expect(overTarget('3NT W -2', 'EW', 7)).toBe(0);
    expect(overTarget('3NT W -2', 'NS', 7)).toBe(0);
    expect(overTarget('4♠ N +1', 'NS', 9)).toBe(2);
    expect(overTarget('4♠ N +1', 'EW', 9)).toBe(-2);
    expect(overTarget('Passed out', 'NS', 9)).toBeNull();
    expect(overTarget('4♠ N =', 'NS', undefined)).toBeNull();
  });
});
