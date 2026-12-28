import { describe, expect, it } from 'vitest';
import { applyCall, currentBidder, isAuctionOver, newAuction, type AuctionState, type Call } from '../src/engine/bidding';
import { SEATS, makeCard, type Card, type Seat, type Suit } from '../src/engine/cards';
import { dealBoard, dealerForBoard, type Hands } from '../src/engine/deal';
import { chooseSayc } from '../src/engine/sayc';
import { checkBidding, lessonFor } from '../src/tournament/bidCheck';

const bid = (level: number, strain: Suit | 'N'): Call => ({ type: 'bid', level, strain });
const P: Call = { type: 'pass' };
const cards = (t: string): Card[] => t.split(' ').flatMap((part) => [...part.slice(1)].map((r) => makeCard(part[0] as Suit, '23456789TJQKA'.indexOf(r) + 2)));
const auction = (dealer: Seat, ...calls: Call[]): AuctionState => calls.reduce((a, c) => applyCall(a, currentBidder(a), c), newAuction(dealer));
const hands = (s: string): Hands => ({ N: [], E: [], W: [], S: cards(s) });

describe('checking one\u2019s own bidding', () => {
  it('finds nothing to say about a robot, in either system', () => {
    for (const sys of ['sayc', '2/1'] as const) for (let b = 1; b <= 150; b++) {
      const deal = dealBoard('check', b);
      let a = newAuction(dealerForBoard(b));
      while (!isAuctionOver(a)) { const s = currentBidder(a); a = applyCall(a, s, chooseSayc(deal[s], a, s, sys).call); }
      for (const s of SEATS) {
        const c = checkBidding(deal, a.dealer, a.calls, s, sys);
        expect(c.differs, `${sys} board ${b} ${s}`).toBeNull();
        expect(c.lost).toBe(false);
        expect(c.calls).toBe(a.calls.filter((e) => e.seat === s).length);
      }
    }
  });

  it('says what the system would do, and what the call made shows', () => {
    /* Four spades and 10 points opposite 1NT: Stayman, not a leap to game. */
    const a = auction('N', bid(1, 'N'), P, bid(3, 'N'), P, P, P);
    const c = checkBidding(hands('SKJ74 H83 DAQ62 CT95'), 'N', a.calls, 'S', 'sayc');
    expect(c.differs).toMatchObject({ index: 2, turn: 0, call: bid(3, 'N'), system: bid(2, 'C'), shows: 'To play: game in no-trump' });
    expect(lessonFor(c.differs!.says)).toEqual({ id: 'stayman', name: 'Stayman' });
  });

  it('says so when partner\u2019s forcing bid was passed', () => {
    const a = auction('S', bid(1, 'D'), P, bid(1, 'H'), P, P, P);
    expect(checkBidding(hands('SAQ92 H7 DKQT53 CA62'), 'S', a.calls, 'S', 'sayc').differs).toMatchObject({ index: 4, system: bid(1, 'S'), passedForcing: true });
    const b = auction('S', bid(1, 'S'), P, bid(2, 'S'), P, P, P);
    expect(checkBidding(hands('SAKQ853 HKQ984 DJ CK'), 'S', b.calls, 'S', 'sayc').differs).toMatchObject({ system: bid(4, 'S'), passedForcing: false });
  });

  it('knows a close decision from a clear one', () => {
    /* A flat 11 opened, one point short; and a flat 7. */
    const open = (s: string) => checkBidding(hands(s), 'S', auction('S', bid(1, 'D')).calls, 'S', 'sayc').differs;
    expect(open('SK84 HQ73 DKQ62 CJ95')).toMatchObject({ system: P, close: true });
    expect(open('SK84 H973 DK962 CJ95')).toMatchObject({ system: P, close: false });
  });

  it('stops at the first difference, and at a call by partner it cannot read', () => {
    const a = auction('S', bid(1, 'S'), P, bid(2, 'S'), P, bid(3, 'N'), P, P, P);
    const flat = hands('SKJT87 HA85 DAQ C653');
    expect(checkBidding(flat, 'S', a.calls, 'S', 'sayc').differs).toMatchObject({ index: 4, turn: 1, system: P });
    const odd = auction('S', bid(1, 'S'), P, bid(6, 'D'), P, bid(6, 'S'), P, P, P);
    expect(checkBidding(flat, 'S', odd.calls, 'S', 'sayc')).toMatchObject({ calls: 1, differs: null, lost: true });
  });
});
