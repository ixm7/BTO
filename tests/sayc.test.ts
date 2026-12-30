import { describe, expect, it } from 'vitest';
import { SEATS, hcp, makeCard, nextSeat, partnerOf, type Card, type Seat, type Suit } from '../src/engine/cards';
import { applyCall, callToString, currentBidder, finalContract, isAuctionOver, newAuction, parseCall, type AuctionState } from '../src/engine/bidding';
import { dealBoard, dealerForBoard } from '../src/engine/deal';
import { chooseSayc, readAuction } from '../src/engine/sayc';

/** "AKQ32.K5.Q76.J32" — spades, hearts, diamonds, clubs. */
function hand(text: string): Card[] {
  const suits: Suit[] = ['S', 'H', 'D', 'C'];
  const out: Card[] = [];
  text.split('.').forEach((holding, i) => {
    for (const ch of holding) out.push(makeCard(suits[i] as Suit, '23456789TJQKA'.indexOf(ch) + 2));
  });
  if (out.length !== 13) throw new Error(`${text} has ${out.length} cards`);
  return out;
}

/** The calls so far, North dealing. */
function auction(calls: string): AuctionState {
  let a: AuctionState = newAuction('N');
  for (const c of calls.split(' ').filter(Boolean)) a = applyCall(a, currentBidder(a), parseCall(c));
  return a;
}

/** The auction so far, North dealing, then what the next hand calls. */
function bid(text: string, calls: string): string {
  let a: AuctionState = newAuction('N');
  for (const c of calls.split(' ').filter(Boolean)) a = applyCall(a, currentBidder(a), parseCall(c));
  return callToString(chooseSayc(hand(text), a, currentBidder(a)).call);
}

describe('SAYC: opening', () => {
  it.each([
    ['AQ5.KJ4.QJ62.K93', '1N', '16, balanced'],
    ['AK5.KQ4.QJ62.K93', '1D', '18, balanced: too strong for 1NT'],
    ['AKJ52.Q4.K62.J93', '1S', 'five-card major'],
    ['AK52.Q4.K62.J932', '1C', 'no five-card major: longer minor'],
    ['AK52.QJ4.K62.J93', '1C', '3-3 in the minors'],
    ['AK5.Q94.K862.J93', '1D', 'four diamonds'],
    ['AK52.QJ54.K62.93', '1C', '4-4-3-2 with three diamonds: 1♦ promises four, so 1♣ on two'],
    ['AK52.QJ54.K6.932', '1C', '4-4-2-3: clubs, as always'],
    ['AK52.QJ5.K652.93', '1D', 'four diamonds and two clubs'],
    ['AK52.QJ54.K652.9', '1D', '4-4-4-1: diamonds'],
    ['AKQJ5.AK4.AQ2.93', '2C', '23 points'],
    ['AK5.KQ4.AJ62.KJ3', '2N', '21, balanced'],
    ['KQJ952.84.762.93', '2S', 'weak two'],
    ['52.84.KQJ9762.93', '3D', 'seven-card pre-empt'],
    ['K52.Q84.J762.932', 'Pass', 'six points'],
    ['A52.Q84.K762.Q32', 'Pass', 'eleven, flat'],
  ])('%s opens %s (%s)', (cards, call) => {
    expect(bid(cards, '')).toBe(call);
  });
  it('alerts 1♣ as possibly short, and 1♦ promises four', () => {
    const open = (cards: string) => chooseSayc(hand(cards), newAuction('N'), 'N');
    expect(open('AK52.QJ54.K62.93')).toMatchObject({ alert: true, says: expect.stringMatching(/^Can be short/) });
    expect(open('AK52.QJ4.K62.J93')).toMatchObject({ alert: true, says: expect.stringMatching(/^Can be short/) });
    expect(open('AK5.Q94.K862.J93')).toMatchObject({ alert: false, says: expect.stringMatching(/^Four or more diamonds/) });
    /* And the others at the table read it that way. */
    expect(readAuction(auction('1C')).know.N.len.C[0]).toBe(2);
    expect(readAuction(auction('1D')).know.N.len.D[0]).toBe(4);
  });
});

describe('SAYC: answering one no-trump', () => {
  it.each([
    ['KJ52.Q84.762.932', 'Pass'],
    ['KJ52.Q84.A62.932', '2C'],       // Stayman
    ['KJ952.84.762.932', '2H'],       // transfer to spades, however weak
    ['84.KJ952.762.932', '2D'],       // transfer to hearts
    ['K52.Q84.K72.9432', '2N'],       // 8: invites
    ['K52.Q84.AJ2.9432', '3N'],       // 10
    ['K52.AQ4.AJ2.K432', '4N'],       // 17: invites slam
  ])('%s over 1NT bids %s', (cards, call) => {
    expect(bid(cards, '1N P')).toBe(call);
  });

  it('opener answers Stayman and completes transfers', () => {
    expect(bid('AQ5.KJ42.QJ6.K93', '1N P 2C P')).toBe('2H');
    expect(bid('AQ52.KJ4.QJ6.K93', '1N P 2C P')).toBe('2S');
    expect(bid('AQ5.KJ4.QJ62.K93', '1N P 2C P')).toBe('2D');
    expect(bid('AQ5.KJ4.QJ62.K93', '1N P 2D P')).toBe('2H');
    expect(bid('AQ5.KJ4.QJ62.K93', '1N P 2H P')).toBe('2S');
  });
});

describe('SAYC: answering one of a suit', () => {
  it.each([
    ['K52.Q842.762.932', '1H P', 'Pass', 'five points'],
    ['K52.Q842.A62.932', '1H P', '2H', 'simple raise'],
    ['K52.Q842.AK2.932', '1H P', '2C', 'invitational with support: a new suit first, on three cards if need be'],
    ['J52.Q842.7632.93', '1H P', '3H', 'weak jump raise: four trumps, under 6 points'],
    ['J52.Q842.763.932', '1H P', 'Pass', 'four trumps but no shape'],
    ['K52.KQ42.AK2.932', '1H P', '2N', 'Jacoby'],
    ['KQ52.42.A62.9432', '1H P', '1S', 'four spades at the one level'],
    ['K52.42.KJ2.Q9432', '1H P', '1N', 'no fit, no suit at the one level'],
    ['K5.42.AJ2.KQ9432', '1H P', '2C', 'two over one with 13'],
    ['K52.KJ84.762.932', '1C 1S', 'X', 'negative double: four hearts'],
    ['K52.KJ84.762.932', '1C P', '1H', 'the same hand without the overcall'],
  ])('%s after %s bids %s (%s)', (cards, auction, call) => {
    expect(bid(cards, auction)).toBe(call);
  });
});

describe('SAYC: when they open', () => {
  it.each([
    ['AKJ52.84.762.K32', '1D', '1S', 'overcall'],
    ['AJ52.KQ84.2.K932', '1D', 'X', 'take-out double'],
    ['3.AKT97.K83.AKQ6', '1D', 'X', 'too strong to overcall, though short in spades'],
    ['AQ543.KQ87.AK2.J', '1D', 'X', 'nineteen points and a suit of its own'],
    ['QT95.AQ2.AKQT2.J', '1D', 'Pass', 'length in their suit and nowhere to go'],
    ['3.AKT97.K83.AKQ6', '1D X P 1S P', '2H', 'then shows the suit'],
    ['AQ5.KJ4.KJ62.Q93', '1D', '1N', '16 with a stopper'],
    ['K52.Q84.J762.932', '1D', 'Pass', 'nothing'],
    ['KQJ952.84.762.93', '1D', '2S', 'weak jump overcall'],
    ['J52.Q842.762.932', '1D X P', '1H', 'partner doubled: bid the best suit, however weak'],
    ['K52.KQ842.Q62.93', '1D X P', '2H', 'jump with 9–11'],
  ])('%s after %s bids %s (%s)', (cards, auction, call) => {
    expect(bid(cards, auction)).toBe(call);
  });
});

describe('SAYC: what the calls show', () => {
  const read = (calls: string) => {
    let a: AuctionState = newAuction('N');
    for (const c of calls.split(' ')) a = applyCall(a, currentBidder(a), parseCall(c));
    return readAuction(a);
  };

  it('reads points and lengths from the calls', () => {
    const r = read('1N P 2H P 2S P');
    expect(r.know.N.hcp).toEqual([15, 17]);
    expect(r.know.S.len.S[0]).toBe(5);            // the transfer showed five spades
    expect(r.says[0]).toMatch(/15–17/);
    expect(r.says[2]).toMatch(/Transfer/);
    expect(read('1S').know.N.len.S[0]).toBe(5);
    expect(read('P 1D X').know.S.hcp[0]).toBeGreaterThanOrEqual(12);
    expect(read('2S').know.N.hcp).toEqual([5, 10]);
  });

  it('has no reading of a call the system would never make, and does not fall over', () => {
    const r = read('1N P 5D P');
    expect(r.says[2]).toBe('');
    expect(r.know.S.hcp).toEqual([0, 37]);
  });
});

describe('SAYC: whole auctions', () => {
  const play = (hands: Record<Seat, Card[]>, dealer: Seat) => {
    let a: AuctionState = newAuction(dealer);
    for (let i = 0; i < 40 && !isAuctionOver(a); i++) {
      const seat = currentBidder(a);
      a = applyCall(a, seat, chooseSayc(hands[seat], a, seat).call);
    }
    return a;
  };
  const text = (a: AuctionState): string => a.calls.map((e) => callToString(e.call)).join(' ');

  it('finds three no-trump through Stayman', () => {
    const a = play({ N: hand('AQ5.KJ4.QJ62.K93'), E: hand('J94.T63.T98.JT84'), S: hand('KT82.Q85.A53.Q72'), W: hand('763.A972.K74.A65') }, 'N');
    expect(text(a)).toBe('1N Pass 2C Pass 2D Pass 3N Pass Pass Pass');
  });

  it('bids game in a major with a fit and the points', () => {
    const a = play({ N: hand('AKJ52.K4.Q62.J93'), E: hand('94.T63.T985.KT84'), S: hand('Q873.A85.AK3.Q72'), W: hand('T6.QJ972.J74.A65') }, 'N');
    expect(finalContract(a)).toMatchObject({ level: 4, strain: 'S' });
  });

  it('every auction ends, legally, and never absurdly high on nothing', () => {
    let silly = 0;
    for (let b = 1; b <= 400; b++) {
      const hands = dealBoard('sayc-sweep', b);
      const a = play(hands, dealerForBoard(b));
      expect(isAuctionOver(a), `board ${b}: ${text(a)}`).toBe(true);
      const c = finalContract(a);
      if (!c) continue;
      const points = hcp(hands[c.declarer]) + hcp(hands[partnerOf(c.declarer)]);
      if (c.level >= 5 && points < 20) silly++;
      if (c.level >= 6) expect(points, `board ${b}: ${text(a)}`).toBeGreaterThanOrEqual(26);
    }
    expect(silly).toBeLessThanOrEqual(2);
    void SEATS; void nextSeat;
  });
});

/* ------------------------------------------------------------------ 2/1 */

import { planConfig } from '../src/tournament/plan';
import { reduce } from '../src/tournament/state';
import { issueBody, makeMeta, parseMeta } from '../src/directory/github';

describe('two-over-one', () => {
  const bid21 = (text: string, calls: string, sys: '2/1' | 'sayc' = '2/1'): string => {
    let a: AuctionState = newAuction('N');
    for (const c of calls.split(' ').filter(Boolean)) a = applyCall(a, currentBidder(a), parseCall(c));
    return callToString(chooseSayc(hand(text), a, currentBidder(a), sys).call);
  };
  const whole = (hands: Record<Seat, Card[]>, sys: '2/1' | 'sayc'): AuctionState => {
    let a: AuctionState = newAuction('N');
    for (let i = 0; i < 40 && !isAuctionOver(a); i++) { const s = currentBidder(a); a = applyCall(a, s, chooseSayc(hands[s], a, s, sys).call); }
    return a;
  };
  const text = (a: AuctionState): string => a.calls.map((e) => callToString(e.call)).join(' ');

  it('needs game values for a new suit at the two level; lesser hands go through a forcing no-trump', () => {
    const eleven = 'K5.42.AJ2.Q98432';      // 10 points, six clubs
    expect(bid21(eleven, '1S P', 'sayc')).toBe('2C');
    expect(bid21(eleven, '1S P')).toBe('1N');
    expect(bid21('K5.42.AJ2.KQ9432', '1S P')).toBe('2C');           // 13: game forcing
    expect(readAuction(((): AuctionState => { let a = newAuction('N'); for (const c of ['1S', 'P', '2C']) a = applyCall(a, currentBidder(a), parseCall(c)); return a; })(), '2/1').says[2]).toMatch(/Game forcing/);
  });

  it('opener may not pass the forcing no-trump', () => {
    const flat = 'AQ752.K4.Q62.J93';        // 12, 5-3-3-2: passes 1NT in Standard American
    expect(bid21(flat, '1S P 1N P', 'sayc')).toBe('Pass');
    expect(bid21(flat, '1S P 1N P')).toBe('2C');
    expect(bid21('AQ752.K4.QJ62.93', '1S P 1N P')).toBe('2D');
    expect(bid21('AQ7522.K4.Q62.J9', '1S P 1N P')).toBe('2S');
  });

  it('invitational raises go through the forcing no-trump, with three trumps or four', () => {
    const three = 'K52.Q84.AJ72.J32';       // 11 with three spades
    expect(bid21(three, '1S P', 'sayc')).toBe('2D');               // Standard American: a new suit, then raise
    expect(bid21(three, '1S P')).toBe('1N');
    expect(bid21(three, '1S P 1N P 2C P')).toBe('3S');             // then the invitation
    const four = 'K852.Q8.AJ72.932';        // 10 with four spades
    expect(bid21(four, '1S P')).toBe('1N');
    expect(bid21(four, '1S P 1N P 2C P')).toBe('3S');
  });

  it('is off after an overcall or by a passed hand', () => {
    const cards = 'K5.42.AJ2.Q98432';
    expect(bid21(cards, 'P P 1S P')).toBe(bid21(cards, 'P P 1S P', 'sayc'));
    expect(bid21('K5.42.AJ2.KQ9432', '1S 2H')).toBe(bid21('K5.42.AJ2.KQ9432', '1S 2H', 'sayc'));
  });

  it('never stops short of game once a two-over-one has been bid', () => {
    for (let b = 1; b <= 600; b++) {
      const hands = dealBoard('gf-sweep', b);
      /* North deals; rotate so every deal is tried with North opening if it can. */
      const a = whole(hands, '2/1');
      const told = readAuction(a, '2/1');
      const i = a.calls.findIndex((e, k) => /Game forcing/.test(told.says[k] ?? '') && e.call.type === 'bid');
      if (i < 0) continue;
      const theyBid = a.calls.slice(i).some((e) => e.call.type !== 'pass' && ['N', 'S'].includes(e.seat) !== ['N', 'S'].includes(a.calls[i]!.seat));
      if (theyBid) continue;
      const c = finalContract(a)!;
      const game = c.level >= (c.strain === 'N' ? 3 : c.strain === 'H' || c.strain === 'S' ? 4 : 5);
      expect(game, `board ${b}: ${text(a)}`).toBe(true);
    }
  });

  it('carries the system of the robots with the tournament, and keeps it out of their names', () => {
    const roster = [{ id: 'a', name: 'Ann', joinedAt: 1 }, { id: 'b', name: 'Bob', joinedAt: 2 }];
    const cfg = planConfig({ id: 'x', name: 'X', seed: 's', roster, boardsPerRound: 1, rounds: 1, robots: '2/1' });
    expect(cfg.robots).toBe('2/1');
    expect(cfg.pairs.flatMap((p) => p.players).filter((p) => p.bot).every((p) => p.name === 'Robot')).toBe(true);
    const sayc = planConfig({ id: 'x', name: 'X', seed: 's', roster, boardsPerRound: 1, rounds: 1 });
    expect(sayc.robots).toBeUndefined();
    expect(sayc.pairs.flatMap((p) => p.players).filter((p) => p.bot).every((p) => p.name === 'Robot')).toBe(true);
    /* A robot that takes over a seat is named for whose it is. */
    let s = reduce(null, { t: 'start', config: cfg });
    s = reduce(s, { t: 'retire', playerId: 'a' });
    expect(s.tables.flatMap((t) => Object.values(t.seats)).some((p) => p.name === 'Robot for Ann')).toBe(true);

    const meta = makeMeta({ name: 'T', director: 'Ido', start: '2030-01-01T19:30', timeZone: 'UTC', capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Expert'], robots: '2/1' } as never);
    expect(issueBody(meta)).toContain('| **Robots** | 2/1 |');
    expect(parseMeta(issueBody(meta))!.robots).toBe('2/1');
    expect(parseMeta(issueBody({ ...meta, robots: undefined }))!.robots).toBeUndefined();
  });
});

describe('SAYC: jump raises are weak', () => {
  const at = (text: string, calls: string): ReturnType<typeof chooseSayc> => {
    let a: AuctionState = newAuction('N');
    for (const c of calls.split(' ').filter(Boolean)) a = applyCall(a, currentBidder(a), parseCall(c));
    return chooseSayc(hand(text), a, currentBidder(a));
  };

  it('alerts the jump raise as weak, and opener does not take it for an invitation', () => {
    const raise = at('J52.Q842.7632.93', '1H P');
    expect(callToString(raise.call)).toBe('3H');
    expect(raise.alert).toBe(true);
    expect(raise.says).toMatch(/Weak jump raise.*fewer than 6/);
    expect(callToString(at('AK3.KJ975.A4.Q72', '1H P 3H P').call)).toBe('Pass');      // 17: would have accepted a limit raise
    expect(callToString(at('AK3.AKJ75.A4.Q72', '1H P 3H P').call)).toBe('4H');        // 21: bids game anyway
  });

  it('the invitational hand bids a new suit, then raises to invite', () => {
    const inv = 'K52.Q842.AK2.932';      // 12 with four hearts
    expect(callToString(at(inv, '1H P').call)).toBe('2C');
    expect(callToString(at(inv, '1H P 2C P 2H P').call)).toBe('3H');
    expect(at(inv, '1H P 2C P 2H P').says).toMatch(/Invites game/);
    /* Opener accepts with a little extra and declines with a bare minimum. */
    expect(callToString(at('AJ3.KJ975.Q4.K72', '1H P 2C P 2H P 3H P').call)).toBe('4H');
    expect(callToString(at('QJ3.KJ975.Q4.K72', '1H P 2C P 2H P 3H P').call)).toBe('Pass');
  });

  it('the same in a minor, and when the opponents have come in', () => {
    expect(callToString(at('52.842.73.QJ9532', '1C P').call)).toBe('3C');
    expect(callToString(at('J52.Q842.7632.93', '1H 1S').call)).toBe('3H');
    expect(at('J52.Q842.7632.93', '1H 1S').says).toMatch(/Weak jump raise/);
  });

  it('two-over-one jump raises are weak too', () => {
    let a: AuctionState = newAuction('N');
    for (const c of ['1H', 'P']) a = applyCall(a, currentBidder(a), parseCall(c));
    const r = chooseSayc(hand('J52.Q842.7632.93'), a, 'S', '2/1');
    expect(callToString(r.call)).toBe('3H');
    expect(r.says).toMatch(/Weak jump raise/);
    expect(r.alert).toBe(true);
    /* Twelve with four trumps and no suit: invitational, so through the forcing no-trump. */
    expect(callToString(chooseSayc(hand('K52.Q842.AK2.932'), a, 'S', '2/1').call)).toBe('1N');
  });
});

describe('a raise is a jump only when the suit could have been bid lower', () => {
  const at = (text: string, calls: string, sys: '2/1' | 'sayc' = 'sayc'): ReturnType<typeof chooseSayc> => {
    let a: AuctionState = newAuction('N');
    for (const c of calls.split(' ').filter(Boolean)) a = applyCall(a, currentBidder(a), parseCall(c));
    return chooseSayc(hand(text), a, currentBidder(a), sys);
  };
  const weak = 'J52.Q842.7632.93';   // 4 points, four hearts
  const fair = 'K52.Q842.K632.93';   // 9 points, four hearts

  it('3♥ over their 2♠ is the cheapest raise, so it is the ordinary one', () => {
    /* Nothing below 3♥ exists, so a weak hand cannot say "weak" there … */
    const r = at(weak, '1H 2S');
    expect(callToString(r.call)).toBe('Pass');
    /* … and the honest raise keeps its own meaning, unalerted. */
    const good = at(fair, '1H 2S');
    expect(callToString(good.call)).toBe('3H');
    expect(good.says).toMatch(/Raise: support for hearts, 6–10 points/);
    expect(good.alert).toBe(false);
    /* Four trumps are worth the three level, which is already taken, so a
       weak hand has nothing to say: it does not leap to four. */
    expect(callToString(at('J52.Q8432.763.92', '1H 2S').call)).toBe('Pass');
  });

  it('3♥ over their 2♦ is a level higher than needed, so it is the weak jump raise', () => {
    const r = at(weak, '1H 2D');
    expect(callToString(r.call)).toBe('3H');
    expect(r.says).toMatch(/Weak jump raise/);
    expect(r.alert).toBe(true);
    /* The sound hand takes the cheapest raise instead. */
    expect(callToString(at(fair, '1H 2D').call)).toBe('2H');
  });

  it('holds for 1♠ overcalls too: the raise follows whatever they bid', () => {
    /* Partner overcalled 1♠ and they bid 3♦: 3♠ is now the cheapest raise. */
    const plain = at('Q842.J52.7632.93', 'P 1H 1S 3D');
    expect(callToString(plain.call)).toBe('Pass');            // 3 points: not enough for a 3♠ raise
    const sound = at('Q842.K52.K63.932', 'P 1H 1S 3D');
    expect(callToString(sound.call)).toBe('3S');
    expect(sound.says).toMatch(/Raise: three or more spades, 6–10 points/);
    expect(sound.alert).toBe(false);
    /* With only 2♦ bid, 3♠ is a genuine jump and shows a weak hand. */
    const jump = at('Q842.J52.7632.93', 'P 1H 1S 2D');
    expect(callToString(jump.call)).toBe('3S');
    expect(jump.says).toMatch(/Weak jump raise/);
    expect(jump.alert).toBe(true);
  });

  it('reads the same way in two-over-one', () => {
    expect(at(fair, '1H 2S', '2/1').alert).toBe(false);
    expect(at(weak, '1H 2D', '2/1').says).toMatch(/Weak jump raise/);
  });
});

describe('SAYC: after a strong two clubs', () => {
  /* 2♣ is the one opening that promises a hand on its own, so the auction
     does not stop short of game — and opener's 2NT rebid is answered the way
     a 2NT opening is: three clubs asks for a major, three of a red suit is a
     transfer. Opener passing any of them leaves the partnership in a part
     score with 25 or more points between them. */
  const strong = 'AKQ5.AK4.AQ62.K3'; // 25, balanced: opens 2♣, rebids 2NT

  it('answers three clubs over the two no-trump rebid instead of passing', () => {
    expect(bid(strong, '2C P 2D P 2N P 3C P')).not.toBe('Pass');
    expect(bid(strong, '2C P 2D P 2N P 3C P')).toBe('3S'); // four spades
    expect(bid('AK54.A4.AKQ62.K3', '2C P 2D P 2N P 3C P')).toBe('3S');
    expect(bid('A4.AKQ5.AKQ62.K3', '2C P 2D P 2N P 3C P')).toBe('3H');
    expect(bid('A43.A42.AKQ62.KQ', '2C P 2D P 2N P 3C P')).toBe('3D'); // no major
  });

  it('completes a transfer over the two no-trump rebid', () => {
    expect(bid(strong, '2C P 2D P 2N P 3D P')).toBe('3H');
    expect(bid(strong, '2C P 2D P 2N P 3H P')).toBe('3S');
  });

  it('uses the asking bids itself as responder', () => {
    /* Four spades and enough to want a game: ask, do not pass. */
    expect(bid('KJ52.843.K62.932', '2C P 2D P 2N P')).toBe('3C');
    /* Five hearts: transfer. */
    expect(bid('52.KJ843.762.932', '2C P 2D P 2N P')).toBe('3D');
  });

  it('lets a bust pass the two no-trump rebid, and nothing else', () => {
    /* The one exception to the force: 22-24 opposite a hand with nothing in
       it belongs in two no-trump, not in game. */
    expect(bid('52.843.7632.9432', '2C P 2D P 2N P')).toBe('Pass');
    /* Three points is not a bust, and 25 between them is a game. */
    expect(bid('K52.843.7632.943', '2C P 2D P 2N P')).toBe('3N');
    /* A bust with a suit of its own may still improve the contract. */
    expect(bid('Q8642.84.763.943', '2C P 2D P 2N P')).toBe('3H'); // transfer to spades
    /* Every other two club auction is forced to game, bust or no bust. */
    expect(bid('52.843.7632.9432', '2C P 2D P 2S P')).not.toBe('Pass');
    expect(bid('52.843.7632.9432', '2C P 2D P 3C P')).not.toBe('Pass');
    /* And a responder with four points raises the answer to game rather
       than settling in a part score. */
    expect(bid('KJ52.843.762.932', '2C P 2D P 2N P 3C P 3S P')).toBe('4S');
    /* Game reached, the auction may of course stop. */
    expect(bid(strong, '2C P 2D P 2N P 3C P 3S P 4S P')).toBe('Pass');
  });
});

describe('a bid of their suit is the good raise, never a suit of its own', () => {
  /* North deals and passes, so East opens: (1C) 1D (1S) and over to the
     advancer, with both opponents' suits now in play. */
  const theyBidTwo = 'P 1C 1D 1S';

  it.each(['sayc', '2/1'] as const)('%s: the advancer cues the suit on their right', (sys) => {
    expect(callToString(chooseSayc(hand('KJ3.A54.K932.432'), auction(theyBidTwo), 'N', sys).call)).toBe('2S');
  });

  it.each(['sayc', '2/1'] as const)('%s: the overcaller may not pass it', (sys) => {
    const after = auction(`${theyBidTwo} 2S P`);
    const call = callToString(chooseSayc(hand('Q4.K5.AQJ972.863'), after, 'S', sys).call);
    expect(call).not.toBe('Pass');
    /* A minimum overcall signs off in its own suit; it does not leave partner
       playing in the opponents' spades. */
    expect(call).toBe('3D');
  });

  it.each(['sayc', '2/1'] as const)('%s: and reads it as support, not spades', (sys) => {
    const read = readAuction(auction(`${theyBidTwo} 2S`), sys);
    expect(read.says.at(-1)).toContain('good raise of diamonds');
    expect(read.told.at(-1)?.forcing).toBe(true);
    /* Their suit says nothing about holding it. */
    expect(read.know.N.len.S[0]).toBe(0);
    expect(read.know.N.len.D[0]).toBeGreaterThanOrEqual(3);
  });

  it('is still the raise when only the opening side has bid a suit', () => {
    /* (1S) 2C and the advancer has a good raise of clubs. */
    const read = readAuction(auction('P 1S 2C P 2S'), 'sayc');
    expect(read.says.at(-1)).toContain('good raise of clubs');
    expect(read.told.at(-1)?.forcing).toBe(true);
  });

  it('answers it with game when the overcall was worth more than a minimum', () => {
    expect(callToString(chooseSayc(hand('Q4.K5.AQJ972.AK3'), auction(`${theyBidTwo} 2S P`), 'S').call)).not.toBe('3D');
  });
});

describe('a cue at the three level asks for a stopper', () => {
  /* (1H) 1S (2H) and the advancer has no heart stopper but wants a game. */
  const western = 'P 1H 1S 2H';

  it.each(['sayc', '2/1'] as const)('%s: reads three of their suit as the stopper ask', (sys) => {
    const read = readAuction(auction(`${western} 3H`), sys);
    expect(read.says.at(-1)).toContain('stopper in hearts');
    expect(read.told.at(-1)?.forcing).toBe(true);
  });

  it.each(['sayc', '2/1'] as const)('%s: a stopper answers three no-trump', (sys) => {
    expect(callToString(chooseSayc(hand('AQJ952.K4.Q73.83'), auction(`${western} 3H P`), 'S', sys).call)).toBe('3N');
  });

  it.each(['sayc', '2/1'] as const)('%s: without one it goes back to our suit, never a pass', (sys) => {
    const call = callToString(chooseSayc(hand('AQJ952.43.Q73.K8'), auction(`${western} 3H P`), 'S', sys).call);
    expect(call).not.toBe('Pass');
    expect(call).not.toBe('3N');
    expect(call).toBe('3S');
  });

  it('keeps the two-level cue as the raise', () => {
    /* (1C) 1D (1S) 2S is still support for diamonds, not a stopper ask. */
    expect(readAuction(auction('P 1C 1D 1S 2S'), 'sayc').says.at(-1)).toContain('good raise of diamonds');
  });
});

describe('transfers and stolen bids after they overcall our one no-trump', () => {
  /* North deals and passes; East passes; South opens 1NT; West comes in. */
  const nt = 'P P 1N';
  const opener = 'AQ5.KJ4.QJ62.K93';

  it.each(['sayc', '2/1'] as const)('%s: two hearts over their two diamonds is still spades', (sys) => {
    expect(callToString(chooseSayc(hand('KJ932.43.T54.976'), auction(`${nt} 2D`), 'N', sys).call)).toBe('2H');
    /* And the opener completes it rather than passing partner into hearts. */
    expect(callToString(chooseSayc(hand(opener), auction(`${nt} 2D 2H P`), 'S', sys).call)).toBe('2S');
  });

  it.each(['sayc', '2/1'] as const)('%s: two diamonds over their two clubs is still hearts', (sys) => {
    expect(callToString(chooseSayc(hand('43.KJ932.T54.976'), auction(`${nt} 2C`), 'N', sys).call)).toBe('2D');
    expect(callToString(chooseSayc(hand(opener), auction(`${nt} 2C 2D P`), 'S', sys).call)).toBe('2H');
  });

  it.each(['sayc', '2/1'] as const)('%s: doubling their two clubs is Stayman', (sys) => {
    expect(callToString(chooseSayc(hand('KJ92.Q843.K54.97'), auction(`${nt} 2C`), 'N', sys).call)).toBe('X');
    /* Opener answers the stolen bid as if it had been two clubs. */
    expect(callToString(chooseSayc(hand('A54.KJ43.QJ6.K93'), auction(`${nt} 2C X P`), 'S', sys).call)).toBe('2H');
    expect(callToString(chooseSayc(hand('AQ54.K43.QJ6.K93'), auction(`${nt} 2C X P`), 'S', sys).call)).toBe('2S');
    /* No four-card major: the same answer two diamonds would have drawn. */
    expect(callToString(chooseSayc(hand(opener), auction(`${nt} 2C X P`), 'S', sys).call)).toBe('2D');
  });

  it.each(['sayc', '2/1'] as const)('%s: doubling their two diamonds transfers to hearts', (sys) => {
    expect(callToString(chooseSayc(hand('43.KJ932.T54.976'), auction(`${nt} 2D`), 'N', sys).call)).toBe('X');
    expect(callToString(chooseSayc(hand(opener), auction(`${nt} 2D X P`), 'S', sys).call)).toBe('2H');
  });

  it.each(['sayc', '2/1'] as const)('%s: doubling their two hearts transfers to spades', (sys) => {
    expect(callToString(chooseSayc(hand('KJ932.43.T54.976'), auction(`${nt} 2H`), 'N', sys).call)).toBe('X');
    expect(callToString(chooseSayc(hand(opener), auction(`${nt} 2H X P`), 'S', sys).call)).toBe('2S');
  });

  it('says what the stolen bid meant', () => {
    const read = readAuction(auction(`${nt} 2H X`), 'sayc');
    expect(read.says.at(-1)).toContain('five or more spades');
    expect(read.told.at(-1)?.forcing).toBe(true);
  });
});

/* ---------------------------------------------------------- after a fit */

describe('SAYC: game tries, control bids, splinters, reverses, fourth suit', () => {
  const told = (calls: string) => readAuction(auction(calls)).told.at(-1)!;
  const said = (calls: string) => readAuction(auction(calls)).says.at(-1)!;

  it('opener makes a help-suit game try in a weak suit with an invitational hand', () => {
    /* 16 with three small clubs: asks for help there rather than 3♠. */
    expect(bid('AKJ52.K4.A62.932', '1S P 2S P')).toBe('3C');
    /* 19: just bids game. 13: passes. */
    expect(bid('AKJ52.K4.AQ2.K93', '1S P 2S P')).toBe('4S');
    expect(bid('AKJ52.84.Q62.932', '1S P 2S P')).toBe('Pass');
  });

  it('a new suit after a raise is read as a forcing game try, and answered', () => {
    expect(told('1S P 2S P 3C')).toEqual({ tag: 'gametry', forcing: true });
    expect(said('1S P 2S P 3C')).toMatch(/Game try/);
    /* Help (the ace doubleton): accepts. */
    expect(bid('Q83.J962.8754.A2', '1S P 2S P 3C P')).toBe('4S');
    /* No help and a minimum: signs off, but never passes. */
    expect(bid('Q83.J962.Q754.92', '1S P 2S P 3C P')).toBe('3S');
    /* No help but a maximum: accepts. */
    expect(bid('Q83.KJ62.K754.92', '1S P 2S P 3C P')).toBe('4S');
  });

  it('a new suit after a minor is agreed is also forcing, not a place to play', () => {
    expect(told('1D P 2D P 2H').forcing).toBe(true);
    expect(bid('Q83.J96.K8754.92', '1D P 2D P 2H P')).not.toBe('Pass');
  });

  it('starts control bidding below game with slam values, cheapest ace or void first', () => {
    /* Jacoby, opener shows 18+, responder has 14 with the ace of clubs. */
    expect(bid('KQ83.K62.Q54.A92', '1S P 2N P 3S P')).toBe('4C');
  });

  it('a new suit above an agreed major is a control bid, read and answered as one', () => {
    expect(told('1S P 2N P 3S P 4C')).toEqual({ tag: 'control', forcing: true });
    expect(said('1S P 2N P 3S P 4C')).toMatch(/ace or a void in clubs/);
    /* With the ace of diamonds and some interest: shows it. */
    expect(bid('AQJ52.KQ4.A62.93', '1S P 2N P 3S P 4C P')).toBe('4D');
    /* Nothing to show and no extras: signs off. */
    expect(bid('AQJ52.KQ4.Q62.93', '1S P 2N P 3S P 4C P')).toBe('4S');
  });

  it('a new suit at the five level over game in a major is never passed', () => {
    expect(told('1S P 2N P 4S P 5C').tag).toBe('control');
    expect(bid('AQJ52.K84.Q62.93', '1S P 2N P 4S P 5C P')).toBe('5S');
  });

  it('splinters with four trumps, game values and a singleton', () => {
    expect(bid('KQ83.K762.A543.2', '1S P')).toBe('4C');
    expect(bid('A.KQ83.K7652.954', '1H P')).toBe('3S');
    expect(told('1S P 4C')).toEqual({ tag: 'splinter', forcing: true });
    /* Partner sees the shortness: four trumps and a singleton club. */
    const know = readAuction(auction('1S P 4C')).know.S;
    expect(know.len.S[0]).toBe(4);
    expect(know.len.C[1]).toBe(1);
  });

  it('opener values a splinter: no wasted honours and extras look for slam, wasted ones sign off', () => {
    expect(bid('AKJ52.Q84.K62.93', '1S P 4C P')).toBe('4S');            // a minimum
    expect(bid('AKJ52.A84.KQ2.93', '1S P 4C P')).toBe('4H');            // 17, nothing wasted: control bid
    expect(bid('AKJ52.A8.K62.KQ3', '1S P 4C P')).toBe('4S');            // 20, but the KQ of clubs are wasted
  });

  it('after a reverse, 2NT is the weak relay to 3♣, then a part-score', () => {
    expect(told('1D P 1S P 2H').tag).toBe('reverse');
    expect(bid('KJ852.93.Q4.8532', '1D P 1S P 2H P')).toBe('2N');
    expect(told('1D P 1S P 2H P 2N')).toEqual({ tag: 'ingberman', forcing: true });
    expect(bid('A4.AKJ8.KQ8652.4', '1D P 1S P 2H P 2N P')).toBe('3C');
    expect(bid('KJ852.93.Q4.8532', '1D P 1S P 2H P 2N P 3C P')).toBe('3D');
    /* With values instead: forcing to game. */
    expect(bid('KJ852.Q93.K4.853', '1D P 1S P 2H P')).toBe('2S');
    expect(told('1D P 1S P 2H P 2S').forcing).toBe(true);
  });

  it('fourth suit forcing: asks for more, and opener describes the hand', () => {
    expect(bid('AQ85.983.A4.KJ83', '1D P 1S P 2C P')).toBe('2H');
    expect(told('1D P 1S P 2C P 2H')).toEqual({ tag: 'fsf', forcing: true });
    expect(said('1D P 1S P 2C P 2H')).toMatch(/Fourth suit forcing/);
    /* Opener: a heart stopper, no spade support: 2NT. Three spades: raises. */
    expect(bid('K9.A5.AJ763.Q842', '1D P 1S P 2C P 2H P')).toBe('2N');
    expect(bid('K94.A5.AJ76.Q842', '1D P 1S P 2C P 2H P')).toBe('2S');
  });
});

describe('cue bids of their suit', () => {
  const said = (calls: string) => readAuction(auction(calls)).says.at(-1)!;
  const told = (calls: string) => readAuction(auction(calls)).told.at(-1)!;

  it('over their one of a major is Michaels: the other major and a minor', () => {
    /* North opens 1H; East has five spades and five diamonds. */
    expect(bid('KQ975.4.AJ862.93', '1H')).toBe('2H');
    expect(said('1H 2H')).toMatch(/Michaels: five spades and five cards in a minor/);
    expect(told('1H 2H').forcing).toBe(true);
    /* Over hearts and spades too: the other major is hearts. */
    expect(bid('4.KQ975.AJ862.93', '1S')).toBe('2S');
  });

  it('over their minor is still both majors, in the balancing seat too', () => {
    expect(bid('KQ975.AJ862.4.93', '1D')).toBe('2D');
    expect(bid('KQ975.AJ862.4.93', '1D P P')).toBe('2D');
  });

  it('the advancer of Michaels over a major: spades with three, else asks for the minor', () => {
    /* 1H (2H) P, South to advance: three spades bids them. */
    expect(bid('J83.KQ62.Q74.J52', '1H 2H P')).toBe('2S');
    /* Two spades: 2NT asks which minor, and Michaels names it. */
    expect(bid('J8.KQ62.Q743.J52', '1H 2H P')).toBe('2N');
    expect(told('1H 2H P 2N').tag).toBe('michaels-ask');
    expect(bid('KQ975.4.AJ862.93', '1H 2H P 2N P')).toBe('3D');
    expect(bid('KQ975.4.93.AJ862', '1H 2H P 2N P')).toBe('3C');
  });

  it('after partner opened, two of their suit is the good raise', () => {
    /* 1H (1S) 2S: three hearts and limit values. */
    expect(bid('874.Q94.AKJ5.Q43', '1H 1S')).toBe('2S');
    expect(said('1H 1S 2S')).toMatch(/good raise of hearts/);
    expect(told('1H 1S 2S').forcing).toBe(true);
    /* Opener never passes it: a minimum goes back to hearts, extras bid game. */
    expect(bid('75.AKJ985.Q72.84', '1H 1S 2S P')).toBe('3H');
    expect(bid('K5.AKJ985.A72.84', '1H 1S 2S P')).toBe('4H');
  });

  it('at the three level, up to three spades, it asks for a stopper', () => {
    /* 1H (2C) 3C: no club stopper, game values. */
    expect(bid('AQ74.Q4.AKJ5.743', '1H 2C')).toBe('3C');
    expect(said('1H 2C 3C')).toMatch(/stopper in clubs/);
    expect(bid('K5.AJ985.Q72.KJ4', '1H 2C 3C P')).toBe('3N');
  });

  it('is never passed, even when the system has no meaning for it', () => {
    /* (1H) P (2H) 3H: partner has bid no suit, so this cue is off the
       system — but it is still not a place to play. */
    expect(told('1H P 2H 3H').forcing).toBe(true);
    expect(bid('9643.852.Q74.J52', '1H P 2H 3H P')).not.toBe('Pass');
    expect(bid('9643.852.Q74.J52', '1H 2H P')).not.toBe('Pass');
    expect(bid('9643.KJ2.Q74.J52', '1H 1S 2S P')).not.toBe('Pass');
  });

  it('their Stayman or transfer is not their suit: bidding it is natural', () => {
    /* (1NT) P (2C Stayman) 3C is clubs, and may be passed. */
    expect(said('1N P 2C 3C')).not.toMatch(/stopper|Michaels/);
  });
});

describe("SAYC: responder's second suit is forcing, nobody else bidding", () => {
  const FORCED = ['1D P 1S P 2D P 2H P', '1D P 1H P 2D P 2S P', '1C P 1H P 2C P 2D P', '1H P 2C P 2H P 2S P', '1D P 2C P 2D P 2H P',
    '1D P 1S P 1N P 2H P', '1D P 1S P 1N P 2C P', '1D P 1H P 1N P 2C P', '1D P 1H P 1N P 2S P', '1H P 1S P 2H P 3C P', '1S P 2H P 2S P 3C P'];

  it.each(FORCED)('%s: read as forcing, and opener bids on, in either system', (calls) => {
    for (const sys of ['sayc', '2/1'] as const) {
      const a = auction(calls);
      const read = readAuction(a, sys);
      expect(read.told.at(-2)?.forcing).toBe(true);
      for (let k = 0; k < 150; k++) {
        const h = dealBoard('second-suit', k).N;
        expect(callToString(chooseSayc(h, a, 'N', sys).call)).not.toBe('Pass');
      }
    }
  });

  it('leaves alone a responder who has limited the hand, a contested auction, and a raise', () => {
    const forcing = (calls: string): boolean | undefined => readAuction(auction(calls)).told.at(-1)?.forcing;
    expect(forcing('1H P 1N P 2H P 2S')).toBe(false);            // one no-trump: 6 to 9
    expect(forcing('P P 1D P 1S P 1N P 2H')).toBe(false);        // passed at first
    expect(forcing('1D 1H 1S P 2D P 2H')).not.toBe(undefined);   // their suit: a cue, read elsewhere
  });

  it('is how a robot looks for a major, and the weak hand no longer bids it', () => {
    expect(bid('AK965.KQ74.63.Q2', '1D P 1S P 2D P')).toBe('2H');
    expect(bid('AK965.KQ74.63.Q2', '1D P 1S P 1N P')).toBe('2H');
    expect(bid('K9654.Q8742.6.92', '1D P 1S P 1N P')).not.toBe('2H');
    expect(bid('Q4.A965.AQ9763.J', '1D P 1S P 2D P 2H P')).toMatch(/^[34]H$/); // four hearts too
  });
});
