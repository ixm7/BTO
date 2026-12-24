/**
 * The solver, asked about boards already played. It has a worker of its own:
 * the robots' one answers in the order it is asked, and a table in play must
 * not wait behind somebody reading the records. One question is out at a
 * time, so that the board being looked at goes ahead of the rest.
 */
import { SEATS, type Card, type Seat } from '../engine/cards';
import { ALL_SQUARES, type Square, type Tricks } from '../tournament/doubleDummy';
import type { Answer, DdAsk } from './robotWorker';

type Deal = Record<Seat, readonly Card[]>;

const GIVE_UP_MS = 60_000;
const known = new Map<string, Tricks>();
let queue: { key: string; hands: Deal; squares: readonly Square[] }[] = [];
let busy = false;
let failed = false;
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

const keyOf = (hands: Deal): string => SEATS.map((s) => [...hands[s]].sort((a, b) => a - b).join('.')).join('|');

function fail(): void {
  failed = true; busy = false; queue = [];
  worker?.terminate(); worker = null;
  tell();
}

function pump(): void {
  if (busy || failed) return;
  const job = queue.shift();
  if (!job) { if (news) tell(); return; }
  const have = known.get(job.key) ?? {};
  const squares = job.squares.filter((q) => have[q] === undefined);
  if (squares.length === 0) { pump(); return; }
  try { worker ??= new Worker(new URL('./robotWorker.ts', import.meta.url)); } catch { fail(); return; }
  busy = true;
  const timer = setTimeout(fail, GIVE_UP_MS);
  worker.onerror = () => { clearTimeout(timer); fail(); };
  worker.onmessage = (e: MessageEvent<Answer>) => {
    clearTimeout(timer);
    if (!e.data.tricks) { fail(); return; }
    known.set(job.key, { ...known.get(job.key), ...e.data.tricks });
    busy = false;
    news = true;
    /* A whole board is worth showing at once; a column waits for its last. */
    if (job.squares === ALL_SQUARES) tell();
    pump();
  };
  const ask: DdAsk = { id: 1, base: new URL('./dds/', document.baseURI).href, dd: { hands: job.hands, squares } };
  worker.postMessage(ask);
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
