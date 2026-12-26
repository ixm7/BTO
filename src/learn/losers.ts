/** Losing Trick Count: see topics.ts for the rules the lessons keep to. */
import { SUIT_SYMBOLS, type Suit } from '../engine/cards';
import { ALL, NAME, between, flat, isBid, kind, longest, type Topic } from './hands';
import { PASSED, bid, callText, sameCall, type Hand, type Kind, type Spot } from './quiz';

/** Losers in one suit: the ace, king and queen it lacks, among its first three cards. A queen needs two cards beside it. */
export const suitLosers = (v: Hand, s: Suit): number => { const n = Math.min(v.len[s], 3); return n - v.top(s, n); };
export const losers = (v: Hand): number => ALL.reduce((n, s) => n + suitLosers(v, s), 0);
/** Holdings that some count as half a loser more or less: Qxx, AQx, AQ alone, AJ10, KJ10. The quiz keeps clear of them. */
const disputed = (v: Hand, s: Suit): boolean => {
  const king = v.top(s, 2) - v.top(s, 1) === 1; const queen = v.top(s, 3) - v.top(s, 2) === 1;
  return (queen && !king && v.len[s] >= 2 && (v.len[s] >= 3 || v.top(s, 1) === 1)) || (v.len[s] === 3 && !queen && v.top(s, 3) === 1 && v.top(s, 5) === 3);
};
const has = (v: Hand, n: number): boolean => losers(v) === n && ALL.every((s) => !disputed(v, s));
const count = (v: Hand): string => `Your losers: ${ALL.map((s) => `${suitLosers(v, s)} in ${NAME[s]}`).join(', ')}. That makes ${losers(v)}.`;
const told = (k: Kind, why: string): Kind => ({ ...k, why: (v) => `${count(v)} ${why}` });
const extra = (v: Hand): number => v.hcp + ALL.reduce((n, s) => n + (v.len[s] === 0 ? 5 : v.len[s] === 1 ? 3 : v.len[s] === 2 ? 1 : 0), 0);

function responder(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M]; const quiet = (v: Hand): boolean => longest(v) <= 5 && ALL.every((s) => s === M || v.len[s] <= 4 || (s !== 'S' && s !== 'H')) && (M === 'S' || v.len.S <= 3);
  return {
    id: `raise-${M}`, auction: [{ seat: 'N', call: bid(1, M) }, { seat: 'E', call: PASSED }],
    kinds: [
      told(kind('nine', 2, bid(2, M), (v) => v.len[M] === 3 && quiet(v) && has(v, 9) && between(v.hcp, 6, 8) && extra(v) <= 9, ''), `Partner\u2019s opening usually has seven, and 24 \u2212 16 = 8 tricks. Raise to 2${S}.`),
      told(kind('eight', 2.4, bid(3, M), (v) => v.len[M] === 4 && quiet(v) && has(v, 8) && between(v.hcp, 8, 11) && between(extra(v), 10, 12), ''), `With partner\u2019s seven, 24 \u2212 15 = 9 tricks. Make a limit raise to 3${S}, and let partner decide about game.`),
      told(kind('seven', 2, bid(2, 'N'), (v) => v.len[M] === 4 && quiet(v) && flat(v) && has(v, 7) && between(v.hcp, 13, 15), ''), `With partner\u2019s seven, 24 \u2212 14 = 10 tricks, enough for game. Jacoby 2NT shows a raise to game with four trumps.`),
    ],
    shows: (c) => c.type === 'pass' ? 'Pass shows fewer than 6 points.' : !isBid(c) ? null
      : c.strain === M ? (c.level === 2 ? `2${S} shows support and about nine losers.` : c.level === 3 ? `3${S} shows four trumps and about eight losers.` : c.level === 4 ? `4${S} at once shows long trumps and a weak hand, not a strong raise.` : null)
      : c.strain === 'N' && c.level === 2 ? '2NT is Jacoby: four trumps and enough for game, about seven losers.' : `${callText(c)} says nothing about your support for ${NAME[M]}.`,
  };
}

function opener(M: Suit, level: 2 | 3): Spot {
  const S = SUIT_SYMBOLS[M]; const pd = level === 2 ? 9 : 8; const go = level === 2 ? 5 : 6;
  const mine = (v: Hand): boolean => between(v.len[M], 5, 6) && ALL.every((s) => s === M || v.len[s] < v.len[M] || (v.len[s] === 5 && v.len[M] === 5 && (M === 'S' || s !== 'S')));
  return {
    id: `opener-${M}${level}`, auction: [{ seat: 'S', call: bid(1, M) }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(level, M) }, { seat: 'E', call: PASSED }],
    kinds: [
      told(kind('stop', 1, PASSED, (v) => mine(v) && has(v, 7) && between(v.hcp, 12, level === 2 ? 14 : 13) && (v.len[M] === 5 && flat(v)), ''), `Partner\u2019s raise shows about ${pd === 9 ? 'nine' : 'eight'}, and 24 \u2212 ${7 + pd} = ${17 - pd} tricks. That is ${level === 2 ? 'a part-score' : 'one short of game'}, so pass.`),
      told(kind('go', 1.2, bid(4, M), (v) => mine(v) && has(v, go) && between(v.hcp, level === 2 ? 14 : 12, level === 2 ? 17 : 15) && !flat(v), ''), `Partner\u2019s raise shows about ${pd === 9 ? 'nine' : 'eight'}, and 24 \u2212 14 = 10 tricks. Bid the game. Your shape is worth more than your points say.`),
    ],
    shows: (c) => c.type === 'pass' ? `Pass says that nine tricks or fewer is the likely limit.` : !isBid(c) ? null
      : sameCall(c, bid(4, M)) ? `4${S} needs ten tricks, so about 14 losers between you.` : c.strain === M && c.level === 3 ? `3${S} invites partner to bid game.` : c.level < 4 || (c.level === 4 && level === 3) ? `${callText(c)} looks for more information. The losers already give you the answer.` : null,
  };
}

export const losingTricks: Topic = {
  id: 'losers', name: 'Losing Trick Count', gist: 'Once you have a trump fit, count losers to see how high to go',
  lesson: {
    lead: 'Points work well for balanced hands. When you have found a trump fit and one of you has a shapely hand, they often say too little. Losing Trick Count looks at the hand from the other side: how many tricks could you lose?',
    blocks: [
      { head: 'Counting your losers', points: [
        'Look only at the first three cards of each suit. No suit has more than three losers.',
        'Among those cards, each ace, king or queen you don\u2019t have is a loser.',
        'A void has no losers. A singleton has one, unless it is the ace.',
        'A doubleton has two, less one for the ace and one for the king. A queen doesn\u2019t help there.'] },
      { head: 'Some examples', calls: [['Three small', '3 losers'], ['Kxx or Axx', '2 losers'], ['Qx', '2 losers'], ['AKx or KQx', '1 loser'], ['Kx', '1 loser'], ['A singleton king', '1 loser']] },
      { head: 'What partner usually has', calls: [['An opening bid', '7 losers'], ['A raise to two', '9 losers'], ['A limit raise', '8 losers'], ['A raise that forces to game', '7 losers']] },
      { head: 'How high to go', points: [
        'Add your losers to partner\u2019s and take the total from 24. That is about how many tricks you will win.',
        '14 losers between you: ten tricks, so game in a major.',
        '13 losers: eleven tricks, so game in a minor.',
        '12 losers: twelve tricks, a small slam. Check for aces first.'] },
      { head: 'Easy to get wrong', points: [
        'Using it without a fit. You need at least eight trumps between you.',
        'Using it for notrump.',
        'Treating it as exact. It counts an ace and a king as equals, so a hand with several aces is a little better than its count, and one with none a little worse.'] }],
    example: { cards: 'S:KJ84 H:6 D:A9532 C:873', auction: 'Partner opens 1♠', call: '3♠', why: 'Only 8 points, but the losers are 2 in spades, 1 in hearts, 2 in diamonds and 3 in clubs, which makes 8. With partner\u2019s seven, 24 \u2212 15 = 9 tricks. That is a limit raise.' },
    version: 'This is the basic count, in whole losers. Many players refine it with half losers, mostly for a queen without the king, so the quiz avoids those holdings. Some take the total from 18 instead, which gives the level to bid. The robots don\u2019t count losers: they add points for short suits.',
    more: { text: 'BridgeBum on Losing Trick Count', href: 'https://www.bridgebum.com/losing_trick_count.php' },
  },
  spots: [responder('S'), responder('H'), opener('S', 2), opener('H', 2), opener('S', 3), opener('H', 3)],
};
