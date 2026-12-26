/** More lessons: see topics.ts for the first four and the rules they keep to. */
import { SUIT_SYMBOLS, type Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import { ALL, NAME, between, flat, good, isBid, kind, longest, major, opensMajor, order, shortest, working, type Topic } from './hands';
import { DOUBLED, PASSED, bid, callText, sameCall, type Hand, type Kind, type Spot } from './quiz';

const one = (s: Suit): string => NAME[s].slice(0, -1);
const others = (...s: Suit[]): Suit[] => ALL.filter((x) => !s.includes(x));

/* =============================================================== splinters */

const splinterCall = (M: Suit, s: Suit): Call => bid(M === 'H' && s === 'S' ? 3 : 4, s);

function splinterResponse(M: Suit): Spot {
  return {
    id: `splinter-1${M}`, auction: [{ seat: 'N', call: bid(1, M) }, { seat: 'E', call: PASSED }],
    kinds: [
      ...others(M).map((s) => kind(`short-${s}`, 3, splinterCall(M, s),
        (v) => v.len[M] === 4 && v.len[s] <= 1 && v.pts(s) === 0 && between(v.hcp, 12, 14) && others(M, s).every((x) => between(v.len[x], 3, 5)),
        `Four trumps, enough for game and ${s === 'S' ? 'at most one spade' : `at most one ${one(s)}`}. One bid tells partner all three.`)),
      kind('flat', 2, bid(2, 'N'), (v) => between(v.len[M], 4, 5) && between(v.hcp, 14, 17) && flat(v) && longest(v) <= 5,
        `Four trumps and enough for game, but no singleton or void to show. That is Jacoby 2NT.`),
      ...(['C', 'D'] as Suit[]).map((s) => kind(`three-${s}`, 1, bid(2, s),
        (v) => v.len[M] === 3 && v.len[s] === 5 && shortest(v) === 1 && between(v.hcp, 13, 16) && others(M, s).every((x) => v.len[x] <= 4) && v.len[M === 'H' ? 'S' : 'H'] <= 3,
        `You have a singleton and enough for game, but only three trumps. A splinter promises four. Bid your suit first and support ${NAME[M]} next.`)),
      kind('weak', 1.5, bid(4, M), (v) => v.len[M] === 5 && between(v.hcp, 4, 7) && shortest(v) <= 1,
        `Five trumps and a short suit, but a weak hand. A splinter would invite partner to look for a slam. Just bid game.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows fewer than 6 points.';
      if (!isBid(c)) return null;
      if (c.strain !== 'N' && c.strain !== M && sameCall(c, splinterCall(M, c.strain))) return `${callText(c)} is a splinter: four trumps, game values, and at most one ${one(c.strain)}.`;
      if (c.level === 2 && c.strain === 'N') return `2NT is Jacoby: four trumps and 13 or more points, usually without a short suit.`;
      if (c.strain === M) return c.level === 4 ? `${callText(c)} shows five trumps and a weak hand.` : c.level === 2 ? `${callText(c)} shows only 6\u201310 points.` : c.level === 3 ? `${callText(c)} is not forcing.` : null;
      if (c.strain !== 'N' && c.level <= 2) return `${callText(c)} is natural, and says nothing yet about ${NAME[M]}.`;
      return null;
    },
  };
}

function afterSplinter(M: Suit, s: Suit): Spot {
  const S = SUIT_SYMBOLS[s];
  const rest = others(M, s);
  return {
    id: `after-splinter-1${M}-${s}`,
    auction: [{ seat: 'S', call: bid(1, M) }, { seat: 'W', call: PASSED },
      { seat: 'N', call: splinterCall(M, s), alert: `Splinter: four or more ${NAME[M]}, game values, at most one ${one(s)}` }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('wasted', 1, bid(4, M), (v) => v.len[M] === 5 && opensMajor(v) && between(v.hcp, 12, 14) && v.top(s, 1) === 0 && v.pts(s) >= 4 && v.len[s] >= 3,
        `Partner has at most one ${one(s)}, so your high ${NAME[s]} are mostly wasted. Take those points away and there is no slam. Sign off in game.`),
      { ...kind('go', 1, bid(4, 'N'), (v) => between(v.len[M], 5, 6) && shortest(v) >= 2 && between(v.hcp, 18, 19) && v.pts(s) === 0 && v.len[s] >= 3 && v.top(M, 3) >= 2 && rest.every((x) => v.top(x, 2) >= 1) && v.aces >= 2,
        `You have nothing wasted in ${NAME[s]}, so all your points are working and partner takes care of the ${S} losers. Try for slam. 4NT asks for aces, and a control bid in a new suit is just as good.`),
        also: (c, v) => isBid(c) && c.strain !== 'N' && rest.includes(c.strain) && c.level <= 5 && v.top(c.strain, 1) === 1 && !(c.level === 5 && order(c.strain) > order(M)) },
    ],
    shows: (c) => {
      if (c.type === 'pass') return `Pass would leave you playing in ${callText(splinterCall(M, s))}, partner's short suit.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 4 ? `${callText(c)} signs off. It says you see no slam.` : null;
      if (c.level === 4 && c.strain === 'N') return '4NT asks for aces, on the way to a slam.';
      if (c.strain !== 'N' && rest.includes(c.strain)) return `${callText(c)} shows the ace or a void in ${NAME[c.strain]}, and interest in a slam.`;
      return null;
    },
  };
}

export const splinters: Topic = {
  id: 'splinters', name: 'Splinters', gist: 'Jump to show four trumps, game values and a short suit',
  lesson: {
    lead: 'Partner opens 1♥ or 1♠, and you have four trumps, enough for game and a singleton or void. A double jump in your short suit says all of that at once. Partner can then see whether the two hands fit well enough for a slam.',
    blocks: [
      { head: 'Which bids are splinters', calls: [
        ['1♥ 3♠', 'Four hearts, at most one spade'],
        ['1♥ 4♣ or 4♦', 'Four hearts, at most one card in the suit bid'],
        ['1♠ 4♣, 4♦ or 4♥', 'Four spades, at most one card in the suit bid']],
      note: 'You need about 12\u201315 points. With a singleton ace or king, choose another bid: partner will think high cards in that suit are wasted.' },
      { head: 'What opener looks for', points: [
        'Small cards opposite the short suit are good news. All your points are in the other suits, where they work.',
        'The ace opposite the short suit is fine too.',
        'The king, queen or jack opposite the short suit is mostly wasted. Don\u2019t count those points.'] },
      { head: 'Opener\u2019s next bid', calls: [
        ['Four of the major', 'Not interested in a slam'],
        ['4NT', 'Asks for aces'],
        ['A new suit', 'Shows a control there and interest in a slam']] },
      { head: 'Easy to get wrong', points: [
        'Partner\u2019s 4♣ isn\u2019t a club suit. Never pass a splinter.',
        'Three trumps aren\u2019t enough, even with a singleton.',
        'With four trumps, game values and no short suit, bid Jacoby 2NT.'] },
    ],
    example: { cards: 'S:KJ84 H:7 D:AQ73 C:K1062', auction: 'Partner opens 1♠', call: '4♥', why: 'Four spades, 13 points and a singleton heart. If partner has three small hearts, a slam may be there with fewer points than usual.' },
    version: 'This covers splinters in reply to 1♥ and 1♠, which the robots also play. Many partnerships use them later in the auction too.',
    more: { text: 'Larry Cohen on splinter bids', href: 'https://www.larryco.com/bridge-articles/splinter-bids' },
  },
  spots: [...(['H', 'S'] as Suit[]).map(splinterResponse), ...(['H', 'S'] as Suit[]).flatMap((M) => others(M).map((s) => afterSplinter(M, s)))],
};

/* ================================================================ reverses */

function openerRebids(x: Suit): Spot {
  const higher = (['D', 'H'] as Suit[]).filter((s) => order(s) > order(x));
  const X = NAME[x];
  const kinds: Kind[] = [];
  if (x !== 'H') {
    for (const s of higher) {
      const rest = others(x, s, 'S');
      kinds.push(kind(`reverse-${s}`, 3, bid(2, s), (v) => between(v.len[x], 5, 6) && v.len[s] === 4 && between(v.hcp, 17, 18) && v.len.S <= 3 && rest.every((r) => v.len[r] <= 3),
        `Longer ${X} than ${NAME[s]}, and 17 or more points. This is a reverse: it shows both suits and the extra strength, and partner must bid again.`));
      kinds.push(kind(`light-${s}`, 2.5, bid(2, x), (v) => v.len[x] === 6 && v.len[s] === 4 && between(v.hcp, 12, 14) && v.len.S <= 2,
        `The right shape for a reverse, but a minimum opening. ${callText(bid(2, s))} would promise 17 or more, because partner may have to go to the three level to go back to ${X}. Rebid your long suit.`));
    }
    kinds.push(kind('jump', 1.5, bid(3, x), (v) => v.len[x] === 6 && between(v.hcp, 16, 17) && v.len.S <= 2 && others(x).every((r) => v.len[r] <= 3) && good(v, x),
      `Extra strength, but only one suit. Jump in it. A reverse would promise four cards in the second suit.`));
    kinds.push(kind('balanced', 1.5, bid(2, 'N'), (v) => v.balanced && between(v.hcp, 18, 19) && v.len.S <= 3 && v.len[x] >= 4 && others(x).every((r) => v.len[r] < v.len[x] || (v.len[r] === v.len[x] && order(r) < order(x) && x === 'D')),
      `A strong balanced hand. A jump to 2NT shows exactly that. A reverse would promise an unbalanced hand.`));
  }
  for (const s of (['C', 'D'] as Suit[]).filter((r) => order(r) < order(x))) {
    kinds.push(kind(`lower-${s}`, 2, bid(2, s), (v) => v.len[x] === 5 && v.len[s] === 4 && between(v.hcp, 12, 15) && v.len.S <= 2 && others(x, s, 'S').every((r) => v.len[r] <= 3),
      `Your second suit is lower than your first, so this is not a reverse. Partner can go back to ${X} at the two level, and you don\u2019t need extra strength.`));
  }
  return {
    id: `opener-1${x}`,
    auction: [{ seat: 'S', call: bid(1, x) }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(1, 'S') }, { seat: 'E', call: PASSED }],
    kinds,
    shows: (c) => {
      if (c.type === 'pass') return 'Partner\u2019s new suit is forcing. You must bid again.';
      if (!isBid(c)) return null;
      if (c.strain === 'S') return c.level === 2 ? '2♠ shows a minimum with support for spades.' : `${callText(c)} shows four spades and extra strength.`;
      if (c.strain === 'N') return c.level === 1 ? '1NT shows a balanced minimum, 12\u201314 points.' : c.level === 2 ? '2NT shows a balanced 18\u201319 points.' : null;
      if (c.strain === x) return c.level === 2 ? `${callText(c)} shows long ${X} and a minimum.` : c.level === 3 ? `${callText(c)} shows six or more ${X} and about 16\u201318 points.` : null;
      if (c.level === 2) return order(c.strain) > order(x) ? `${callText(c)} is a reverse: four ${NAME[c.strain]}, longer ${X}, and 17 or more points.` : `${callText(c)} shows four or more ${NAME[c.strain]}, with no extra strength promised.`;
      if (c.level === 3 && order(c.strain) < order(x)) return `${callText(c)} is a jump shift: 19 or more points.`;
      return null;
    },
  };
}

/** Partner opened x, heard y, and reversed into z. */
function afterReverse(x: Suit, y: Suit, z: Suit): Spot {
  const fourth = others(x, y, z)[0] as Suit;
  const kinds: Kind[] = [
    kind('five', 2, bid(2, y), (v) => v.len[y] === 5 && between(v.hcp, 6, 8) && v.len[z] <= 3 && v.len[x] <= 3,
      `Partner\u2019s reverse is forcing, so you must bid. Five ${NAME[y]} are worth showing: partner may have three. This doesn\u2019t promise any extra strength.`),
    kind('weak', 2, bid(2, 'N'), (v) => v.len[y] === 4 && between(v.hcp, 5, 6) && v.len[z] <= 3 && v.len[fourth] <= (major(fourth) ? 4 : 5) && v.len[x] <= 4,
      `A weak hand with nothing new to show. 2NT is the way to say so. It asks partner to bid 3♣, and you can then stop in a part-score.`),
    kind('notrump', 1.5, bid(3, 'N'), (v) => v.len[y] === 4 && between(v.hcp, 9, 12) && v.stop(fourth) && v.len[z] <= 3 && v.len[x] <= 3 && v.len[fourth] <= (major(fourth) ? 4 : 5),
      `Partner has 17 or more, so there is enough for game, and you have the unbid suit stopped.`),
    kind('support', 1.5, bid(3, x), (v) => v.len[y] === 4 && v.len[x] >= 4 && between(v.hcp, 9, 12) && !v.stop(fourth) && v.len[z] <= 3,
      `Partner has five or more ${NAME[x]} and you have four. Above 2NT every bid is forcing to game, so there is no need to jump.`),
  ];
  if (major(z)) {
    kinds.push(kind('fit', 1.5, bid(3, z), (v) => v.len[y] === 5 && v.len[z] === 4 && between(v.hcp, 9, 12),
      `Partner showed four ${NAME[z]} and you have four too. Agree the suit. It is forcing to game, so partner can still look for a slam.`));
  }
  return {
    id: `after-1${x}-1${y}-2${z}`,
    auction: [{ seat: 'N', call: bid(1, x) }, { seat: 'E', call: PASSED }, { seat: 'S', call: bid(1, y) }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(2, z) }, { seat: 'E', call: PASSED }],
    kinds,
    shows: (c) => {
      if (c.type === 'pass') return 'A reverse is forcing for one round. You may not pass.';
      if (!isBid(c)) return null;
      if (c.strain === y) return c.level === 2 ? `${callText(c)} shows five or more ${NAME[y]}, and may be weak.` : c.level === 3 ? `${callText(c)} shows long ${NAME[y]} and is forcing to game.` : null;
      if (c.strain === 'N') return c.level === 2 ? '2NT shows a weak hand and asks partner to bid 3♣.' : c.level === 3 ? `3NT shows enough for game, with ${NAME[fourth]} stopped.` : null;
      if (c.strain === x) return `${callText(c)} shows support for ${NAME[x]} and is forcing to game.`;
      if (c.strain === z) return `${callText(c)} shows four ${NAME[z]} and enough for game.`;
      return `${callText(c)} is the fourth suit. It is forcing, and asks partner to say more.`;
    },
  };
}

export const reverses: Topic = {
  id: 'reverses', name: 'Reverses', gist: 'Opener\u2019s second suit is higher than the first, which shows a strong hand',
  lesson: {
    lead: 'You open 1♣, partner bids 1♠, and you bid 2♥. If partner likes clubs better, it now takes a bid at the three level to say so. Pushing partner that high needs a good hand, so a second suit that is higher than your first, at the two level, promises extra strength.',
    blocks: [
      { head: 'Reverse or not?', calls: [
        ['1♣ 1♠ 2♥', 'A reverse. Hearts are higher than clubs'],
        ['1♦ 1♠ 2♥', 'A reverse'],
        ['1♥ 1♠ 2♦', 'Not a reverse. Partner can go back to 2♥'],
        ['1♣ 1♥ 1♠', 'Not a reverse. You are still at the one level']],
      note: 'A reverse shows about 17 or more points, four or more cards in the second suit, and more cards in the first. It is forcing for one round.' },
      { head: 'With a minimum opening', points: [
        'Rebid your first suit if it has six cards.',
        'Rebid 1NT if you are balanced.',
        'Don\u2019t bid the higher suit. Partner will expect 17 points.'] },
      { head: 'Partner\u2019s replies to 1♣ 1♠ 2♥', calls: [
        ['2♠', 'Five or more spades. May be weak'],
        ['2NT', 'A weak hand. Asks you to bid 3♣, so that we can stop'],
        ['3♣ or 3♥', 'Support, forcing to game'],
        ['3NT', 'Enough for game, with the unbid suit stopped']],
      note: 'After 2NT, bid 3♣ with an ordinary reverse. Partner will pass or choose a part-score.' },
      { head: 'Easy to get wrong', points: [
        'Shape alone isn\u2019t enough. Six clubs and four hearts with 13 points is a 2♣ rebid.',
        'With 18 or 19 balanced points, jump to 2NT.',
        'Never pass partner\u2019s reverse.'] },
    ],
    example: { cards: 'S:A7 H:KQ84 D:6 C:AKJ952', auction: 'You open 1♣ and partner bids 1♠', call: '2♥', why: 'Six clubs, four hearts and 17 points. Partner now knows about both suits and the strength.' },
    version: 'Using 2NT as the weak reply is called Ingberman (or Lebensohl over reverses). Not every pair plays it, so check with your partner. The robots do, but on a weak hand they bid 2NT even with five cards in their major.',
    more: { text: 'Karen Walker on replies to a reverse', href: 'https://kwbridge.com/rev-leb.htm' },
  },
  spots: [openerRebids('C'), openerRebids('D'), openerRebids('H'), afterReverse('C', 'S', 'H'), afterReverse('D', 'S', 'H'), afterReverse('C', 'H', 'D')],
};

/* ================================================================ preempts */

const openPreempt: Spot = {
  id: 'open', auction: [],
  kinds: [
    ...(['S', 'H', 'D'] as Suit[]).map((s) => kind(`two-${s}`, 2.5, bid(2, s), (v) => v.len[s] === 6 && good(v, s) && between(v.hcp, 6, 9) && shortest(v) >= 1 && others(s).every((x) => v.len[x] <= (major(x) ? 3 : 4)),
      `Six good ${NAME[s]} and a weak hand: a weak two. It takes a whole level away from them, and tells partner what to lead.`)),
    ...ALL.map((s) => kind(`three-${s}`, 1.6, bid(3, s), (v) => v.len[s] === 7 && v.top(s, 5) >= 3 && good(v, s) && between(v.hcp, 5, 9) && others(s).every((x) => v.len[x] <= (major(x) ? 3 : 4)),
      `Seven good ${NAME[s]} and a weak hand. A seventh card is worth another level, so open three.`)),
    ...(['S', 'H'] as Suit[]).map((s) => kind(`four-${s}`, 0.9, bid(4, s), (v) => v.len[s] === 8 && good(v, s) && v.top(s, 5) >= 3 && between(v.hcp, 5, 9),
      `Eight good ${NAME[s]} and a weak hand. Go straight to game: you may make it, and they have no room left.`)),
    ...(['S', 'H'] as Suit[]).map((s) => kind(`poor-${s}`, 1.2, PASSED, (v) => v.len[s] === 6 && v.top(s, 3) === 0 && between(v.hcp, 5, 9) && others(s).every((x) => v.len[x] <= 4),
      `Six ${NAME[s]}, but a poor suit. A preempt asks partner to trust the suit and to lead it. Your points are elsewhere, so pass.`)),
    kind('clubs', 1.2, PASSED, (v) => v.len.C === 6 && between(v.hcp, 6, 9) && v.top('C', 3) <= 1 && v.top('C', 5) <= 2 && others('C').every((x) => v.len[x] <= 3),
      `There is no weak two in clubs: 2♣ is the strong opening. This suit is too short and too ragged for 3♣, so pass.`),
    ...(['S', 'H'] as Suit[]).map((s) => kind(`one-${s}`, 1.2, bid(1, s), (v) => v.len[s] === 6 && between(v.hcp, 12, 15) && others(s).every((x) => v.len[x] <= 4),
      `Six ${NAME[s]}, but too strong for a preempt. With an opening hand, open one and leave room to find the right contract.`)),
  ],
  shows: (c) => {
    if (c.type === 'pass') return 'Pass says you have no opening bid and no good long suit.';
    if (!isBid(c)) return null;
    if (c.strain === 'N') return c.level === 1 ? '1NT shows a balanced 15\u201317 points.' : c.level === 2 ? '2NT shows a balanced 20\u201321 points.' : null;
    if (c.level === 1) return `${callText(c)} shows an opening hand, 12 or more points.`;
    if (c.level === 2) return c.strain === 'C' ? '2♣ is the strong opening: 22 or more points.' : `${callText(c)} is a weak two: a good six-card suit and about 5\u201310 points.`;
    if (c.level === 3) return `${callText(c)} shows a good seven-card suit and a weak hand.`;
    if (c.level === 4) return `${callText(c)} shows an eight-card suit and a weak hand.`;
    return null;
  },
};

function answerPreempt(level: 2 | 3, s: Suit): Spot {
  const S = SUIT_SYMBOLS[s];
  const kinds: Kind[] = [
    kind('strong', 1.2, bid(4, s), (v) => between(v.len[s], level === 2 ? 3 : 2, 3) && between(v.hcp, 17, 19) && flat(v) && longest(v) <= 5,
      `Partner has ${level === 2 ? 'six' : 'seven'} ${NAME[s]} and most of the missing strength is in your hand. Bid the game.`),
    kind('misfit', 1.5, PASSED, (v) => v.len[s] <= 1 && between(v.hcp, 9, 13) && longest(v) <= 5,
      `No fit, and not enough for game opposite a weak hand. Bidding on only makes things worse, so pass.`),
  ];
  if (level === 2) {
    kinds.push(kind('raise', 2, bid(3, s), (v) => v.len[s] === 3 && between(v.hcp, 6, 10) && flat(v) && longest(v) <= 5,
      `Nine trumps between you and a weak hand opposite. Raise to the three level to make it harder still for them. It isn\u2019t an invitation, and partner will pass.`));
    kinds.push(kind('jump', 1.2, bid(4, s), (v) => v.len[s] === 4 && between(v.hcp, 5, 9) && shortest(v) === 1,
      `Ten trumps between you and a singleton. Jump to game: it might make, and if it doesn\u2019t, they have probably missed something.`));
  }
  return {
    id: `answer-${level}${s}`, auction: [{ seat: 'N', call: bid(level, s) }, { seat: 'E', call: PASSED }], kinds,
    shows: (c) => {
      if (c.type === 'pass') return 'Pass says you have nothing to add.';
      if (!isBid(c)) return null;
      if (c.strain === s) return c.level === 3 ? `3${S} raises the barrier. Partner is expected to pass.` : c.level === 4 ? `4${S} is to play.` : null;
      if (c.strain === 'N') return c.level === 2 ? '2NT is a strong question about partner\u2019s hand.' : c.level === 3 ? '3NT is to play. It needs a strong hand.' : null;
      return `${callText(c)} shows your own long suit and a good hand.`;
    },
  };
}

export const preempts: Topic = {
  id: 'preempts', name: 'Preemptive Bids', gist: 'Open high with a long suit and a weak hand, to take away their room',
  lesson: {
    lead: 'With a long suit and few points, open high. The opponents probably have the better cards, and now they have to find their contract starting at the three or four level. If you are doubled and go down, the long suit keeps the damage small.',
    blocks: [
      { head: 'How high to open', calls: [
        ['2♦, 2♥ or 2♠', 'A good six-card suit, about 5\u201310 points'],
        ['Three of a suit', 'A good seven-card suit, fewer than 10 points'],
        ['4♥ or 4♠', 'An eight-card suit, fewer than 10 points'],
        ['2♣', 'Not a preempt. It is the strong opening']],
      note: 'A good suit has most of your points in it: two of the ace, king and queen, or something close.' },
      { head: 'When partner preempts', points: [
        'With three trumps and a weak hand, raise a weak two to three. It isn\u2019t an invitation.',
        'With a strong hand and a fit, bid game. You need about 16 or more points opposite a weak two.',
        'With no fit and an average hand, pass. Partner\u2019s hand is only useful with its own suit as trumps.'] },
      { head: 'Easy to get wrong', points: [
        'Think twice before you preempt with four cards in a major on the side. You may miss your best suit.',
        'Bid once. After opening 3♥ you have told your story, and the rest is up to partner.',
        'Be stricter when you are vulnerable and bolder when you aren\u2019t.',
        'With 12 or more points, open one of the suit.'] },
    ],
    example: { cards: 'S:KQJ974 H:83 D:1052 C:64', auction: 'You are the dealer', call: '2♠', why: 'Six strong spades and 6 points, all in the suit. You expect to take five tricks with spades as trumps, and very few without.' },
    version: 'The quiz uses the first seat with neither side vulnerable. In third seat, after two passes, many players preempt with less. The robots open the same way.',
    more: { text: 'Larry Cohen on weak two-bids', href: 'https://www.larryco.com/bridge-articles/weak-2-bids' },
  },
  spots: [openPreempt, answerPreempt(2, 'H'), answerPreempt(2, 'S'), answerPreempt(3, 'H'), answerPreempt(3, 'S')],
};

/* ========================================================= support doubles */

type Over = Call & { type: 'bid' };
const over = (level: number, s: Suit): Over => bid(level, s) as Over;

/** A hand that opens one of this minor. */
const opensMinor = (v: Hand, m: Suit): boolean => {
  const o: Suit = m === 'C' ? 'D' : 'C';
  return v.len.S <= 4 && v.len.H <= 4 && between(v.len[m], 4, 6) && v.len[o] < v.len[m] && !(v.balanced && between(v.hcp, 15, 17));
};

function supportDouble(m: Suit, M: Suit, o: Over): Spot {
  const t = o.strain as Suit;
  const two = bid(2, M);
  const other: Suit = M === 'H' ? 'S' : 'H';
  const canRebid = o.level === 1 || order(m) > order(t);
  const kinds: Kind[] = [
    kind('three', 3, DOUBLED, (v) => opensMinor(v, m) && v.len[M] === 3 && between(v.hcp, 12, 14),
      `Exactly three ${NAME[M]}. Double shows them, and promises no extra strength.`),
    kind('strong', 1, DOUBLED, (v) => opensMinor(v, m) && v.len[M] === 3 && between(v.hcp, 16, 18) && !v.balanced,
      `Exactly three ${NAME[M]}, so double first, whatever your strength. You can show the extra points on the next round.`),
    kind('four', 2.5, two, (v) => opensMinor(v, m) && v.len[M] === 4 && between(v.hcp, 12, 14) && flat(v),
      `Four ${NAME[M]} and a minimum opening. A raise now promises four, because with three you would double.`),
    kind('none', 1.5, PASSED, (v) => opensMinor(v, m) && v.len[M] === 2 && v.balanced && between(v.hcp, 12, 14) && !v.stop(t) && v.len[other] <= 3,
      `Only two ${NAME[M]}, a minimum, and nothing in their suit. Pass is fine here. It also tells partner you don\u2019t have three ${NAME[M]}.`),
  ];
  if (canRebid) {
    kinds.push(kind('long', 1.2, bid(2, m), (v) => opensMinor(v, m) && v.len[m] === 6 && v.len[M] <= 2 && between(v.hcp, 12, 14) && good(v, m) && v.len[other] <= 3,
      `Six good ${NAME[m]} and no fit for ${NAME[M]}. Rebid your suit. Partner knows you don\u2019t have three ${NAME[M]}.`));
  }
  if (o.level === 1) {
    kinds.push(kind('notrump', 1, bid(1, 'N'), (v) => opensMinor(v, m) && v.len[M] === 2 && v.balanced && between(v.hcp, 12, 14) && v.top(t, 3) >= 1 && v.stop(t) && v.len[t] >= 3,
      `A balanced minimum with their suit stopped, and only two ${NAME[M]}. 1NT describes it well.`));
  }
  return {
    id: `support-1${m}-1${M}-${o.level}${t}`,
    auction: [{ seat: 'S', call: bid(1, m) }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(1, M) }, { seat: 'E', call: o }],
    kinds,
    shows: (c) => {
      if (c.type === 'pass') return `Pass says you have fewer than three ${NAME[M]} and nothing special to add.`;
      if (c.type === 'double') return `Double shows exactly three ${NAME[M]}. It isn\u2019t for penalties.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 2 ? `${callText(c)} promises four ${NAME[M]}.` : `${callText(c)} promises four ${NAME[M]} and a strong hand.`;
      if (c.strain === m) return `${callText(c)} shows long ${NAME[m]} and denies three ${NAME[M]}.`;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows a balanced minimum with ${NAME[t]} stopped, and denies three ${NAME[M]}.` : c.level === 2 ? `2NT shows a balanced 18\u201319 points.` : null;
      if (c.strain === t) return `A bid of their suit shows a very strong hand.`;
      return `${callText(c)} shows a second suit, and denies three ${NAME[M]}.`;
    },
  };
}

function afterSupport(m: Suit, M: Suit, o: Over): Spot {
  return {
    id: `after-support-1${m}-1${M}`,
    auction: [{ seat: 'N', call: bid(1, m) }, { seat: 'E', call: PASSED }, { seat: 'S', call: bid(1, M) }, { seat: 'W', call: o },
      { seat: 'N', call: DOUBLED, alert: `Support double: exactly three ${NAME[M]}` }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('part', 1.5, bid(2, M), (v) => v.len[M] === 5 && between(v.hcp, 6, 9) && others(M).every((s) => v.len[s] <= 4),
        `Partner has three ${NAME[M]} and you have five: an eight-card fit. With a minimum, two is high enough.`),
      kind('invite', 0.8, bid(3, M), (v) => v.len[M] === 5 && between(v.hcp, 11, 12) && flat(v) && others(M).every((s) => v.len[s] <= 4),
        `An eight-card fit and 11\u201312 points. Jump to three to invite game.`),
      kind('game', 1, bid(4, M), (v) => v.len[M] === 5 && between(v.hcp, 14, 16) && others(M).every((s) => v.len[s] <= 4),
        `An eight-card fit and an opening hand opposite an opening hand. Bid the game.`),
      kind('minor', 1, bid(2, m), (v) => v.len[M] === 4 && v.len[m] === 5 && between(v.hcp, 6, 8) && v.len[o.strain as Suit] <= 3,
        `You have only four ${NAME[M]}, so that fit is just seven cards. Five ${NAME[m]} opposite partner\u2019s opening suit is the better place.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return `Partner\u2019s double isn\u2019t for penalties. Pass would leave them playing in ${callText(o)} doubled.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 2 ? `${callText(c)} shows a minimum, happy to play there.` : c.level === 3 ? `${callText(c)} invites game.` : c.level === 4 ? `${callText(c)} is to play.` : null;
      if (c.strain === m) return c.level === 2 ? `${callText(c)} shows a minimum and says ${NAME[m]} is the better fit.` : `${callText(c)} shows support for ${NAME[m]} and more strength.`;
      if (c.strain === 'N') return `${callText(c)} is natural, and suggests you have only four ${NAME[M]}.`;
      if (c.strain === o.strain) return 'A bid of their suit is forcing to game.';
      return null;
    },
  };
}

export const supportDoubles: Topic = {
  id: 'support', name: 'Support Doubles', gist: 'Opener doubles to show exactly three cards in partner\u2019s major',
  lesson: {
    lead: 'You open, partner bids 1♥ or 1♠, and the next player overcalls. How many cards do you have in partner\u2019s major? Double means exactly three. A raise means four. Anything else means fewer than three. Partner knows at once whether you have an eight-card fit.',
    blocks: [
      { head: 'After 1♣ (Pass) 1♥ (1♠)', calls: [
        ['Double', 'Exactly three hearts, any strength'],
        ['2♥', 'Four hearts, a minimum'],
        ['Pass', 'Fewer than three hearts, nothing special to say'],
        ['1NT or 2♣', 'Natural, and fewer than three hearts']],
      note: 'It applies when their overcall is below two of partner\u2019s major. If they double instead of bidding, a redouble shows the three cards.' },
      { head: 'Partner\u2019s next bid', points: [
        'With five or more in the major, there is a fit. Bid two, three or four according to strength.',
        'With only four, partner looks for a better place: your first suit, notrump, or sometimes the seven-card fit.'] },
      { head: 'Easy to get wrong', points: [
        'It isn\u2019t for penalties. If you want to punish them, pass and hope partner doubles.',
        'It shows no extra strength. Double with 12 points and three-card support.',
        'If you forget to double and pass, partner will believe you have at most two.'] },
    ],
    example: { cards: 'S:84 H:KJ5 D:A72 C:AQ1063', auction: 'You open 1♣, partner bids 1♥, and the next player bids 1♠', call: 'Double', why: 'Exactly three hearts. The 14 points don\u2019t matter: with 12 or 18 it would be the same call.' },
    version: 'Some pairs also use the double when the overcall is higher than two of partner\u2019s major, or after partner responds 1♦. Here it is only for a major, up to the two level. The robots don\u2019t play support doubles: a robot partner will take the double another way.',
    more: { text: 'Larry Cohen on support doubles', href: 'https://www.larryco.com/bridge-articles/support-doubles' },
  },
  spots: [supportDouble('C', 'H', over(1, 'S')), supportDouble('D', 'H', over(1, 'S')), supportDouble('C', 'H', over(2, 'D')), supportDouble('D', 'S', over(2, 'C')), supportDouble('C', 'S', over(2, 'D')),
    afterSupport('C', 'H', over(1, 'S')), afterSupport('D', 'S', over(2, 'C'))],
};

/* ============================================================== over their 1NT */

const oneNT = { seat: 'E' as const, call: bid(1, 'N') };
/** One six-card suit and nothing beside it. */
const single = (v: Hand, s: Suit): boolean => v.len[s] === 6 && v.top(s, 5) >= 3 && v.top(s, 3) >= 1 && others(s).every((x) => v.len[x] <= 3);
/** Two suits, five-four or better, and most of the points in them. */
const pair = (v: Hand, a: Suit, b: Suit): boolean => between(v.len[a], 4, 5) && between(v.len[b], 4, 5) && v.len[a] + v.len[b] >= 9 && others(a, b).every((x) => v.len[x] <= 3) && working(v, a, b);
const quiet = (v: Hand): boolean => v.balanced && longest(v) === 4 && between(v.hcp, 8, 12);
const answering = (call: Call, alert: string): Spot['auction'] => [{ seat: 'W', call: bid(1, 'N') }, { seat: 'N', call, alert }, { seat: 'E', call: PASSED }];

const DONT_SAYS: Record<string, string> = {
  C: 'Clubs and a higher suit', D: 'Diamonds and a major', H: 'Hearts and spades',
};
const dontShows = (c: Call): string | null => {
  if (c.type === 'pass') return 'Pass says you would rather defend.';
  if (c.type === 'double') return 'Double shows one long suit, and asks partner to bid 2♣ so that you can name it.';
  if (!isBid(c)) return null;
  if (c.level === 2 && c.strain === 'S') return '2♠ shows long spades and a weak hand.';
  if (c.level === 2 && c.strain !== 'N') return `${callText(c)} shows ${DONT_SAYS[c.strain]!.toLowerCase()}.`;
  return null;
};

const dontOver: Spot = {
  id: 'over-1N', auction: [oneNT],
  kinds: [
    ...(['C', 'D', 'H'] as Suit[]).map((s) => kind(`single-${s}`, 1.7, DOUBLED, (v) => single(v, s) && between(v.hcp, 8, 13),
      `One long suit. Double says so, and partner bids 2♣ to let you name it. ${callText(bid(2, s))} would promise ${DONT_SAYS[s]!.toLowerCase()}.`)),
    kind('spades', 2, bid(2, 'S'), (v) => single(v, 'S') && between(v.hcp, 7, 10),
      `Long spades and a weak hand. Spades can be bid directly, because there is no higher suit to go with them.`),
    kind('good-spades', 1, DOUBLED, (v) => single(v, 'S') && between(v.hcp, 13, 14),
      `Long spades and a good hand. Double first and bid 2♠ next: that shows more than bidding 2♠ at once.`),
    ...(['D', 'H', 'S'] as Suit[]).map((s) => kind(`clubs-${s}`, 1.2, bid(2, 'C'), (v) => pair(v, 'C', s) && between(v.hcp, 8, 13),
      `Clubs and ${NAME[s]}. Bid the lower of your two suits: 2♣ shows clubs and a higher one.`)),
    ...(['H', 'S'] as Suit[]).map((s) => kind(`diamonds-${s}`, 1.4, bid(2, 'D'), (v) => pair(v, 'D', s) && between(v.hcp, 8, 13),
      `Diamonds and ${NAME[s]}. Bid the lower of your two suits: 2♦ shows diamonds and a major.`)),
    kind('majors', 2, bid(2, 'H'), (v) => pair(v, 'H', 'S') && between(v.hcp, 8, 13), `Both majors. 2♥ shows hearts and the only higher suit, spades.`),
    kind('quiet', 1.2, PASSED, quiet, `No long suit. DONT is for shapely hands, so pass and defend.`),
    kind('strong', 1.2, PASSED, (v) => v.balanced && longest(v) === 4 && between(v.hcp, 16, 17),
      `A strong balanced hand, but in DONT a double shows a long suit, not strength. Pass and take your tricks on defense.`),
  ],
  shows: dontShows,
};

const dontAnswers: Spot[] = [
  {
    id: 'answer-X', auction: answering(DOUBLED, 'DONT: one long suit'),
    kinds: [kind('relay', 2.5, bid(2, 'C'), (v) => longest(v) <= 5 && between(v.hcp, 2, 9) && others('C').every((s) => v.len[s] <= 4),
      `Partner has one long suit and needs a chance to name it. 2♣ says nothing about clubs. If partner has clubs, partner will pass.`)],
    shows: (c) => c.type === 'pass' ? 'Pass would leave them in 1NT doubled, and partner has a long suit, not a strong hand.'
      : isBid(c) && c.level === 2 && c.strain !== 'N' && c.strain !== 'C' ? `${callText(c)} shows a long suit of your own.` : isBid(c) && c.level === 2 && c.strain === 'C' ? '2♣ asks partner to name the suit.' : null,
  },
  {
    id: 'name-it', auction: [oneNT, { seat: 'S', call: DOUBLED, alert: 'DONT: one long suit' }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(2, 'C'), alert: 'Asks you to name your suit' }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('clubs', 1.2, PASSED, (v) => single(v, 'C') && between(v.hcp, 8, 13), `Your suit is clubs, so you are already there. Pass.`),
      ...(['D', 'H'] as Suit[]).map((s) => kind(`suit-${s}`, 0.8, bid(2, s), (v) => single(v, s) && between(v.hcp, 8, 13), `Name your suit. Partner will usually pass.`)),
    ],
    shows: (c) => c.type === 'pass' ? 'Pass says your suit is clubs.' : isBid(c) && c.level === 2 && c.strain !== 'N' ? `${callText(c)} says your long suit is ${NAME[c.strain]}${c.strain === 'S' ? ', with a good hand' : ''}.` : null,
  },
  ...(['C', 'D', 'H'] as Suit[]).map((s): Spot => {
    const up = s === 'C' ? 'D' : s === 'D' ? 'H' : 'S';
    const higher = ALL.filter((x) => order(x) > order(s));
    return {
      id: `answer-2${s}`, auction: answering(bid(2, s), `DONT: ${DONT_SAYS[s]!.toLowerCase()}`),
      kinds: [
        kind('stay', 1.3, PASSED, (v) => between(v.len[s], 3, 4) && between(v.hcp, 2, 9) && longest(v) <= 5 && (s !== 'H' || v.len.S < v.len.H),
          `You have a fit for ${NAME[s]}, so pass. There is no need to look for something better.`),
        s === 'H'
          ? kind('other', 1.3, bid(2, 'S'), (v) => between(v.len.S, 3, 4) && v.len.H <= 2 && between(v.hcp, 2, 9) && longest(v) <= 5, `Partner has both majors, and you have more spades than hearts.`)
          : kind('other', 1.3, bid(2, up), (v) => v.len[s] <= 1 && higher.every((x) => v.len[x] >= 3) && between(v.hcp, 2, 9) && longest(v) <= 5,
            `You are short in ${NAME[s]}. Bidding the next suit up asks for partner\u2019s other suit. Partner passes if that is the one.`),
      ],
      shows: (c) => c.type === 'pass' ? `Pass says you are happy to play in ${NAME[s]}.`
        : isBid(c) && sameCall(c, bid(2, up)) ? (s === 'H' ? '2♠ says you prefer spades.' : `${callText(c)} asks for partner\u2019s other suit.`) : isBid(c) && c.strain === s ? `${callText(c)} raises ${NAME[s]}.` : null,
    };
  }),
];

export const dont: Topic = {
  id: 'dont', name: 'DONT', gist: 'Compete over their 1NT with any long suit or two suits',
  lesson: {
    lead: 'When they open 1NT they are usually comfortable. DONT stands for Disturb Opponents\u2019 Notrump. It lets you come in at the two level with almost any shapely hand, and find your best suit cheaply. The price is that you can no longer double for penalties.',
    blocks: [
      { head: 'When they open 1NT', calls: [
        ['Double', 'One long suit, not yet named'],
        ['2♣', 'Clubs and a higher suit'],
        ['2♦', 'Diamonds and a major'],
        ['2♥', 'Hearts and spades'],
        ['2♠', 'Long spades, a weak hand']],
      note: 'Two suits means at least five cards in one and four in the other. One long suit means six or more. Always bid the lower of two suits.' },
      { head: 'Partner\u2019s replies', calls: [
        ['2♣ after a double', 'Name your suit. Pass if it is clubs'],
        ['Pass after 2♣, 2♦ or 2♥', 'I like this suit'],
        ['The next suit up', 'I don\u2019t like this one. What is your other suit?']] },
      { head: 'Easy to get wrong', points: [
        'With 16 balanced points, pass. A double would show a long suit.',
        'After partner\u2019s 2♣ or 2♦, stop as soon as you have three cards in the suit. Looking further can land you somewhere worse.',
        'Double followed by 2♠ is stronger than 2♠ at once.'] },
    ],
    example: { cards: 'S:84 H:KJ104 D:63 C:AQ1052', auction: 'They open 1NT', call: '2♣', why: 'Clubs and hearts, with 10 points in the two suits. If partner is short in clubs, 2♦ will ask for the other suit, and you will bid 2♥.' },
    version: 'DONT works best against a strong 1NT of about 15\u201317. Against a weak 1NT most players want a double for penalties. The quiz assumes a strong 1NT. The robots don\u2019t play DONT: with a robot partner, suit bids over 1NT are natural.',
    more: { text: 'Karen Walker on DONT', href: 'https://kwbridge.com/dont.htm' },
  },
  spots: [dontOver, ...dontAnswers],
};

const CAPP: Record<string, string> = {
  C: 'one long suit, any suit', D: 'both majors', H: 'five hearts and a minor', S: 'five spades and a minor', N: 'both minors',
};
const cappOver: Spot = {
  id: 'over-1N', auction: [oneNT],
  kinds: [
    ...ALL.map((s) => kind(`single-${s}`, major(s) ? 1.6 : 1, bid(2, 'C'), (v) => single(v, s) && between(v.hcp, 9, 13),
      `One long suit. 2♣ shows a one-suited hand without saying which suit. Partner bids 2♦, and then you name it${s === 'C' ? ', here with 3♣' : ''}.`)),
    kind('majors', 2.2, bid(2, 'D'), (v) => pair(v, 'H', 'S') && between(v.hcp, 9, 13), `Both majors. 2♦ asks partner to choose between them.`),
    ...(['H', 'S'] as Suit[]).flatMap((M) => (['C', 'D'] as Suit[]).map((m) => kind(`${M}-${m}`, 1.2, bid(2, M), (v) => pair(v, M, m) && v.len[M] === 5 && between(v.hcp, 9, 13),
      `Five ${NAME[M]} and a second suit in a minor. ${callText(bid(2, M))} shows both.`))),
    kind('minors', 1.6, bid(2, 'N'), (v) => v.len.C === 5 && v.len.D === 5 && working(v, 'C', 'D') && between(v.hcp, 9, 13), `Both minors. 2NT asks partner to choose at the three level.`),
    kind('penalty', 1.8, DOUBLED, (v) => v.balanced && longest(v) <= 5 && between(v.hcp, 17, 19) && v.len.H <= 4 && v.len.S <= 4,
      `You are at least as strong as the opener. In Cappelletti, double is for penalties, and partner will usually pass.`),
    kind('quiet', 1.2, PASSED, quiet, `No long suit and no great strength. Pass and defend.`),
  ],
  shows: (c) => {
    if (c.type === 'pass') return 'Pass says you have nothing to show.';
    if (c.type === 'double') return 'Double is for penalties: a hand at least as strong as theirs.';
    if (isBid(c) && c.level === 2) return `${callText(c)} shows ${CAPP[c.strain]}.`;
    return null;
  },
};

const cappAnswers: Spot[] = [
  {
    id: 'answer-2C', auction: answering(bid(2, 'C'), 'Cappelletti: one long suit'),
    kinds: [kind('relay', 2, bid(2, 'D'), (v) => longest(v) <= 4 && between(v.hcp, 2, 9),
      `Partner has one long suit and needs a chance to name it. 2♦ says nothing about diamonds. If that is the suit, partner will pass.`)],
    shows: (c) => c.type === 'pass' ? 'Partner may not have clubs at all. Pass only with long clubs of your own.' : isBid(c) && sameCall(c, bid(2, 'D')) ? '2♦ asks partner to name the suit.'
      : isBid(c) && c.level === 2 && c.strain !== 'N' ? `${callText(c)} shows a good long suit of your own.` : null,
  },
  {
    id: 'name-it', auction: [oneNT, { seat: 'S', call: bid(2, 'C'), alert: 'Cappelletti: one long suit' }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(2, 'D'), alert: 'Asks you to name your suit' }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('diamonds', 0.9, PASSED, (v) => single(v, 'D') && between(v.hcp, 9, 13), `Your suit is diamonds, so you are already there. Pass.`),
      ...(['H', 'S'] as Suit[]).map((s) => kind(`suit-${s}`, 0.7, bid(2, s), (v) => single(v, s) && between(v.hcp, 9, 13), `Name your suit. Partner will usually pass.`)),
      kind('clubs', 0.9, bid(3, 'C'), (v) => single(v, 'C') && between(v.hcp, 9, 13), `Your suit really is clubs. Now that partner has bid 2♦, you have to say so at the three level.`),
    ],
    shows: (c) => c.type === 'pass' ? 'Pass says your suit is diamonds.' : isBid(c) && c.strain !== 'N' && c.level <= 3 ? `${callText(c)} says your long suit is ${NAME[c.strain]}.` : null,
  },
  {
    id: 'answer-2D', auction: answering(bid(2, 'D'), 'Cappelletti: both majors'),
    kinds: ([['H', 'S'], ['S', 'H']] as [Suit, Suit][]).map(([s, o]) => kind(`prefer-${s}`, 1.1, bid(2, s), (v) => between(v.len[s], 3, 4) && v.len[o] <= 2 && between(v.hcp, 2, 9) && longest(v) <= 5,
      `Partner has both majors, and you have more ${NAME[s]} than ${NAME[o]}. This shows no strength.`)),
    shows: (c) => c.type === 'pass' ? '2♦ said nothing about diamonds. Partner has both majors.' : isBid(c) && c.level === 2 && major(c.strain as Suit) ? `${callText(c)} says you prefer ${NAME[c.strain as Suit]}.` : isBid(c) && major(c.strain as Suit) ? `${callText(c)} shows a better hand with a fit.` : null,
  },
  ...(['H', 'S'] as Suit[]).map((M): Spot => ({
    id: `answer-2${M}`, auction: answering(bid(2, M), `Cappelletti: ${CAPP[M]}`),
    kinds: [
      kind('stay', 1, PASSED, (v) => v.len[M] === 3 && between(v.hcp, 2, 9) && longest(v) <= 5, `Partner has five ${NAME[M]} and you have three: an eight-card fit. Pass.`),
      kind('ask', 1.2, bid(2, 'N'), (v) => v.len[M] <= 1 && v.len.C >= 4 && v.len.D >= 4 && longest(v) <= 5 && between(v.hcp, 4, 10),
        `You are short in ${NAME[M]} but fit either minor. 2NT asks which one partner has.`),
    ],
    shows: (c) => c.type === 'pass' ? `Pass says you are happy to play in ${NAME[M]}.` : isBid(c) && c.level === 2 && c.strain === 'N' ? '2NT asks which minor partner has.'
      : isBid(c) && c.strain === M ? `${callText(c)} is a raise, inviting game.` : isBid(c) && (c.strain === 'C' || c.strain === 'D') ? 'You don\u2019t know which minor partner has. 2NT asks.' : null,
  })),
];

export const cappelletti: Topic = {
  id: 'cappelletti', name: 'Cappelletti', gist: 'Compete over their 1NT, and keep the double for penalties',
  lesson: {
    lead: 'Cappelletti, also called Hamilton, is another way to come in over their 1NT. It shows most one-suited and two-suited hands and keeps the double for penalties. One-suited hands start with 2♣, whichever suit it is.',
    blocks: [
      { head: 'When they open 1NT', calls: [
        ['Double', 'For penalties: as strong as the opener, or stronger'],
        ['2♣', 'One long suit, not yet named'],
        ['2♦', 'Hearts and spades'],
        ['2♥', 'Five hearts and a minor'],
        ['2♠', 'Five spades and a minor'],
        ['2NT', 'Clubs and diamonds']] },
      { head: 'Partner\u2019s replies', calls: [
        ['2♦ after 2♣', 'Name your suit. Pass if it is diamonds'],
        ['2♥ or 2♠ after 2♦', 'My better major'],
        ['Pass after 2♥ or 2♠', 'I have a fit'],
        ['2NT after 2♥ or 2♠', 'Which minor do you have?'],
        ['3♣ or 3♦ after 2NT', 'My better minor']] },
      { head: 'Easy to get wrong', points: [
        '2♣ says nothing about clubs, and 2♦ says nothing about diamonds.',
        'If your one long suit is clubs, bid 2♣ now and 3♣ after partner\u2019s 2♦.',
        'After partner\u2019s 2♥ or 2♠, pass with three-card support. You have eight trumps.'] },
      { head: 'Cappelletti or DONT?', points: [
        'Cappelletti keeps the penalty double, which matters most against a weak 1NT.',
        'DONT shows more kinds of two-suited hands, and often stops lower.',
        'Choose one with your partner. The same bid means different things: 2♣ is one long suit in Cappelletti, but two suits in DONT.'] },
    ],
    example: { cards: 'S:AQJ95 H:6 D:KJ1074 C:83', auction: 'They open 1NT', call: '2♠', why: 'Five spades and a minor, with 11 points in the long suits. If partner doesn\u2019t fit spades, 2NT will ask for the minor.' },
    version: 'Partnerships differ on whether the major after 2♥ or 2♠ can be four cards. Here it is always five. The robots don\u2019t play Cappelletti: with a robot partner, double is for penalties and suit bids are natural.',
    more: { text: 'Cappelletti on Wikipedia', href: 'https://en.wikipedia.org/wiki/Cappelletti_convention' },
  },
  spots: [cappOver, ...cappAnswers],
};
