/** The everyday bids, and the judgement behind them: see topics.ts for the rules the lessons keep to. */
import { SUIT_SYMBOLS, type Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import { ALL, NAME, between, flat, isBid, kind, longest, major, order, shortest, working, type Topic } from './hands';
import { DOUBLED, PASSED, bid, callText, type Hand, type Kind, type Spot } from './quiz';

const MAJORS: Suit[] = ['S', 'H'];
const others = (...s: Suit[]): Suit[] => ALL.filter((x) => !s.includes(x));
const other = (M: Suit): Suit => (M === 'S' ? 'H' : 'S');
const P = (seat: 'N' | 'E' | 'S' | 'W'): Spot['auction'][0] => ({ seat, call: PASSED });
const C = (seat: 'N' | 'E' | 'S' | 'W', call: Call, alert?: string): Spot['auction'][0] => ({ seat, call, ...(alert ? { alert } : {}) });
const opensNT = (v: Hand): boolean => v.balanced && between(v.hcp, 15, 17);

/* ================================================================= Stayman */

const overNT = (c: Call): string | null => {
  if (c.type === 'pass') return 'Pass says there is no game, and that 1NT is good enough.';
  if (!isBid(c)) return null;
  if (c.level === 2) {
    return c.strain === 'C' ? '2♣ is Stayman. It asks for a four-card major, and promises about 8 or more points.'
      : c.strain === 'D' ? '2♦ is a transfer: five or more hearts.' : c.strain === 'H' ? '2♥ is a transfer: five or more spades.'
      : c.strain === 'N' ? '2NT invites game with 8\u20139 points, and usually denies a four-card major.' : null;
  }
  if (c.level === 3 && c.strain === 'N') return '3NT is to play, and gives up on finding a major-suit fit.';
  if (c.level === 4 && c.strain === 'N') return '4NT invites a slam.';
  return null;
};

const askStayman: Spot = {
  id: 'ask', auction: [C('N', bid(1, 'N')), P('E')],
  kinds: [
    ...MAJORS.map((M) => kind(`ask-${M}`, 1.8, bid(2, 'C'), (v) => v.len[M] === 4 && v.len[other(M)] <= 3 && shortest(v) <= 2 && between(v.hcp, 9, 14) && longest(v) <= 5,
      `Four ${NAME[M]} and enough points to go on. If partner has four too, ${NAME[M]} will usually play better than notrump. Ask first.`)),
    kind('weak', 1.6, PASSED, (v) => MAJORS.some((M) => v.len[M] === 4) && MAJORS.every((M) => v.len[M] <= 4) && between(v.hcp, 2, 6) && v.balanced && longest(v) === 4 && v.len.C >= 2,
      'You have a four-card major, but too few points. If partner answers 2♦ you have nowhere to go. Pass.'),
    ...MAJORS.map((M) => kind(`five-${M}`, 1, bid(2, M === 'S' ? 'H' : 'D'), (v) => v.len[M] === 5 && v.len[other(M)] <= 3 && between(v.hcp, 8, 13),
      `Five ${NAME[M]}, so use a transfer and not Stayman. Partner needs only three for a fit, and Stayman asks about four.`)),
    kind('none', 1.6, bid(3, 'N'), (v) => v.balanced && MAJORS.every((M) => v.len[M] <= 3) && between(v.hcp, 11, 14),
      'Enough for game, and no four-card major. There is nothing to ask, and asking would only help the defenders. Bid 3NT.'),
  ],
  shows: overNT,
};

const answerStayman: Spot = {
  id: 'answer', auction: [C('S', bid(1, 'N')), P('W'), C('N', bid(2, 'C'), 'Stayman: asks for a four-card major'), P('E')],
  kinds: [
    kind('hearts', 1.2, bid(2, 'H'), (v) => opensNT(v) && v.len.H === 4 && v.len.S <= 3, 'Partner asked for a four-card major, and you have four hearts.'),
    kind('spades', 1.2, bid(2, 'S'), (v) => opensNT(v) && v.len.S === 4 && v.len.H <= 3, 'Partner asked for a four-card major. You have four spades. Bidding them also says you don\u2019t have four hearts.'),
    kind('both', 1.3, bid(2, 'H'), (v) => opensNT(v) && v.len.S === 4 && v.len.H === 4, 'You have both majors, so bid hearts first. If partner was looking for spades, you will hear 2NT or 3NT next, and you can then go back to spades.'),
    kind('neither', 1.2, bid(2, 'D'), (v) => opensNT(v) && v.len.S <= 3 && v.len.H <= 3, 'No four-card major. 2♦ says just that. It says nothing about diamonds.'),
  ],
  shows: (c) => c.type === 'pass' ? '2♣ is a question, and you must answer it.' : !isBid(c) ? null
    : c.level === 2 && c.strain === 'D' ? '2♦ says you have no four-card major.' : c.level === 2 && c.strain === 'H' ? '2♥ shows four hearts, and may have four spades too.'
    : c.level === 2 && c.strain === 'S' ? '2♠ shows four spades and denies four hearts.' : 'Stayman asks only about four-card majors. Strength doesn\u2019t come into the answer.',
};

function afterStayman(reply: Suit): Spot {
  const heard = major(reply);
  const has = (v: Hand, M: Suit): boolean => v.len[M] === 4 && v.len[other(M)] <= 3 && longest(v) === 4 && flat(v);
  const nofit = (v: Hand): boolean => (heard ? has(v, other(reply)) : MAJORS.some((M) => has(v, M)));
  const told = heard ? `Partner has four ${NAME[reply]}, and you have four ${NAME[other(reply)]}` : 'Partner has no four-card major';
  const kinds: Kind[] = [
    kind('nofit-game', 1, bid(3, 'N'), (v) => nofit(v) && between(v.hcp, 11, 14), `${told}, so there is no fit. You have enough for game: bid 3NT.`),
    kind('nofit-invite', 1, bid(2, 'N'), (v) => nofit(v) && v.hcp === 8, `${told}, so there is no fit. With 8 points, invite game with 2NT.`),
  ];
  if (heard) {
    kinds.push(kind('fit-game', 1.1, bid(4, reply), (v) => has(v, reply) && between(v.hcp, 11, 14), `You have found an eight-card fit in ${NAME[reply]}, and you have enough for game.`),
      kind('fit-invite', 1, bid(3, reply), (v) => has(v, reply) && v.hcp === 8, `You have found the fit. With 8 points you want to be in game only if partner has a maximum, so raise to three as an invitation.`));
  }
  return {
    id: `after-${reply}`, auction: [C('N', bid(1, 'N')), P('E'), C('S', bid(2, 'C'), 'Stayman: asks for a four-card major'), P('W'), C('N', bid(2, reply), heard ? `Four ${NAME[reply]}` : 'No four-card major'), P('E')],
    kinds,
    shows: (c) => {
      if (c.type === 'pass') return heard ? 'Pass gives up on game.' : 'Pass would leave you in 2♦, and partner may have only two.';
      if (!isBid(c)) return null;
      if (c.strain === 'N') return c.level === 2 ? '2NT invites game and says you have no fit.' : c.level === 3 ? '3NT is to play, and says you have no fit.' : null;
      if (heard && c.strain === reply) return c.level === 3 ? `${callText(c)} shows a fit and invites game.` : c.level === 4 ? `${callText(c)} is to play: a fit and enough for game.` : null;
      return `${callText(c)} would describe a different kind of hand, with five or more ${NAME[c.strain as Suit]}.`;
    },
  };
}

const stayman: Topic = {
  id: 'stayman', name: 'Stayman', gist: 'Bid 2♣ over partner\u2019s 1NT to look for a four-card major fit',
  lesson: {
    lead: 'Partner opens 1NT and you have a four-card major. If partner has four as well, an eight-card fit will usually take a trick more than notrump. Stayman is the way to find out: 2♣ asks partner for a four-card major.',
    blocks: [
      { head: 'When to use it', points: ['You have at least one four-card major.', 'You have about 8 or more points, enough to invite game.', 'You don\u2019t have a five-card major. With one, use a transfer.'] },
      { head: 'Opener\u2019s answers', calls: [['2♦', 'No four-card major'], ['2♥', 'Four hearts, perhaps four spades too'], ['2♠', 'Four spades, not four hearts']] },
      { head: 'What you do next', calls: [['Three of partner\u2019s major', 'A fit, 8\u20139 points: inviting'], ['Four of partner\u2019s major', 'A fit, enough for game'], ['2NT', 'No fit, 8\u20139 points: inviting'], ['3NT', 'No fit, enough for game']] },
      { head: 'Easy to get wrong', points: [
        'Asking with a weak hand. After 2♦ you would be too high with nowhere to go.',
        'Showing strength in the answer. Opener only says which major, never how many points.',
        'With both majors, opener starts with 2♥.',
        'With 4-3-3-3 shape and enough for game, many players skip Stayman and just bid 3NT.'] }],
    example: { cards: 'S:KJ74 H:83 D:AQ62 C:1095', auction: 'Partner opens 1NT', call: '2♣', why: 'Four spades and 10 points. If partner bids 2♠, raise to 4♠. If partner bids 2♦ or 2♥, bid 3NT.' },
    version: 'This is standard over a strong 1NT, and the robots play it. The same idea works over 2NT, where Stayman is 3♣.',
    more: { text: 'Larry Cohen on responding to 1NT', href: 'https://www.larryco.com/bridge-articles/jacoby-transfer' },
  },
  spots: [askStayman, answerStayman, afterStayman('H'), afterStayman('S'), afterStayman('D')],
};

/* =============================================================== transfers */

const into = (M: Suit): Call => bid(2, M === 'S' ? 'H' : 'D');

const startTransfer: Spot = {
  id: 'start', auction: [C('N', bid(1, 'N')), P('E')],
  kinds: [
    ...MAJORS.flatMap((M) => [
      kind(`weak-${M}`, 1.4, into(M), (v) => between(v.len[M], 5, 6) && v.len[other(M)] <= 3 && between(v.hcp, 1, 6),
        `Five or more ${NAME[M]} and a weak hand. Your hand is worth little in notrump, but it will take tricks with ${NAME[M]} as trumps. Transfer, then pass.`),
      kind(`strong-${M}`, 1.4, into(M), (v) => between(v.len[M], 5, 6) && v.len[other(M)] <= 3 && between(v.hcp, 9, 14),
        `Five or more ${NAME[M]}. A transfer shows them whatever your strength. You will show the points on your next turn.`)]),
    kind('four', 1.6, bid(2, 'C'), (v) => MAJORS.filter((M) => v.len[M] === 4).length === 1 && MAJORS.every((M) => v.len[M] <= 4) && between(v.hcp, 9, 14) && shortest(v) <= 2,
      'Only four cards in your major. A transfer promises five. Use Stayman.'),
    kind('none', 1, bid(3, 'N'), (v) => v.balanced && MAJORS.every((M) => v.len[M] <= 3) && between(v.hcp, 11, 14), 'No major to show, and enough for game. Bid it.'),
  ],
  shows: overNT,
};

function complete(M: Suit): Spot {
  return {
    id: `complete-${M}`, auction: [C('S', bid(1, 'N')), P('W'), C('N', into(M), `Transfer: five or more ${NAME[M]}`), P('E')],
    kinds: [
      kind('short', 0.8, bid(2, M), (v) => opensNT(v) && v.len[M] === 2, `Partner has told you to bid ${NAME[M]}, so bid them, even with only two. Partner may be very weak and is in charge.`),
      kind('three', 0.7, bid(2, M), (v) => opensNT(v) && v.len[M] === 3, `Complete the transfer. You have a fit, but partner may have no points at all. Partner will bid again with a good hand.`)],
    shows: (c) => c.type === 'pass' ? `Partner has ${NAME[M]}, not ${NAME[M === 'S' ? 'H' : 'D']}. You may not pass a transfer.`
      : isBid(c) && c.strain === M && c.level === 3 ? `A jump to ${callText(c)} shows four trumps and a maximum.` : isBid(c) && c.strain === M && c.level === 2 ? `${callText(c)} completes the transfer. It says nothing extra about your hand.` : `Partner asked you to bid ${NAME[M]}.`,
  };
}

function afterTransfer(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  const five = (v: Hand): boolean => v.len[M] === 5 && v.balanced;
  return {
    id: `after-${M}`, auction: [C('N', bid(1, 'N')), P('E'), C('S', into(M), `Transfer: five or more ${NAME[M]}`), P('W'), C('N', bid(2, M), 'Completes the transfer'), P('E')],
    kinds: [
      kind('pass', 1, PASSED, (v) => between(v.len[M], 5, 6) && v.len[other(M)] <= 3 && between(v.hcp, 1, 6), `You are where you wanted to be, in ${NAME[M]} at the two level. Pass.`),
      kind('invite-five', 1, bid(2, 'N'), (v) => five(v) && v.hcp === 8, `Five ${NAME[M]} and 8 points. 2NT shows both. Partner can choose the suit and the level.`),
      kind('game-five', 1.1, bid(3, 'N'), (v) => five(v) && between(v.hcp, 11, 14), `Exactly five ${NAME[M]} and enough for game. 3NT offers a choice: partner will go back to 4${S} with three trumps.`),
      kind('game-six', 1.1, bid(4, M), (v) => v.len[M] === 6 && v.len[other(M)] <= 3 && between(v.hcp, 10, 13), `Six ${NAME[M]} opposite at least two is a fit, so there is nothing to ask. Bid the game.`),
      kind('invite-six', 0.8, bid(3, M), (v) => v.len[M] === 6 && v.len[other(M)] <= 3 && v.hcp === 7, `Six ${NAME[M]}, and just short of game. Raise to three to invite.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows a weak hand.';
      if (!isBid(c)) return null;
      if (c.strain === 'N') return c.level === 2 ? `2NT shows exactly five ${NAME[M]} and 8\u20139 points.` : c.level === 3 ? `3NT shows exactly five ${NAME[M]} and enough for game.` : null;
      if (c.strain === M) return c.level === 3 ? `3${S} shows six ${NAME[M]} and invites game.` : c.level === 4 ? `4${S} shows six or more ${NAME[M]} and enough for game.` : null;
      return `${callText(c)} shows a second suit, and is forcing to game.`;
    },
  };
}

const transfers: Topic = {
  id: 'transfers', name: 'Transfers', gist: 'Show five or more of a major over partner\u2019s 1NT, with any strength',
  lesson: {
    lead: 'When partner opens 1NT and you have a five-card major, bid the suit just below it. Partner then bids your suit. The strong hand becomes declarer and stays hidden, the lead comes up to it, and you get another turn to show how good your hand is.',
    blocks: [
      { head: 'The transfers', calls: [['2♦', 'Five or more hearts. Partner bids 2♥'], ['2♥', 'Five or more spades. Partner bids 2♠']], note: 'They work with any strength, from no points at all upwards.' },
      { head: 'Your next bid, after 1NT 2♥ 2♠', calls: [['Pass', 'A weak hand'], ['2NT', 'Exactly five spades, 8\u20139 points'], ['3♠', 'Six spades, inviting game'], ['3NT', 'Exactly five spades, enough for game. Partner chooses'], ['4♠', 'Six or more spades, enough for game']] },
      { head: 'Easy to get wrong', points: [
        'Passing 1NT with a weak hand and five spades. Transfer: you will usually do better.',
        'Forgetting that 2♦ and 2♥ don\u2019t show those suits.',
        'Raising to four with only five trumps. Bid 3NT and let partner choose.',
        'Opener always completes the transfer, even with a doubleton.'] }],
    example: { cards: 'S:QJ962 H:84 D:1073 C:J65', auction: 'Partner opens 1NT', call: '2♥', why: 'Five spades and only 4 points. Partner will bid 2♠ and you will pass. That is far safer than 1NT, where your hand may not take a trick.' },
    version: 'Many pairs let opener jump to three with four trumps and a maximum. The robots always make the simple bid. If the next player doubles or overcalls, agree with your partner whether transfers still apply.',
    more: { text: 'Larry Cohen on Jacoby transfers', href: 'https://www.larryco.com/bridge-articles/jacoby-transfer' },
  },
  spots: [startTransfer, complete('H'), complete('S'), afterTransfer('H'), afterTransfer('S')],
};

/* ======================================================== negative doubles */

const opensMinor = (v: Hand, m: Suit): boolean => {
  const o: Suit = m === 'C' ? 'D' : 'C';
  return v.len.S <= 4 && v.len.H <= 4 && between(v.len[m], 4, 6) && v.len[o] < v.len[m] && !(v.balanced && between(v.hcp, 15, 17));
};

function negative(x: Suit, level: number, y: Suit): Spot {
  const M: Suit = major(y) ? other(y) : 'H';       // the unbid major
  const at = order(M) > order(y) ? level : level + 1;
  const Y = `${level}${SUIT_SYMBOLS[y]}`;
  const short = (v: Hand): boolean => (major(x) ? v.len[x] <= 2 : v.len[x] <= (x === 'C' ? 4 : 3));
  const kinds: Kind[] = [
    kind('double', 3, DOUBLED, (v) => v.len[M] === 4 && short(v) && between(v.hcp, level === 1 ? 7 : 9, 12) && longest(v) <= 5 && !(v.len[y] >= 4),
      `Exactly four ${NAME[M]}${at > 1 ? `, and you can\u2019t bid them: ${callText(bid(at, M))} would promise five` : ''}. Double shows them. It isn\u2019t for penalties.`),
    kind('five', 2, bid(at, M), (v) => v.len[M] === 5 && short(v) && between(v.hcp, at === 1 ? 7 : 11, at === 1 ? 14 : 12) && longest(v) === 5 && others(M).every((s) => v.len[s] <= 4),
      `Five ${NAME[M]}${at > 1 ? ' and enough points for the two level' : ''}. Bid the suit. A double would show only four.`),
    kind('bust', 1, PASSED, (v) => v.hcp <= 4 && longest(v) <= 5 && (major(x) ? v.len[x] <= 2 : true) && v.len[x] <= 3, 'Too weak to act. Pass, even with four cards in the right suit.'),
  ];
  if (at > 1) {
    kinds.push(kind('light-five', 1.3, DOUBLED, (v) => v.len[M] === 5 && short(v) && between(v.hcp, level === 1 ? 6 : 8, 8) && others(M).every((s) => v.len[s] <= 4),
      `Five ${NAME[M]}, but not enough for ${callText(bid(at, M))}, which shows about 10 points. Double now, and bid ${NAME[M]} next if you can.`));
  }
  if (level === 1) {
    kinds.push(kind('notrump', 1.3, bid(1, 'N'), (v) => v.balanced && v.len[M] <= 3 && v.len[x] <= 3 && v.stop(y) && v.top(y, 3) >= 1 && between(v.hcp, 8, 10) && longest(v) === 4,
      `No four-card major to show, but their suit is stopped. 1NT describes the hand.`));
  }
  if (major(x)) {
    kinds.push(kind('raise', 1.3, bid(2, x), (v) => v.len[x] === 3 && between(v.hcp, 7, 9) && flat(v) && v.len[M] <= 4,
      `Three-card support for partner\u2019s major comes first, even if you also have four ${NAME[M]}. Raise.`));
  }
  return {
    id: `neg-1${x}-${level}${y}`, auction: [C('N', bid(1, x)), C('E', bid(level, y))], kinds,
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows a weak hand, or a hand that would like to defend.';
      if (c.type === 'double') return `Double is negative. It shows four ${NAME[M]} and enough points to compete.`;
      if (!isBid(c)) return null;
      if (c.strain === M && c.level === at) return `${callText(c)} shows five or more ${NAME[M]}${at > 1 ? ' and 10 or more points' : ''}.`;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows 8\u201310 points with ${NAME[y]} stopped.` : c.level === 2 ? `2NT shows 11\u201312 points with ${NAME[y]} stopped.` : c.level === 3 ? `3NT is to play, with ${NAME[y]} stopped.` : null;
      if (c.strain === x) return `${callText(c)} is a raise of partner\u2019s suit.`;
      if (c.strain === y) return `A bid of their suit shows a strong hand. It isn\u2019t the answer to ${Y} here.`;
      return `${callText(c)} is natural: five or more ${NAME[c.strain]} and 10 or more points.`;
    },
  };
}

function answerNegative(x: Suit, y: Suit): Spot {
  const M = other(y);
  const at = M === 'S' ? 1 : 2;
  const base = (v: Hand): boolean => opensMinor(v, x);
  return {
    id: `answer-1${x}-1${y}`, auction: [C('S', bid(1, x)), C('W', bid(1, y)), C('N', DOUBLED, `Negative: four ${NAME[M]}`), P('E')],
    kinds: [
      kind('fit', 1.6, bid(at, M), (v) => base(v) && v.len[M] === 4 && between(v.hcp, 12, 13), `Partner showed four ${NAME[M]} and so do you. Bid them at the cheapest level with a minimum, just as if partner had bid the suit.`),
      kind('fit-extra', 1.2, bid(at + 1, M), (v) => base(v) && v.len[M] === 4 && v.hcp === 17 && !v.balanced && v.len[x] <= 5, `A fit and a strong hand. Jump to show about 16\u201318 points and invite game.`),
      kind('notrump', 1.2, bid(1, 'N'), (v) => base(v) && v.balanced && v.len[M] <= 3 && v.stop(y) && v.top(y, 3) >= 1 && between(v.hcp, 12, 14), `No fit for ${NAME[M]}, a balanced minimum, and their suit stopped: 1NT.`),
      kind('rebid', 1, bid(2, x), (v) => base(v) && v.len[x] === 6 && v.len[M] <= 3 && !v.stop(y) && between(v.hcp, 12, 14), `No fit for ${NAME[M]} and no stopper in ${NAME[y]}. Rebid your long suit.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return `Pass would turn partner\u2019s double into penalties. You need long, strong ${NAME[y]} for that.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === at ? `${callText(c)} shows four ${NAME[M]} and a minimum.` : c.level === at + 1 ? `${callText(c)} shows four ${NAME[M]} and about 16\u201318 points.` : c.level === 4 ? `${callText(c)} shows four ${NAME[M]} and about 19 points.` : null;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows 12\u201314 points with ${NAME[y]} stopped.` : null;
      if (c.strain === x) return c.level === 2 ? `${callText(c)} shows long ${NAME[x]} and a minimum.` : null;
      if (c.strain === y) return 'A bid of their suit shows a very strong hand.';
      return `${callText(c)} shows a second suit.`;
    },
  };
}

const negativeDoubles: Topic = {
  id: 'negative', name: 'Negative Doubles', gist: 'Double their overcall to show the unbid major',
  lesson: {
    lead: 'Partner opens, and the next player overcalls. You have four cards in the other major but can\u2019t bid them. A double says so. It isn\u2019t for penalties: it asks partner to bid again, knowing what you have.',
    blocks: [
      { head: 'What it shows', calls: [
        ['1♣ (1♥) Double', 'Four spades. With five, bid 1♠'],
        ['1♦ (1♠) Double', 'Four hearts, or five without the points for 2♥'],
        ['1♠ (2♦) Double', 'Four hearts, and a little more strength']],
        note: 'You need about 6 points at the one level and 8 or more at the two level. There is no upper limit.' },
      { head: 'Opener\u2019s next bid', points: [
        'With four cards in partner\u2019s major, bid it: cheaply with a minimum, with a jump holding 16 or more.',
        'Without them, bid notrump with their suit stopped, or rebid a long suit.',
        'Pass only with long, strong cards in their suit.'] },
      { head: 'Easy to get wrong', points: [
        'Doubling with five of the major when you have the strength to bid it.',
        'Doubling when you have support for partner\u2019s major. Raise.',
        'If you want to punish their overcall, pass. Partner will often double again for take-out, and you can pass that.'] }],
    example: { cards: 'S:85 H:KJ73 D:Q104 C:A962', auction: 'Partner opens 1♦, and the next player bids 1♠', call: 'Double', why: 'Four hearts and 10 points. 2♥ would promise five, and 1NT needs a spade stopper.' },
    version: 'Here the double promises the unbid major. After 1♣ (1♦), pairs differ on whether it shows both majors, so the quiz doesn\u2019t ask. Agree how high you play it: through 2♠ is common. The robots play it up to 2♠.',
    more: { text: 'Larry Cohen on conventions, negative doubles included', href: 'https://new.larryco.com/uploaded/pdf/pdfup_1428.pdf' },
  },
  spots: [negative('C', 1, 'H'), negative('D', 1, 'H'), negative('C', 1, 'S'), negative('D', 1, 'S'), negative('S', 2, 'C'), negative('S', 2, 'D'), answerNegative('D', 'S'), answerNegative('C', 'H')],
};

/* ===================================================================== 2/1 */

function respond21(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  const minors: Suit[] = ['C', 'D'];
  const quiet = (v: Hand): boolean => M === 'S' || v.len.S <= 3;
  return {
    id: `respond-${M}`, auction: [C('N', bid(1, M)), P('E')],
    kinds: [
      ...minors.map((m) => kind(`gf-${m}`, 1.2, bid(2, m), (v) => v.len[m] === 5 && v.len[M] <= 2 && quiet(v) && between(v.hcp, 13, 16) && others(m).every((s) => v.len[s] <= 4) && v.len[m === 'C' ? 'D' : 'C'] <= 3,
        `An opening hand opposite an opening hand, with a good suit to show. 2${SUIT_SYMBOLS[m]} is natural and forces to game, so nobody has to jump to keep the bidding open.`)),
      ...minors.map((m) => kind(`support-${m}`, 1, bid(2, m), (v) => v.len[m] === 5 && v.len[M] === 3 && quiet(v) && between(v.hcp, 13, 16) && others(m, M).every((s) => v.len[s] <= 3),
        `Three ${NAME[M]} and enough for game. Bid your suit first. It forces to game, and you can support ${NAME[M]} next, at a comfortable level.`)),
      ...minors.map((m) => kind(`almost-${m}`, 1.2, bid(1, 'N'), (v) => between(v.len[m], 5, 6) && v.len[M] <= 2 && quiet(v) && between(v.hcp, 9, 10) && others(m).every((s) => v.len[s] <= (s === M ? 2 : 4)),
        `A nice suit, but not enough for game. In 2/1, a bid of ${callText(bid(2, m))} would promise about 12 or more points. Start with 1NT, which partner won\u2019t pass.`)),
      kind('weak', 1.5, bid(1, 'N'), (v) => v.len[M] <= 2 && quiet(v) && between(v.hcp, 6, 8) && longest(v) <= 5 && (M === 'H' || v.len.H <= 4),
        `No support and a modest hand. 1NT covers everything from 6 to about 12 points without a fit.`),
      kind('raise', 1.5, bid(2, M), (v) => v.len[M] === 3 && between(v.hcp, 7, 9) && flat(v) && longest(v) <= 4 && quiet(v), `Three-card support and 6\u201310 points. A simple raise tells partner the good news at once.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows fewer than 6 points.';
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 2 ? `2${S} shows support and 6\u201310 points.` : `${callText(c)} would show at least four trumps.`;
      if (c.strain === 'N') return c.level === 1 ? '1NT is forcing for one round: about 6\u201312 points, and no good fit yet.' : c.level === 2 ? '2NT is Jacoby: four trumps and game values.' : null;
      if (c.level === 1) return `${callText(c)} shows four or more spades and 6 or more points.`;
      if (c.level === 2) return order(c.strain) < order(M) ? `${callText(c)} is a two-over-one: natural, 12 or more points, forcing to game.` : null;
      return null;
    },
  };
}

function afterForcing(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  const min = (v: Hand): boolean => between(v.hcp, 12, 14) && v.len[M] >= 5;
  const o = other(M);
  return {
    id: `forcing-${M}`, auction: [C('S', bid(1, M)), P('W'), C('N', bid(1, 'N'), 'Forcing: about 6\u201312 points'), P('E')],
    kinds: [
      kind('six', 1.2, bid(2, M), (v) => min(v) && v.len[M] === 6 && others(M).every((s) => v.len[s] <= 3), `Six ${NAME[M]} and a minimum. Rebid them.`),
      ...(['C', 'D'] as Suit[]).map((m) => kind(`four-${m}`, 0.9, bid(2, m), (v) => min(v) && v.len[M] === 5 && v.len[m] === 4 && others(M, m).every((s) => v.len[s] <= 3), `Show your second suit. It is natural, and partner can choose.`)),
      kind('three-C', 1, bid(2, 'C'), (v) => min(v) && v.len[M] === 5 && v.balanced && v.len.C === 3 && v.len.D <= 3 && v.len[o] <= 3, `1NT is forcing, so you can\u2019t pass. With 5-3-3-2 and nothing else to show, bid a three-card minor. Clubs come first with three of each. Partner knows it may be only three.`),
      kind('three-D', 1, bid(2, 'D'), (v) => min(v) && v.len[M] === 5 && v.balanced && v.len.D === 3 && v.len.C === 2 && v.len[o] === 3, `1NT is forcing, so you can\u2019t pass. With 5-3-3-2 and nothing else to show, bid your three-card minor.`),
      ...(M === 'S' ? [kind('hearts', 1, bid(2, 'H'), (v) => min(v) && v.len.S === 5 && v.len.H === 4 && v.len.C <= 3 && v.len.D <= 3, 'Four hearts beside your five spades. Show them.')] : []),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'In 2/1 the 1NT response is forcing. Partner may have a good hand, so you must bid.';
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 2 ? `2${S} promises six ${NAME[M]} here.` : c.level === 3 ? `3${S} shows six ${NAME[M]} and 16\u201318 points.` : null;
      if (c.strain === 'N') return c.level === 2 ? '2NT shows a balanced 18\u201319 points.' : null;
      if (c.level === 2) return order(c.strain) > order(M) ? `${callText(c)} is a reverse, and shows 17 or more points.` : `${callText(c)} shows ${major(c.strain) ? 'four or more hearts' : `${NAME[c.strain]}, perhaps only three`}.`;
      return `${callText(c)} is a jump and shows a very strong hand.`;
    },
  };
}

function fastArrival(M: Suit, m: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  const has = (v: Hand): boolean => v.len[M] === 3 && between(v.len[m], 5, 5) && flat(v);
  return {
    id: `arrive-${M}`, auction: [C('N', bid(1, M)), P('E'), C('S', bid(2, m), 'Natural, forcing to game'), P('W'), C('N', bid(2, M)), P('E')],
    kinds: [
      kind('fast', 1.2, bid(4, M), (v) => has(v) && between(v.hcp, 12, 13), `You are already forced to game, so jumping there says you have nothing more: a minimum with three trumps. This is called fast arrival.`),
      kind('slow', 1.2, bid(3, M), (v) => has(v) && between(v.hcp, 16, 18), `3${S} can\u2019t be passed, because 2${SUIT_SYMBOLS[m]} forced to game. Going slowly shows support and a good hand, and leaves room to look for a slam.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return `Your 2${SUIT_SYMBOLS[m]} forced to game. Nobody may stop below it.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 3 ? `3${S} is forcing. It shows support and more than a minimum.` : c.level === 4 ? `4${S} shows support and a minimum, with no interest in a slam.` : null;
      return `${callText(c)} doesn\u2019t tell partner about your three ${NAME[M]}.`;
    },
  };
}

const twoOverOne: Topic = {
  id: 'twoone', name: '2/1 Game Forcing', gist: 'A new suit at the two level forces to game over partner\u2019s major',
  lesson: {
    lead: 'In 2/1 (\u201ctwo over one\u201d), when partner opens a major and you bid a lower suit at the two level, you are both in for game. After that nobody needs to jump to show strength, so there is plenty of room to find the best contract or a slam. The price is that hands just below game strength start with 1NT, which opener can\u2019t pass.',
    blocks: [
      { head: 'When partner opens 1♠', calls: [
        ['2♣, 2♦ or 2♥', 'Natural, about 12 or more points, forcing to game. 2♥ promises five'],
        ['1NT', 'About 6\u201312 points. Forcing for one round'],
        ['2♠', 'Three or more spades, 6\u201310 points']] },
      { head: 'Opener\u2019s rebid after 1NT', calls: [
        ['Two of the major', 'Six cards, a minimum'],
        ['A lower suit', 'Four cards, or a three-card minor with 5-3-3-2']] },
      { head: 'Once you are forced to game', points: [
        'A jump to game shows a minimum. This is called fast arrival.',
        'A slower bid, such as raising to three, shows extra strength and interest in a slam.'] },
      { head: 'Easy to get wrong', points: [
        'Bidding 2♦ with 10 points because the suit is good. Bid 1NT.',
        'Passing the forcing 1NT with a balanced minimum.',
        'It is off if the next player overcalls or doubles, or if you passed before partner opened.'] }],
    example: { cards: 'S:Q83 H:K5 D:AKJ72 C:1064', auction: 'Partner opens 1♠', call: '2♦', why: 'Five diamonds, three spades and 13 points. You will be in game, and there is room to show the spade support next.' },
    version: 'Partnerships differ on details, such as whether 1NT is fully forcing and exactly what 2♠ promises by opener after a two-over-one. When a tournament uses 2/1, the robots play it, with a forcing 1NT.',
    more: { text: 'Larry Cohen\u2019s introduction to 2/1', href: 'https://larryco.com/bridge-articles/two-over-one-gf-part-1-introduction?p=true' },
  },
  spots: [respond21('S'), respond21('H'), afterForcing('S'), afterForcing('H'), fastArrival('S', 'C'), fastArrival('H', 'D')],
};

/* ========================================================= hand evaluation */

const twoLong = (v: Hand): number => { const l = ALL.map((s) => v.len[s]).sort((a, b) => b - a); return (l[0] as number) + (l[1] as number); };

const toOpen: Spot = {
  id: 'open', auction: [],
  kinds: [
    ...MAJORS.flatMap((M) => others(M).filter((s) => order(s) < order(M)).map((s) => kind(`shape-${M}${s}`, 0.9, bid(1, M),
      (v) => between(v.len[M], 5, 6) && v.len[s] >= 4 && v.len[s] <= v.len[M] && between(v.hcp, 10, 11) && v.hcp + twoLong(v) >= 21 && working(v, M, s) && others(M, s).every((x) => v.len[x] <= 2),
      `Add your points to the length of your two longest suits. If the total is 20 or more, open. Your points are in your long suits too, where they work best.`))),
    kind('flat', 2.2, PASSED, (v) => v.balanced && longest(v) === 4 && between(v.hcp, 10, 11),
      'Points plus your two longest suits come to less than 20. Balanced hands have no extra tricks to offer, so pass and wait.'),
    ...MAJORS.map((M) => kind(`outside-${M}`, 0.8, PASSED, (v) => v.len[M] === 5 && v.balanced && between(v.hcp, 9, 10) && v.top(M, 3) === 0,
      `A five-card suit, but a poor one, and your points are scattered in short suits. Points plus your two longest suits don\u2019t reach 20, so pass.`)),
  ],
  shows: (c) => {
    if (c.type === 'pass') return 'Pass would be right with the same points and a flatter hand.';
    if (!isBid(c)) return null;
    if (c.level === 1) return c.strain === 'N' ? '1NT shows a balanced 15\u201317 points.' : `${callText(c)} shows an opening hand: about 12 points, or fewer with good shape.`;
    if (c.level === 2) return c.strain === 'C' ? '2♣ shows a very strong hand.' : c.strain === 'N' ? '2NT shows a balanced 20\u201321 points.' : `${callText(c)} is a weak two, and shows one six-card suit.`;
    return `${callText(c)} is a preempt, and shows one very long suit.`;
  },
};

function raisePartner(M: Suit): Spot {
  const x: Suit = 'D';
  const base = (v: Hand): boolean => v.len[M] === 4 && between(v.len[x], 4, 5) && v.len[other(M)] <= 4 && v.len.C <= 3 && v.len[other(M)] <= v.len[x];
  return {
    id: `support-${M}`, auction: [C('S', bid(1, x)), P('W'), C('N', bid(1, M)), P('E')],
    kinds: [
      kind('minimum', 1.3, bid(2, M), (v) => base(v) && v.balanced && between(v.hcp, 12, 14), `Four-card support, but no short suit to add for. With 12\u201315 points in all, raise to two.`),
      kind('better', 1.5, bid(3, M), (v) => base(v) && shortest(v) === 1 && v.hcp === 15, `Now that you have found a fit, your singleton is worth about 3 points. 15 becomes 18 or so, and that is a jump raise.`),
      kind('great', 1, bid(4, M), (v) => base(v) && shortest(v) <= 1 && v.hcp === 18, `Your short suit is worth 3 points or more with a fit. That brings you over 20, enough for game opposite 6 points.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Partner\u2019s new suit is forcing.';
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 2 ? `${callText(c)} shows support and about 12\u201315 points, shape included.` : c.level === 3 ? `${callText(c)} shows support and about 16\u201318 points, shape included.` : c.level === 4 ? `${callText(c)} shows support and 19 or more points, shape included.` : null;
      return `${callText(c)} hides your four-card support.`;
    },
  };
}

function answerOpening(M: Suit): Spot {
  return {
    id: `answer-${M}`, auction: [C('N', bid(1, M)), P('E')],
    kinds: [
      kind('light', 1.6, bid(2, M), (v) => v.len[M] === 3 && v.hcp === 5 && shortest(v) === 1 && longest(v) <= 5 && (M === 'S' || v.len.S <= 3), `Only 5 high-card points, but with three trumps your singleton is worth about 3 more. That makes a raise.`),
      kind('nothing', 1.6, PASSED, (v) => v.len[M] <= 3 && v.balanced && longest(v) === 4 && between(v.hcp, 3, 4), 'A flat hand with nothing to add. Pass.'),
    ],
    shows: (c) => c.type === 'pass' ? 'Pass shows fewer than 6 points, shape included.' : isBid(c) && c.strain === M ? (c.level === 2 ? `${callText(c)} shows support and 6\u201310 points, shape included.` : `${callText(c)} promises more trumps.`)
      : isBid(c) && c.level === 1 ? `${callText(c)} shows 6 or more points.` : 'That shows a much better hand.',
  };
}

function afterRaise(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  return {
    id: `raised-${M}`, auction: [C('S', bid(1, M)), P('W'), C('N', bid(2, M)), P('E')],
    kinds: [
      kind('stop', 1.4, PASSED, (v) => v.len[M] === 5 && v.balanced && between(v.hcp, 12, 14), 'Partner has 6\u201310 points, and you have a flat minimum. There are fewer than 25 between you. Pass.'),
      kind('game', 1.4, bid(4, M), (v) => v.len[M] === 6 && shortest(v) <= 1 && v.hcp === 18, `Six trumps and a short suit make this hand worth well over its 18 points. Bid game without asking.`),
    ],
    shows: (c) => c.type === 'pass' ? 'Pass gives up on game.' : isBid(c) && c.strain === M ? (c.level === 3 ? `3${S} invites game, with about 16\u201318 points.` : c.level === 4 ? `4${S} is to play.` : null)
      : isBid(c) && c.strain !== 'N' ? `${callText(c)} is a game try: it asks partner for help in ${NAME[c.strain]}.` : 'You have found your fit. There is no need for notrump.',
  };
}

const handEvaluation: Topic = {
  id: 'evaluation', name: 'Hand Evaluation', gist: 'Count more than points: shape, fit, and where your high cards are',
  lesson: {
    lead: 'High-card points are only the start. Two hands with 11 points can be worth very different amounts. Long suits take extra tricks, short suits are valuable once you have a fit, and high cards work best together in your long suits.',
    blocks: [
      { head: 'Should I open?', points: [
        'With 12 or more points, open.',
        'With 10 or 11, use the Rule of 20: add your points to the number of cards in your two longest suits. Open if the total is 20 or more.',
        'Look at where the points are. In long suits they are worth more. A lone king or queen-jack doubleton is worth less.'] },
      { head: 'Extra points when you have a fit', calls: [['Void', '5'], ['Singleton', '3'], ['Doubleton', '1']],
        note: 'Add these when you raise partner\u2019s suit with enough trumps to ruff. Without a fit, short suits are a warning, not a bonus.' },
      { head: 'Is there a game?', calls: [['3NT, 4♥ or 4♠', 'About 25 points between you'], ['5♣ or 5♦', 'About 28 or 29']] },
      { head: 'Easy to get wrong', points: [
        'Counting short suits before you know there is a fit.',
        'Opening a flat 11 points because it is \u201cnearly\u201d 12.',
        'Never changing your mind. Your hand gets better when partner supports your suit, and worse when they bid it.'] }],
    example: { cards: 'S:AQ1074 H:KJ953 D:8 C:62', auction: 'You are the dealer', call: '1♠', why: 'Only 10 points, but with two five-card suits the Rule of 20 is met. All your high cards are in those suits.' },
    version: 'There are many ways to count, and all are estimates. This is the common 5-3-1 method, and the robots use it to judge raises. They open light by the Rule of 20 too.',
    more: { text: 'Larry Cohen uses the Rule of 20 on a real deal', href: 'https://www.larryco.com/bridge-articles/real-deal-14' },
  },
  spots: [toOpen, raisePartner('S'), raisePartner('H'), answerOpening('S'), answerOpening('H'), afterRaise('S'), afterRaise('H')],
};

export const EVERYDAY = { stayman, transfers, negativeDoubles, twoOverOne, handEvaluation };
