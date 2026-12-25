/**
 * The robots' thinking, kept off the page's own thread so the table stays
 * responsive while a card is being chosen. It loads the double-dummy solver
 * once, then answers one question at a time: which card?
 */
import { makeSolver, type DdsModule, type Solve, type Solved } from '../engine/dds';
import { thinkCard } from '../engine/playEngine';
import { judgeClaim, type ClaimRole } from '../engine/claim';
import { readAuction, type System } from '../engine/sayc';
import type { AuctionState } from '../engine/bidding';
import type { PlayState } from '../engine/play';
import type { Card, Seat, Strain } from '../engine/cards';
import { solveSquare, type Square, type Tricks } from '../tournament/doubleDummy';

export interface Ask {
  id: number; base: string; play: PlayState; seat: Seat; auction: AuctionState | null; system?: System;
  /** Set when the question is a claim to answer rather than a card to choose. */
  claim?: { toDeclarer: number; role: ClaimRole };
  /** How hard to think. Left out, the robot takes its usual time. */
  budgetMs?: number;
  maxSamples?: number;
}
/** A question about a board already played: what could have been made on it. */
export interface DdAsk { id: number; base: string; dd: { hands: Record<Seat, readonly Card[]>; squares: readonly Square[] } }
/** And one about a line of play on it: what each card comes to from here. */
export interface LineAsk { id: number; base: string; line: { hands: Record<Seat, readonly Card[]>; strain: Strain; leader: Seat; trick: readonly Card[] } }
export interface Answer { id: number; tricks?: Tricks; solved?: Solved[]; card?: number; accept?: boolean; samples?: number; ms?: number; error?: string }

interface Scope {
  importScripts(...urls: string[]): void;
  create_dds_module?: (o: { locateFile(f: string): string }) => Promise<DdsModule>;
  postMessage(a: Answer): void;
  onmessage: ((e: MessageEvent<Ask | DdAsk | LineAsk>) => void) | null;
}
const scope = self as unknown as Scope;

let solver: Promise<Solve> | null = null;
function load(base: string): Promise<Solve> {
  solver ??= (async () => {
    scope.importScripts(`${base}compiled.js`);
    if (!scope.create_dds_module) throw new Error('The solver did not load');
    return makeSolver(await scope.create_dds_module({ locateFile: (f) => `${base}${f.endsWith('.wasm') ? 'solver.wasm' : f}` }));
  })();
  return solver;
}

scope.onmessage = (e) => {
  const q = e.data;
  void (async () => {
    try {
      const solve = await load(q.base);
      if ('dd' in q) {
        const tricks: Tricks = {};
        for (const s of q.dd.squares) tricks[s] = solveSquare(solve, q.dd.hands, s);
        scope.postMessage({ id: q.id, tricks });
        return;
      }
      if ('line' in q) {
        const { hands, strain, leader, trick } = q.line;
        scope.postMessage({ id: q.id, solved: solve(hands, strain, leader, trick) });
        return;
      }
      if (q.claim) {
        const v = judgeClaim(q.play, q.claim.toDeclarer, q.claim.role, { solve });
        scope.postMessage({ id: q.id, accept: v.accept });
        return;
      }
      const know = q.auction ? readAuction(q.auction, q.system ?? 'sayc').know : undefined;
      const t = thinkCard(q.play, q.seat, {
        solve, know,
        ...(q.budgetMs === undefined ? {} : { budgetMs: q.budgetMs }),
        ...(q.maxSamples === undefined ? {} : { maxSamples: q.maxSamples }),
      });
      scope.postMessage({ id: q.id, card: t.card, samples: t.samples, ms: t.ms });
    } catch (err) {
      scope.postMessage({ id: q.id, error: String(err) });
    }
  })();
};
