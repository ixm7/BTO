/**
 * The solver, asked about boards already played. It has a worker of its own:
 * the robots' one answers in the order it is asked, and a table in play must
 * not wait behind somebody reading the records. One question is out at a
 * time, so that the board being looked at goes ahead of the rest.
 */
import { SEATS, type Card, type Seat } from '../engine/cards';
import { ALL_SQUARES, type Square, type Tricks } from '../tournament/doubleDummy';
import type { Solved } from '../engine/dds';
import type { PlayState } from '../engine/play';
import type { Answer, DdAsk, LineAsk } from './robotWorker';

type Deal = Record<Seat, readonly Card[]>;
interface Position { key: string; ask: LineAsk['line'] }

/** Longer than any one square should take, on a slow phone at that. */
const GIVE_UP_MS = 60_000;
/** A question that goes wrong is put again, to a new worker, after each of these. */
const AGAIN_MS = [300, 1500, 4000];
const known = new Map<string, Tricks>();
let queue: { key: string; hands: Deal; squares: readonly Square[] }[] = [];
/** The position somebody is looking at in a line of play: one at a time, and ahead of everything. */
let position: Position | null = null;
/** The one the worker has now, to be put again if it comes to nothing. */
let asked: Position | null = null;
const lines = new Map<string, Solved[]>();
let busy = false;
let failed = false;
let tries = 0;
let worker: Worker | null = null;
let ready: () => void = () => {};
/** Set when an answer has come in that nobody has been told of. */
let news = false;
let telling = false;
/** Never from inside the call that asked, which may be half way through drawing the page. */
function tell(): void {
  news = false;
  if (telling) return;
  telling = true;
  setTimeout(() => { telling = false; ready(); }, 0);
}

/** Called whenever something asked for has been worked out, or cannot be. */
export function onDdReady(f: () => void): void { ready = f; }

/** True once the solver has proved not to be available in this browser. */
export const ddFailed = (): boolean => failed;

/** Draw again, for a change made here rather than an answer come in. */
export const redraw = (): void => tell();

export const keyOf = (hands: Deal): string => SEATS.map((s) => [...hands[s]].sort((a, b) => a - b).join('.')).join('|');

/** Somebody has asked for another go. */
export function ddRetry(): void {
  failed = false; tries = 0;
  tell();
}

/*
 * A phone drops a download, puts the page to sleep half way through a sum or
 * takes the worker's memory back, and none of that means the solver cannot be
 * had. So the worker is replaced and asked again, and only several failures
 * in a row are put to the player.
 */
function trouble(why: string): void {
  worker?.terminate(); worker = null;
  position ??= asked; asked = null;
  const wait = AGAIN_MS[tries++];
  console.warn(`Bridge Break: solver trouble (${why})${wait === undefined ? ', giving up' : ', trying again'}`);
  if (wait === undefined) {
    failed = true; busy = false; queue = []; position = null;
    tell();
  } else setTimeout(() => { busy = false; pump(); }, wait);
}

const BASE = (): string => new URL('./dds/', document.baseURI).href;

/** One question to the worker; `take` says whether the answer was one. */
function send(ask: DdAsk | LineAsk, take: (a: Answer) => boolean): void {
  busy = true;
  try { worker ??= new Worker(new URL('./robotWorker.ts', import.meta.url)); } catch (e) { trouble(String(e)); return; }
  const timer = setTimeout(() => trouble('no answer in time'), GIVE_UP_MS);
  worker.onerror = (e) => { clearTimeout(timer); trouble(e.message || 'the worker stopped'); };
  worker.onmessage = (e: MessageEvent<Answer>) => {
    clearTimeout(timer);
    if (!take(e.data)) { trouble(e.data.error ?? 'no answer'); return; }
    tries = 0; asked = null;
    busy = false;
    pump();
  };
  worker.postMessage(ask);
}

function pump(): void {
  if (busy || failed) return;
  if (position) {
    const { key, ask } = position;
    asked = position; position = null;
    if (!lines.has(key)) {
      send({ id: 1, base: BASE(), line: ask }, (a) => {
        if (!a.solved?.length) return false;
        lines.set(key, a.solved);
        tell();
        return true;
      });
      return;
    }
  }
  const job = queue[0];
  if (!job) { if (news) tell(); return; }
  const have = known.get(job.key) ?? {};
  const square = job.squares.find((q) => have[q] === undefined);
  if (square === undefined) {
    queue.shift();
    /* A whole board is worth showing at once; a column waits for its last. */
    if (job.squares === ALL_SQUARES) tell();
    pump();
    return;
  }
  /* A square at a time, so that whatever is wanted next need not wait for the
     whole of this board, and trouble costs one square and not twenty. */
  send({ id: 1, base: BASE(), dd: { hands: job.hands, squares: [square] } }, (a) => {
    if (!a.tricks) return false;
    known.set(job.key, { ...known.get(job.key), ...a.tricks });
    news = true;
    return true;
  });
}

/** Everything known of these squares, or null while they are being worked out. */
export function ddTricks(hands: Deal, squares: readonly Square[] = ALL_SQUARES): Tricks | null {
  const key = keyOf(hands);
  const have = known.get(key);
  if (have && squares.every((q) => have[q] !== undefined)) return have;
  const whole = squares === ALL_SQUARES;
  if (!failed && !queue.some((j) => j.key === key && squares.every((q) => j.squares.includes(q)))) {
    /* The board being read goes first, and replaces one left behind unread. */
    if (whole) queue = [{ key, hands, squares }, ...queue.filter((j) => j.squares !== ALL_SQUARES)];
    else queue.push({ key, hands, squares });
    pump();
  }
  return null;
}

/** What each card comes to in this position, or null while it is being worked out. */
export function ddPosition(p: PlayState): Solved[] | null {
  const trick = p.trick.map((t) => t.card);
  const leader = p.trick[0]?.seat ?? p.turn;
  const key = `${p.contract.strain}${leader}${trick.join('.')}|${keyOf(p.hands)}`;
  const have = lines.get(key);
  if (have) return have;
  if (!failed) { position = { key, ask: { hands: p.hands, strain: p.contract.strain, leader, trick } }; pump(); }
  return null;
}
