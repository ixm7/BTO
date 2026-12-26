import { describe, expect, it } from 'vitest';
import { applyCall, callToString, illegalReason, newAuction, type AuctionState } from '../src/engine/bidding';
import { cardSuit, hcp, makeCard, SUITS, type Card, type Suit } from '../src/engine/cards';
import { seededRandom } from '../src/engine/deal';
import { chooseSayc, viewOf } from '../src/engine/sayc';
import { handFor, makeQuiz, sameCall, type Spot } from '../src/learn/quiz';
import { SECTIONS, findLessons } from '../src/learn/sections';
import { TOPICS } from '../src/learn/topics';

const at = (s: Spot): AuctionState => s.auction.reduce((a, e) => applyCall(a, e.seat, e.call), newAuction(s.auction[0]?.seat ?? 'S'));
const spots = TOPICS.flatMap((t) => t.spots.map((s) => ({ t, s })));

describe('the lessons', () => {
  it('has every lesson in the menu, under the same name', () => {
    const menu = SECTIONS.flatMap((s) => s.topics).filter((t) => t.id).map((t) => `${t.id} ${t.name}`);
    expect(menu).toEqual(TOPICS.map((t) => `${t.id} ${t.name}`));
  });

  it('finds a lesson as its name is typed', () => {
    const names = (q: string): string[] => findLessons(q).map((f) => f.name);
    expect(names('J')).toEqual(['Jacoby 2NT']);
    expect(names('2nt')).toEqual(['Jacoby 2NT', 'Unusual 2NT']);
    expect(findLessons('hamil')).toEqual([{ id: 'cappelletti', name: 'Cappelletti', via: 'Hamilton' }]);
    expect(names('weak')).toEqual(['Preempts']);
    expect(names('rkc')).toEqual(['RKC (Roman Key Card)']);
    expect(names('roman')).toEqual(['RKC (Roman Key Card)']);
    expect(names('ge')).toEqual(['Gerber']);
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

  it('agrees with the robots where they play the same thing', () => {
    const rand = seededRandom('robots');
    const differ = new Set<string>();
    for (const { t, s } of spots) {
      if (['bergen', 'support', 'dont', 'cappelletti', 'rkc'].includes(t.id) || (t.id === 'gerber' && s.id !== 'over-nt') || s.id.startsWith('rebid-')) continue;
      /* The robots answer every reverse on a weak hand with 2NT, and try for slam with less said about it. */
      for (const k of s.kinds) if (k.id !== 'five' && k.id !== 'long' && !k.also) for (let i = 0; i < 6; i++) {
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
      expect(new Set(q.map((x) => `${x.spot.id}/${x.kind.id}`)).size).toBe(10);
    }
  }, 60_000);

  it('gives examples that are whole hands', () => {
    for (const t of TOPICS) {
      const cards = t.lesson.example.cards.split(' ').flatMap((part) => {
        const [s, ranks] = part.split(':') as [Suit, string];
        return (ranks.match(/10|[2-9JQKA]/g) ?? []).map((r) => makeCard(s, r === '10' ? 10 : '23456789TJQKA'.indexOf(r) + 2));
      });
      expect(new Set(cards).size).toBe(13);
      expect(SUITS.every((s) => cards.some((c) => cardSuit(c) === s))).toBe(true);
      const said = /(\d+) points/.exec(t.lesson.example.why);
      expect(Number(said?.[1])).toBe(hcp(cards));
    }
  });
});
