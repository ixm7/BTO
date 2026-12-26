import { describe, expect, it } from 'vitest';
import { applyCall, callToString, finalContract, illegalReason, isAuctionOver, newAuction, type AuctionState } from '../src/engine/bidding';
import { cardSuit, hcp, makeCard, SUITS, type Card, type Suit } from '../src/engine/cards';
import { seededRandom } from '../src/engine/deal';
import { chooseSayc, viewOf } from '../src/engine/sayc';
import { handFor, isCardSpot, makeQuiz, sameCall, type AnySpot, type Spot } from '../src/learn/quiz';
import { SECTIONS, findLessons } from '../src/learn/sections';
import { losers, suitLosers } from '../src/learn/losers';
import { TOPICS } from '../src/learn/topics';

const at = (s: AnySpot): AuctionState => s.auction.reduce((a, e) => applyCall(a, e.seat, e.call), newAuction(s.auction[0]?.seat ?? 'S'));
const spots = TOPICS.flatMap((t) => t.spots.filter((s): s is Spot => !isCardSpot(s)).map((s) => ({ t, s })));
const cardSpots = TOPICS.flatMap((t) => t.spots.filter(isCardSpot).map((s) => ({ t, s })));

describe('the lessons', () => {
  it('has every lesson in the menu, under the same name', () => {
    const menu = SECTIONS.flatMap((s) => s.topics).filter((t) => t.id).map((t) => `${t.id} ${t.name}`);
    expect(menu).toEqual(TOPICS.map((t) => `${t.id} ${t.name}`));
  });

  it('finds a lesson as its name is typed', () => {
    const names = (q: string): string[] => findLessons(q).map((f) => f.name);
    expect(names('J').sort()).toEqual(['Jacoby 2NT', 'Transfers']);
    expect(names('2nt').slice(0, 2)).toEqual(['Jacoby 2NT', 'Unusual 2NT']);
    expect(findLessons('hamil')).toEqual([{ id: 'cappelletti', name: 'Cappelletti', via: 'Hamilton' }]);
    expect(names('weak')).toEqual(['Preemptive Bids']);
    expect(names('cue')).toEqual(['Control-Showing Cue Bids', 'Overcalls', 'Michaels']);
    expect(names('nmf')).toEqual(['New Minor Forcing']);
    expect(names('rkc')).toEqual(['RKC (Roman Key Card)']);
    expect(names('roman')).toEqual(['RKC (Roman Key Card)', 'Odd/Even']);
    expect(names('ge')).toEqual(['Gerber']);
    expect(names('fourth')).toEqual(['Fourth Suit Forcing', 'Which Card to Lead']);
    expect(names('upside')).toEqual(['UDCA (Upside-Down)']);
    expect(names('  ')).toEqual([]);
    expect(names('acoby')).toEqual([]);
  });

  it('asks for a legal call, at South\u2019s turn, with a hand that can be found', () => {
    const rand = seededRandom('kinds');
    for (const { t, s } of spots) {
      for (const k of s.kinds) {
        expect(illegalReason(at(s), 'S', k.call), `${t.id} ${s.id} ${k.id}`).toBeNull();
        const hand = handFor(k, rand);
        expect(hand, `${t.id} ${s.id} ${k.id}`).not.toBeNull();
        expect(new Set(hand).size).toBe(13);
      }
    }
  }, 60_000);

  it('never has two right answers for one hand', () => {
    const rand = seededRandom('overlap');
    for (const { t, s } of spots) {
      for (const k of s.kinds) {
        for (let i = 0; i < 6; i++) {
          const v = viewOf(handFor(k, rand) as Card[]);
          for (const o of s.kinds) if (o.fits(v)) expect(sameCall(o.call, k.call), `${t.id} ${s.id}: ${k.id} and ${o.id}`).toBe(true);
        }
      }
    }
  }, 60_000);

  it('can say what each right answer would have shown, for whoever picks it wrongly', () => {
    for (const { t, s } of spots) for (const k of s.kinds) expect(s.shows(k.call), `${t.id} ${s.id} ${callToString(k.call)}`).toBeTruthy();
  });

  it('counts losers the usual way', () => {
    const cards = (text: string): Card[] => text.split('.').flatMap((r, k) => [...r].map((x) => makeCard((['S', 'H', 'D', 'C'] as Suit[])[k]!, '23456789TJQKA'.indexOf(x) + 2)));
    const by = (text: string): number[] => (['S', 'H', 'D', 'C'] as Suit[]).map((s) => suitLosers(viewOf(cards(text)), s));
    expect(by('KJ84.6.A9532.873')).toEqual([2, 1, 2, 3]);
    expect(by('Q5.A.AKQ432.K762')).toEqual([2, 0, 0, 2]);
    expect(by('KQ952.K4.AK3.T86')).toEqual([1, 1, 1, 3]);
    expect(by('AQJT98.K.Q86532.')).toEqual([1, 1, 2, 0]);
    expect(losers(viewOf(cards('A5432.K8.QJ32.K6')))).toBe(6);
  });

  it('agrees with the robots where they play the same thing', () => {
    const rand = seededRandom('robots');
    const differ = new Set<string>();
    for (const { t, s } of spots) {
      if (['bergen', 'support', 'dont', 'cappelletti', 'rkc', 'newminor', 'inverted', 'drury'].includes(t.id) || (t.id === 'gerber' && s.id !== 'over-nt') || s.id.startsWith('rebid-') || s.id.startsWith('arrive-') || t.id === 'controls') continue;
      /* The robots answer every reverse on a weak hand with 2NT, and try for slam with less said about it. */
      for (const k of s.kinds) if (!(t.id === 'reverses' && k.id === 'five') && !(t.id === 'fourthsuit' && k.id === 'invite') && !(t.id === 'losers' && ['eight', 'go'].includes(k.id)) && k.id !== 'long' && !k.also) for (let i = 0; i < 6; i++) {
        const hand = handFor(k, rand) as Card[];
        const robot = chooseSayc(hand, at(s), 'S', '2/1').call;
        if (!sameCall(robot, k.call)) differ.add(`${t.id} ${s.id} ${k.id}: ${callToString(k.call)}, robot ${callToString(robot)}`);
      }
    }
    expect([...differ]).toEqual([]);
  }, 60_000);

  it('has ten questions, and does not repeat a kind of hand while others wait', () => {
    const rand = seededRandom('quiz');
    for (const t of TOPICS) {
      const q = makeQuiz(t.spots, 10, rand);
      expect(q).toHaveLength(10);
      const all = t.spots.reduce((n, s) => n + s.kinds.length, 0);
      expect(new Set(q.map((x) => `${x.spot.id}/${x.kind.id}`)).size, t.id).toBe(Math.min(10, all));
    }
  }, 60_000);

  it('asks for a card that is there, and always the same one from the same hand', () => {
    const rand = seededRandom('cards');
    for (const { t, s } of cardSpots) for (const k of s.kinds) for (let i = 0; i < 6; i++) {
      const name = `${t.id} ${s.id} ${k.id}`;
      const hand = handFor(k, rand, s.deal) as Card[];
      expect(hand, name).not.toBeNull();
      const right = k.right(hand);
      expect(right.length, name).toBeGreaterThan(0);
      expect(right.every((c) => hand.includes(c)), name).toBe(true);
      expect(right.length, name).toBeLessThan(hand.length);
      expect(k.why(hand), name).not.toMatch(/undefined|null/);
      for (const c of hand) if (!right.includes(c)) expect(s.shows(c, hand), name).not.toMatch(/undefined|null/);
      if (s.partner !== undefined) expect(hand).not.toContain(s.partner);
      for (const o of s.kinds) if (o.fits(viewOf(hand), hand)) expect(o.right(hand)[0], `${name} and ${o.id}`).toBe(right[0]);
    }
  }, 60_000);

  it('takes any odd or even discard that asks for the right suit', () => {
    const s = cardSpots.find(({ t, s: x }) => t.id === 'oddeven' && x.id === 'give-H')!.s;
    const hand = [makeCard('H', 14), makeCard('H', 13), makeCard('H', 5), makeCard('H', 2), makeCard('D', 2), makeCard('S', 8), makeCard('S', 3), makeCard('D', 9), makeCard('D', 11)];
    const like = s.kinds.find((k) => k.id === 'like')!;
    expect(like.fits(viewOf(hand), hand)).toBe(true);
    expect(like.right(hand)).toEqual([makeCard('H', 5), makeCard('D', 2), makeCard('S', 8)]);
  });

  it('puts South on lead', () => {
    for (const { t, s } of cardSpots) if (s.auction.length) {
      const a = at(s);
      for (const [i, e] of s.auction.entries()) expect(illegalReason({ ...a, calls: a.calls.slice(0, i) }, e.seat, e.call), `${t.id} ${s.id} ${i}`).toBeNull();
      expect(isAuctionOver(a), s.id).toBe(true);
      expect(finalContract(a)?.declarer, s.id).toBe('E');
    }
  });

  it('gives examples that are whole hands', () => {
    for (const t of TOPICS) {
      const cards = t.lesson.example.cards.split(' ').flatMap((part) => {
        const [s, ranks] = part.split(':') as [Suit, string];
        return (ranks.match(/10|[2-9JQKA]/g) ?? []).map((r) => makeCard(s, r === '10' ? 10 : '23456789TJQKA'.indexOf(r) + 2));
      });
      const discard = t.lesson.example.verb === 'Discard';
      expect(new Set(cards).size, t.id).toBe(discard ? 10 : 13);
      if (!discard) expect(SUITS.every((s) => cards.some((c) => cardSuit(c) === s))).toBe(true);
      const said = /(\d+) points/.exec(t.lesson.example.why);
      if (said || !t.lesson.example.verb) expect(Number(said?.[1]), t.id).toBe(hcp(cards));
    }
  });
});
