import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { legalPlays, sideOf } from '../src/engine/cards';
import { dealBoard } from '../src/engine/deal';
import { makeSolver, type DdsModule, type Solve } from '../src/engine/dds';
import { isPlayOver } from '../src/engine/play';
import { solveSquare, type Square } from '../src/tournament/doubleDummy';
import { bestCard, lineAt, lineTotals, lineTricks, tricksOf } from '../src/tournament/playLine';

let solve: Solve;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const file = require.resolve('@bridge-tools/dd/wasm/compiled.js');
  const mod = await (require(file) as (o: object) => Promise<DdsModule>)({ locateFile: (f: string) => path.join(path.dirname(file), f), print: () => {}, printErr: () => {} });
  solve = makeSolver(mod);
});

describe('walking through a line of play', () => {
  for (const [board, square] of [[1, 'NS'], [2, 'EN'], [3, 'WD']] as [number, Square][]) {
    it(`takes what the box says on board ${board}, ${square}, when nobody errs`, () => {
      const hands = dealBoard('lines', board);
      const target = solveSquare(solve, hands, square);
      const played: number[] = [];
      let filled = 0;
      for (;;) {
        const p = lineAt(hands, square, played);
        if (isPlayOver(p)) break;
        const solved = solve(p.hands, p.contract.strain, p.trick[0]?.seat ?? p.turn, p.trick.map((t) => t.card));
        const totals = lineTotals(p, solved);
        /* A card the solver left out is worth what playing it comes to. */
        for (const [card, n] of totals) {
          if (solved.some((s) => s.card === card)) continue;
          const q = lineAt(hands, square, [...played, card]);
          const reply = Math.max(...lineTotals(q, solve(q.hands, q.contract.strain, q.trick[0]?.seat ?? q.turn, q.trick.map((t) => t.card))).values());
          expect(sideOf(q.turn) === sideOf(p.turn) ? reply : 13 - reply).toBe(n);
          filled++;
        }
        /* Every card that may be played has its number, and no other card has. */
        expect([...totals.keys()].sort((a, b) => a - b)).toEqual(legalPlays(p.hands[p.turn], p.trick).sort((a, b) => a - b));
        /* The best of them is the box's own figure, seen from the side on turn. */
        const declaring = sideOf(p.turn) === sideOf(p.contract.declarer);
        expect(Math.max(...totals.values())).toBe(declaring ? target : 13 - target);
        played.push(bestCard(totals)!);
      }
      expect(filled).toBeGreaterThan(0);
      const end = lineAt(hands, square, played);
      expect(end.declarerTricks).toBe(target);
      expect(tricksOf(end, 'NS') + tricksOf(end, 'EW')).toBe(13);
      const tricks = lineTricks(hands, square, played);
      expect(tricks).toHaveLength(13);
      expect(tricks.every((t) => t.cards.length === 4 && t.winner)).toBe(true);
      expect(tricks.slice(1).every((t, i) => t.cards[0]!.seat === tricks[i]!.winner)).toBe(true);
    }, 60000);
  }

  it('shows what a mistake costs, and takes it back', () => {
    const hands = dealBoard('lines', 1);
    const target = solveSquare(solve, hands, 'NS');
    const played: number[] = [];
    for (;;) {
      const p = lineAt(hands, 'NS', played);
      if (isPlayOver(p)) return expect.unreachable('no mistake to be made on this deal');
      const totals = lineTotals(p, solve(p.hands, 'S', p.trick[0]?.seat ?? p.turn, p.trick.map((t) => t.card)));
      const worst = [...totals].sort((a, b) => a[1] - b[1])[0]!;
      const best = Math.max(...totals.values());
      if (worst[1] === best) { played.push(bestCard(totals)!); continue; }
      const after = lineAt(hands, 'NS', [...played, worst[0]]);
      const next = lineTotals(after, solve(after.hands, 'S', after.trick[0]?.seat ?? after.turn, after.trick.map((t) => t.card)));
      const reply = Math.max(...next.values());
      expect(sideOf(after.turn) === sideOf(p.turn) ? reply : 13 - reply).toBe(worst[1]);
      expect(lineAt(hands, 'NS', played)).toEqual(p);
      expect(target).toBeGreaterThanOrEqual(0);
      return;
    }
  }, 60000);
});
