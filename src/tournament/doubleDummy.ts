/**
 * What was there to be made, and who made it.
 *
 * The double-dummy tricks for a deal, the par that follows from them, and how
 * each pair did against them. The solver itself is handed in, or its answers
 * are, so everything here is plain arithmetic and runs anywhere.
 */
import { SEATS, STRAINS, SUIT_SYMBOLS, nextSeat, sideOf, type Card, type Seat, type Side, type Strain } from '../engine/cards';
import type { Contract } from '../engine/bidding';
import type { Solve } from '../engine/dds';
import { isVulnerable, type Vulnerability } from '../engine/deal';
import { declarerScore } from '../engine/scoring';
import { pairName, standings, type TState } from './state';

/** Declarer and strain, "NS" being North in spades: one square of the table. */
export type Square = `${Seat}${Strain}`;
/** Tricks declarer takes with all four hands on view, by square. */
export type Tricks = Partial<Record<Square, number>>;

export const ALL_SQUARES: readonly Square[] = SEATS.flatMap((d) => STRAINS.map((s): Square => `${d}${s}`));

export function solveSquare(solve: Solve, hands: Record<Seat, readonly Card[]>, square: Square): number {
  const declarer = square[0] as Seat;
  /* The solver answers for the side on lead, which is the defence. */
  const led = solve(hands, square[1] as Strain, nextSeat(declarer), [], true);
  if (led.length === 0) throw new Error('The solver gave no answer');
  return 13 - Math.max(...led.map((r) => r.tricks));
}

/* ---- Par ---- */

export interface Par {
  /** To North-South. */
  score: number;
  /** "EW 3NT", "N 4♠x -1": every contract that comes to it. Empty: passed out. */
  contracts: string[];
}

/**
 * Par: the score when both sides bid to the best of what the cards allow and
 * neither can better it by bidding on. Worked down from seven no trumps, each
 * contract being worth what it scores, or what the other side gets by
 * outbidding it if that suits them more. What cannot be made is doubled.
 */
export function parOf(tricks: Tricks, dealer: Seat, vul: Vulnerability): Par | null {
  if (ALL_SQUARES.some((q) => tricks[q] === undefined)) return null;
  const sides: Side[] = ['NS', 'EW'];
  const seatsOf = (s: Side): Seat[] => (s === 'NS' ? ['N', 'S'] : ['E', 'W']);
  const other = (s: Side): Side => (s === 'NS' ? 'EW' : 'NS');
  const better = (s: Side, a: number, b: number): number => (s === 'NS' ? Math.max(a, b) : Math.min(a, b));
  const worst = (s: Side): number => (s === 'NS' ? -Infinity : Infinity);
  const played = (level: number, strain: Strain, d: Seat): { ns: number; diff: number } => {
    const took = tricks[`${d}${strain}`] as number;
    const diff = took - (level + 6);
    const c: Contract = { level, strain, declarer: d, doubled: diff < 0 ? 1 : 0 } as Contract;
    const s = declarerScore(c, isVulnerable(vul, sideOf(d)), took);
    return { ns: sideOf(d) === 'NS' ? s : -s, diff };
  };

  /** What each side does best to bid, of everything above the contract in hand. */
  const above: Record<Side, number> = { NS: worst('NS'), EW: worst('EW') };
  const stands: { level: number; strain: Strain; side: Side; value: number; final: number; open: boolean }[] = [];
  for (let level = 7; level >= 1; level--) {
    for (const strain of [...STRAINS].reverse()) {
      const here = sides.map((side) => {
        const final = seatsOf(side).map((d) => played(level, strain, d).ns).reduce((a, b) => better(side, a, b));
        return { level, strain, side, final, value: better(other(side), final, above[other(side)]), open: above[other(side)] === final };
      });
      for (const x of here) { above[x.side] = better(x.side, above[x.side], x.value); stands.push(x); }
    }
  }
  /* Four chances to open before it is passed out, the dealer's side first. */
  let score = 0;
  for (let i = 3; i >= 0; i--) {
    const side = sideOf(SEATS[(SEATS.indexOf(dealer) + i) % 4] as Seat);
    score = better(side, score, above[side]);
  }
  if (score === 0) return { score, contracts: [] };

  /* One contract in each strain that comes to par and is left there, as a hand
     record prints it: a part-score at the level it makes, "2\u2660" and not
     "1\u2660 +1", and a game at the lowest, since nobody bids past one for nothing. */
  const isGame = (x: typeof stands[number]): boolean =>
    x.level * (x.strain === 'C' || x.strain === 'D' ? 20 : 30) + (x.strain === 'N' ? 10 : 0) >= 100;
  const listed = new Map<string, typeof stands[number]>();
  for (const x of stands) {
    if (x.value !== score || x.final !== score) continue;
    /* Doubled, and the other side would do as well bidding on: that is a
       stop on the way to the sacrifice, and not the sacrifice. */
    if (x.open && x.final !== 0 && (x.final > 0) !== (x.side === 'NS')) continue;
    const key = `${x.side}${x.strain}`;
    /* They come highest first. */
    if (!listed.has(key) || isGame(x)) listed.set(key, x);
  }
  const contracts = [...listed.values()]
    .sort((a, b) => a.level - b.level || STRAINS.indexOf(a.strain) - STRAINS.indexOf(b.strain))
    .map((x) => {
      const by = seatsOf(x.side).filter((d) => played(x.level, x.strain, d).ns === score);
      const { diff } = played(x.level, x.strain, by[0] as Seat);
      return `${by.join('')} ${x.level}${SUIT_SYMBOLS[x.strain]}${diff < 0 ? 'x' : ''}${diff === 0 ? '' : diff > 0 ? ` +${diff}` : ` ${diff}`}`;
    });
  return { score, contracts };
}

/* ---- How a pair did against it ---- */

/** A result as it is written, "4♠x N -1", read back; null where it was passed out. */
export function readResult(text: string): { square: Square; took: number } | null {
  const m = /^([1-7])(♣|♦|♥|♠|NT)x{0,2} ([NESW]) (=|[+-]\d+)$/.exec(text.trim().replace('\u2212', '-'));
  if (!m) return null;
  const strain = STRAINS.find((s) => SUIT_SYMBOLS[s] === m[2]) as Strain;
  return { square: `${m[3] as Seat}${strain}`, took: Number(m[1]) + 6 + (m[4] === '=' ? 0 : Number(m[4])) };
}

/** Boards on which a pair beat, matched or missed its double-dummy target. */
export interface DdRecord { exceeded: number; met: number; short: number; /** Passed out, or no answer. */ none: number }

/** The squares each board needs for the contracts that were played on it. */
export function squaresPlayed(state: TState): Map<number, Square[]> {
  const out = new Map<number, Square[]>();
  for (const r of state.results) {
    const got = readResult(r.text);
    if (!got) continue;
    const list = out.get(r.board) ?? [];
    if (!list.includes(got.square)) list.push(got.square);
    out.set(r.board, list);
  }
  return out;
}

/**
 * Tricks over (or, below nought, under) the double-dummy result, for one side
 * of one result: declaring or defending, a trick more for one is a trick less
 * for the other. Null for a board passed out, or while the target is unknown.
 */
export function overTarget(text: string, side: 'NS' | 'EW', target: number | undefined): number | null {
  const got = readResult(text);
  if (!got || target === undefined) return null;
  const over = got.took - target;
  return sideOf(got.square[0] as Seat) === side ? over : -over || 0;
}

/**
 * Each pair against the double-dummy result of the contracts at its table,
 * declaring or defending: declarer's target is the tricks the solver finds,
 * and the defenders' is the rest of the thirteen. So a trick over the target
 * for one side is a trick under it for the other.
 */
export function ddRecords(state: TState, tricksOn: (board: number) => Tricks | null): DdRecord[] {
  const out: DdRecord[] = state.config.pairs.map(() => ({ exceeded: 0, met: 0, short: 0, none: 0 }));
  for (const r of state.results) {
    const ns = out[r.nsPair], ew = out[r.ewPair];
    if (!ns || !ew) continue;
    const got = readResult(r.text);
    const target = got ? tricksOn(r.board)?.[got.square] : undefined;
    if (!got || target === undefined) { ns.none++; ew.none++; continue; }
    const [declaring, defending] = sideOf(got.square[0] as Seat) === 'NS' ? [ns, ew] : [ew, ns];
    if (got.took > target) { declaring.exceeded++; defending.short++; }
    else if (got.took < target) { declaring.short++; defending.exceeded++; }
    else { declaring.met++; defending.met++; }
  }
  return out;
}

/**
 * The three shares of the boards that had a contract to compare, in whole per
 * cent that add up to exactly a hundred: rounded down, and what is left over
 * given to those that lost most by it. Null with nothing to compare.
 */
export function ddPercents(r: DdRecord): [number, number, number] | null {
  const counts = [r.exceeded, r.met, r.short];
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const out = counts.map((n) => Math.floor((n * 100) / total));
  const lost = counts.map((n) => (n * 100) % total);
  const order = [0, 1, 2].sort((a, b) => lost[b]! - lost[a]!);
  const spare = 100 - out.reduce((a, b) => a + b, 0);
  for (let i = 0; i < spare; i++) out[order[i]!]!++;
  return out as [number, number, number];
}

/**
 * Which pair each line of a published ranking is about. The ranking carries
 * names and not numbers, and two pairs may share a name, so the direction and
 * the score settle it. Null for a line the records cannot place.
 */
export function pairsOfRanking(
  rows: readonly { players: string; direction: string; percent: number; imps?: number }[], state: TState,
): (number | null)[] {
  /* The page strips a few characters out of names, so only the letters count. */
  const plain = (s: string): string => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 80);
  const left = standings(state);
  return rows.map((x) => {
    const same = left.filter((s) => s.direction === x.direction && plain(pairName(s.pair)) === plain(x.players));
    const hit = same.find((s) => Math.abs(s.percent - x.percent) < 0.01 && Math.abs(s.imps - (x.imps ?? s.imps)) < 0.01)
      ?? (same.length === 1 ? same[0] : undefined);
    if (!hit) return null;
    left.splice(left.indexOf(hit), 1);
    return hit.pair.id;
  });
}
