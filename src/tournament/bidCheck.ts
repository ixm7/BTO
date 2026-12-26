/**
 * One player's calls on a board beside the calls the system would have made.
 *
 * Up to the first difference, and no further: after it the hand has not been
 * described as the system describes it, and everything later follows from
 * that. A call by partner that the system cannot read ends it too.
 */
import type { Card, Seat } from '../engine/cards';
import { partnerOf } from '../engine/cards';
import type { AuctionEntry, AuctionState, Call } from '../engine/bidding';
import { chooseSayc, nearlyChosen, readAuction, type System } from '../engine/sayc';
import { SECTIONS } from '../learn/sections';

export interface Difference {
  /** Where in the auction, and which of the player's own calls it was, from nought. */
  index: number;
  turn: number;
  call: Call;
  /** What the call made shows, or '' if the system has no meaning for it. */
  shows: string;
  system: Call;
  says: string;
  /** A pass of a call by partner that asked for another bid. */
  passedForcing: boolean;
  /** The call made fits the hand as well, or would with a point more or less. */
  close: boolean;
}
export interface BiddingCheck {
  /** How many of the player's calls were compared. */
  calls: number;
  differs: Difference | null;
  /** Partner went off the system, and the comparison stopped there. */
  lost: boolean;
}

const same = (a: Call, b: Call): boolean =>
  a.type === b.type && (a.type !== 'bid' || (b.type === 'bid' && a.level === b.level && a.strain === b.strain));

export function checkBidding(hands: Record<Seat, readonly Card[]>, dealer: Seat, auction: readonly AuctionEntry[], seat: Seat, sys: System): BiddingCheck {
  let calls = 0;
  for (const [index, e] of auction.entries()) {
    if (e.seat !== seat) continue;
    const before: AuctionState = { dealer, calls: auction.slice(0, index) };
    const read = readAuction(before, sys);
    if (before.calls.some((x, i) => x.seat === partnerOf(seat) && x.call.type !== 'pass' && !read.says[i])) return { calls, differs: null, lost: true };
    const chosen = chooseSayc(hands[seat], before, seat, sys);
    if (!same(chosen.call, e.call)) {
      const shows = readAuction({ dealer, calls: auction.slice(0, index + 1) }, sys).says[index] ?? '';
      const partners = before.calls.map((x, i) => ({ x, i })).filter(({ x }) => x.seat === partnerOf(seat)).at(-1);
      const passedForcing = e.call.type === 'pass' && !!partners && !!read.told[partners.i]?.forcing && before.calls.at(-1)?.call.type === 'pass';
      return { calls: calls + 1, lost: false, differs: { index, passedForcing, turn: calls, call: e.call, shows, system: chosen.call, says: chosen.says, close: nearlyChosen(hands[seat], before, seat, e.call, sys) } };
    }
    calls++;
  }
  return { calls, differs: null, lost: false };
}

/** The lesson on what a call shows, going by the system's words for it. */
const WORDS: [RegExp, string][] = [
  [/stayman|asks for a four-card major/i, 'stayman'], [/transfer/i, 'transfers'], [/^michaels/i, 'michaels'], [/^unusual/i, 'unusual'],
  [/^splinter/i, 'splinters'], [/^jacoby/i, 'jacoby'], [/^negative double/i, 'negative'], [/reverse/i, 'reverses'], [/^weak two|^pre-empt/i, 'preempts'],
  [/^game forcing|^forcing: 6/i, 'twoone'],
  [/^take-out/i, 'takeout'], [/^overcall|^weak jump:/i, 'overcalls'], [/^strong and artificial|^waiting/i, 'strongclub'],
  [/^fourth suit/i, 'fourthsuit'], [/^game try/i, 'gametries'], [/^control bid/i, 'controls'],
];
export function lessonFor(says: string): { id: string; name: string } | null {
  const id = WORDS.find(([re]) => re.test(says))?.[1];
  const t = SECTIONS.flatMap((s) => s.topics).find((x) => x.id === id);
  return t?.id ? { id: t.id, name: t.name } : null;
}
