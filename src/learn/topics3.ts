/** Asking for aces and key cards: see topics.ts for the rules the lessons keep to. */
import { SUIT_SYMBOLS, type Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import { ALL, NAME, between, flat, isBid, kind, longest, opensMajor, type Topic } from './hands';
import { PASSED, bid, callText, type Hand, type Spot } from './quiz';

/** The four aces and the king of trumps. */
const keys = (v: Hand, M: Suit): number => v.aces + (v.top(M, 2) - v.top(M, 1));
const queen = (v: Hand, M: Suit): boolean => v.top(M, 3) - v.top(M, 2) === 1;
const JACOBY = (M: Suit): string => `Jacoby: four or more ${NAME[M]}, forcing to game`;
const ASK = 'Asks for key cards';
const STEPS: [string, string, string, string] = ['0 or 3 key cards', '1 or 4 key cards', '2 key cards without the queen of trumps', '2 key cards with the queen of trumps'];
const step = (c: Call): number => (isBid(c) && c.level === 5 && c.strain !== 'N' ? ['C', 'D', 'H', 'S'].indexOf(c.strain) : -1);

function answerKeyCards(M: Suit, opened: boolean): Spot {
  const has = (v: Hand): boolean => (opened
    ? v.len[M] === 5 && v.balanced && between(v.hcp, 12, 13)
    : v.len[M] === 4 && between(v.hcp, 13, 17) && flat(v) && longest(v) <= 5);
  const count = `Count the four aces and the ${SUIT_SYMBOLS[M]}K.`;
  return {
    id: `answer-${opened ? 'opener' : 'responder'}-${M}`,
    auction: opened
      ? [{ seat: 'S', call: bid(1, M) }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(2, 'N'), alert: JACOBY(M) }, { seat: 'E', call: PASSED },
         { seat: 'S', call: bid(4, M), alert: 'A minimum, no short suit' }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(4, 'N'), alert: ASK }, { seat: 'E', call: PASSED }]
      : [{ seat: 'N', call: bid(1, M) }, { seat: 'E', call: PASSED }, { seat: 'S', call: bid(2, 'N'), alert: JACOBY(M) }, { seat: 'W', call: PASSED },
         { seat: 'N', call: bid(4, 'N'), alert: ASK }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('none', 0.7, bid(5, 'C'), (v) => has(v) && keys(v, M) === 0, `${count} You have none, so bid 5♣: none or three.`),
      kind('three', 1.2, bid(5, 'C'), (v) => has(v) && keys(v, M) === 3, `${count} You have three, so bid 5♣: none or three. Partner can tell which from the bidding.`),
      kind('one', 1.5, bid(5, 'D'), (v) => has(v) && keys(v, M) === 1, `${count} You have one, so bid 5♦: one or four.`),
      kind('two', 1.5, bid(5, 'H'), (v) => has(v) && keys(v, M) === 2 && !queen(v, M), `${count} You have two, but not the ${SUIT_SYMBOLS[M]}Q, so bid 5♥.`),
      kind('two-queen', 1.5, bid(5, 'S'), (v) => has(v) && keys(v, M) === 2 && queen(v, M), `${count} You have two, and the ${SUIT_SYMBOLS[M]}Q as well, so bid 5♠.`),
    ],
    shows: (c) => c.type === 'pass' ? '4NT is a question, not a place to play. You must answer.' : step(c) >= 0 ? `${callText(c)} shows ${STEPS[step(c)]}.` : 'Partner asked for key cards. Answer from 5♣ to 5♠.',
  };
}

/** South asked, and has heard the answer. */
function decide(M: Suit, reply: 'D' | 'H' | 'S'): Spot {
  const theirs = reply === 'D' ? 1 : 2;
  const theyHaveQueen = reply === 'S';
  const stop: Call = reply === M ? PASSED : bid(5, M);
  const strong = (v: Hand): boolean => between(v.len[M], 5, 6) && opensMajor(v) && between(v.hcp, 17, 20);
  const say = theirs === 1 ? 'one key card' : 'two key cards';
  return {
    id: `decide-${M}-${reply}`,
    auction: [{ seat: 'S', call: bid(1, M) }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(2, 'N'), alert: JACOBY(M) }, { seat: 'E', call: PASSED },
      { seat: 'S', call: bid(4, 'N'), alert: ASK }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(5, reply), alert: STEPS[reply === 'D' ? 1 : reply === 'H' ? 2 : 3] }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('stop', 0.9, stop, (v) => strong(v) && keys(v, M) + theirs === 3,
        `Partner has ${say} and you have ${3 - theirs === 1 ? 'one' : 'two'}, so two of the five are missing. They could take the first two tricks${stop.type === 'pass' ? '. You are already in your suit, so pass' : `. Stop in ${callText(stop)}`}.`),
      kind('slam', 0.9, bid(6, M), (v) => strong(v) && keys(v, M) + theirs === 4 && (theyHaveQueen || queen(v, M)),
        `Partner has ${say} and you have ${4 - theirs === 2 ? 'two' : 'three'}, so only one of the five is missing, and you have the ${SUIT_SYMBOLS[M]}Q between you. Bid the small slam.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return reply === M ? 'Pass says two key cards are missing.' : `Pass would leave you playing in ${callText(bid(5, reply))}. Partner's bid only counted key cards.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 5 ? `${callText(c)} signs off: two key cards are missing.` : c.level === 6 ? `${callText(c)} is right when at most one key card is missing.` : 'A grand slam needs all five key cards and the queen of trumps.';
      if (c.strain === 'N' && c.level === 5) return '5NT asks for kings. It promises that no key card is missing.';
      return null;
    },
  };
}

export const rkc: Topic = {
  id: 'rkc', name: 'RKC (Roman Key Card)', gist: 'Ask for the four aces and the king of trumps, and hear about the queen too',
  lesson: {
    lead: 'Plain Blackwood asks for aces, but the king of trumps matters just as much: with an ace and the trump king missing, a slam usually fails. Roman Key Card Blackwood counts five key cards, the four aces and the king of trumps, and tells you about the queen of trumps as well.',
    blocks: [
      { head: 'Answers to 4NT', calls: [
        ['5♣', '0 or 3 key cards'],
        ['5♦', '1 or 4 key cards'],
        ['5♥', '2 key cards, without the queen of trumps'],
        ['5♠', '2 key cards, with the queen of trumps']],
      note: 'The first two answers cover two numbers each. The bidding so far nearly always tells you which one it is.' },
      { head: 'What the asker does next', points: [
        'Two key cards missing: stop at the five level.',
        'One missing: bid a small slam, if you have the queen of trumps between you or ten trumps.',
        'None missing: a grand slam may be there. 5NT asks for kings.',
        'After 5♣ or 5♦, the next suit up, other than trumps, asks for the queen of trumps.'] },
      { head: 'Before you ask', points: [
        'Agree a trump suit first. Without one, partner doesn\u2019t know which king to count.',
        'Don\u2019t ask with two small cards in an unbid suit. The answer won\u2019t tell you whether they can take the first two tricks there.',
        'Don\u2019t ask with a void. Partner\u2019s ace in that suit may be useless to you, and you can\u2019t tell which ace it is.'] },
      { head: 'Easy to get wrong', points: [
        'Counting only aces. The king of trumps is a key card.',
        'Going on after you find that two key cards are missing.'] },
    ],
    example: { cards: 'S:KJ84 H:A7 D:KQ63 C:Q92', auction: 'Partner opens 1♠, you bid 2NT (Jacoby), and partner bids 4NT', call: '5♥', why: 'Two key cards, the ♥A and the ♠K, and no ♠Q. You have 15 points in all, but the rest don\u2019t count here.' },
    version: 'These answers are called 3014. Many pairs play 1430, which swaps the first two: 5♣ shows 1 or 4, and 5♦ shows 0 or 3. Be sure you and your partner play the same one. The robots play plain Blackwood, where 5♣ shows 0 or 4 aces, 5♦ one, 5♥ two and 5♠ three.',
    more: { text: 'Eddie Kantar on the two versions', href: 'https://csbnews.org/0314-or-1430' },
  },
  spots: [answerKeyCards('H', false), answerKeyCards('S', false), answerKeyCards('H', true), answerKeyCards('S', true), decide('S', 'D'), decide('S', 'H'), decide('S', 'S'), decide('H', 'D'), decide('H', 'H')],
};

/* ================================================================== Gerber */

const kings = (v: Hand): number => ALL.reduce((n, s) => n + v.top(s, 2) - v.top(s, 1), 0);
const opensNT = (v: Hand): boolean => v.balanced && between(v.hcp, 15, 17);
const NUM = ['no', 'one', 'two', 'three', 'four'];
const ACE_STEPS: [Call, string][] = [[bid(4, 'D'), 'no ace, or all four'], [bid(4, 'H'), 'one ace'], [bid(4, 'S'), 'two aces'], [bid(4, 'N'), 'three aces']];
const KING_STEPS: [Call, string][] = [[bid(5, 'D'), 'no king, or all four'], [bid(5, 'H'), 'one king'], [bid(5, 'S'), 'two kings'], [bid(5, 'N'), 'three kings']];
const shown = (steps: [Call, string][], c: Call): string | null => steps.find(([s]) => callText(s) === callText(c))?.[1] ?? null;
const plural = (n: number, w: string): string => `${NUM[n]} ${w}${n === 1 ? '' : 's'}`;

const answerAces: Spot = {
  id: 'aces', auction: [{ seat: 'S', call: bid(1, 'N') }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(4, 'C'), alert: 'Gerber: asks for aces' }, { seat: 'E', call: PASSED }],
  kinds: [0, 1, 2, 3].map((n) => kind(`aces-${n}`, n === 0 ? 1 : 2, (ACE_STEPS[n] as [Call, string])[0], (v) => opensNT(v) && v.aces === n,
    `Partner asked for aces, and you have ${plural(n, 'ace')}. ${n === 0 ? 'The first step, 4♦, shows none or all four.' : `Count up from 4♦: that is ${callText((ACE_STEPS[n] as [Call, string])[0])}.`}`)),
  shows: (c) => c.type === 'pass' ? '4♣ says nothing about clubs. It asks for aces, and you must answer.' : shown(ACE_STEPS, c) ? `${callText(c)} shows ${shown(ACE_STEPS, c)}.` : 'Partner asked for aces. Answer from 4♦ to 4NT.',
};

const answerKings: Spot = {
  id: 'kings', auction: [{ seat: 'S', call: bid(1, 'N') }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(4, 'C'), alert: 'Gerber: asks for aces' }, { seat: 'E', call: PASSED },
    { seat: 'S', call: bid(4, 'S'), alert: 'Two aces' }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(5, 'C'), alert: 'Asks for kings' }, { seat: 'E', call: PASSED }],
  kinds: [1, 2].map((n) => kind(`kings-${n}`, 1.2, (KING_STEPS[n] as [Call, string])[0], (v) => opensNT(v) && v.aces === 2 && kings(v) === n,
    `After the answer to 4♣, 5♣ asks for kings in the same way. You have ${plural(n, 'king')}, so bid ${callText((KING_STEPS[n] as [Call, string])[0])}.`)),
  shows: (c) => c.type === 'pass' ? '5♣ is a question about kings. You must answer.' : shown(KING_STEPS, c) ? `${callText(c)} shows ${shown(KING_STEPS, c)}.` : 'Partner asked for kings. Answer from 5♦ to 5NT.',
};

/** Seven diamonds that will run. */
const running = (v: Hand): boolean => v.len.D === 7 && v.top('D', 3) === 3 && v.len.H <= 3 && v.len.S <= 3;
const noMajor = (v: Hand): boolean => v.balanced && v.len.S <= 3 && v.len.H <= 3;

const overNotrump: Spot = {
  id: 'over-nt', auction: [{ seat: 'N', call: bid(1, 'N') }, { seat: 'E', call: PASSED }],
  kinds: [
    kind('long', 2.5, bid(4, 'C'), (v) => running(v) && between(v.hcp, 13, 16),
      'You have seven sure tricks in diamonds. With enough aces between you there will be a slam, so ask: 4♣ is Gerber.'),
    kind('invite', 2, bid(4, 'N'), (v) => noMajor(v) && v.hcp === 16,
      'A balanced hand on the edge of a slam. What matters is whether partner has 15 points or 17, not how many aces. 4NT over 1NT asks that: it is an invitation, not Blackwood.'),
    kind('game', 1.5, bid(3, 'N'), (v) => noMajor(v) && between(v.hcp, 11, 13),
      'Enough for game, and too far from a slam: you have at most 30 points between you. Just bid game.'),
  ],
  shows: (c) => {
    if (c.type === 'pass') return 'Pass shows too little for game.';
    if (!isBid(c)) return null;
    if (c.level === 4 && c.strain === 'C') return '4♣ is Gerber. It asks for aces, and is best with a long suit that will run.';
    if (c.level === 4 && c.strain === 'N') return '4NT invites 6NT. Partner passes with 15 and bids on with 17.';
    if (c.level === 3 && c.strain === 'N') return '3NT is to play.';
    if (c.level === 2 && c.strain === 'C') return '2♣ is Stayman. It asks for a four-card major.';
    if (c.level === 2 && (c.strain === 'D' || c.strain === 'H')) return `${callText(c)} is a transfer: five or more ${c.strain === 'D' ? 'hearts' : 'spades'}.`;
    if (c.strain === 'N' && c.level === 6) return '6NT is to play. It needs about 33 points between you, or a long suit and enough aces.';
    if (c.strain === 'N' && c.level === 2) return '2NT invites game.';
    return null;
  },
};

const afterAnswer: Spot = {
  id: 'decide', auction: [{ seat: 'N', call: bid(1, 'N') }, { seat: 'E', call: PASSED }, { seat: 'S', call: bid(4, 'C'), alert: 'Gerber: asks for aces' }, { seat: 'W', call: PASSED },
    { seat: 'N', call: bid(4, 'H'), alert: 'One ace' }, { seat: 'E', call: PASSED }],
  kinds: [
    { ...kind('stop', 1.2, bid(4, 'N'), (v) => running(v) && between(v.hcp, 13, 16) && v.aces === 1,
      'Partner has one ace and you have one, so two are missing. Stop. After Gerber, 4NT is to play, and 5♦ is just as good.'), also: (c) => isBid(c) && c.level === 5 && c.strain === 'D' },
    { ...kind('slam', 1.2, bid(6, 'D'), (v) => running(v) && between(v.hcp, 13, 17) && v.aces === 2 && kings(v) >= 1,
      'Partner has one ace and you have two, so only one is missing. With seven running diamonds and partner\u2019s 15 points, bid the slam. 6NT is a good choice too.'), also: (c) => isBid(c) && c.level === 6 && c.strain === 'N' },
  ],
  shows: (c) => {
    if (c.type === 'pass') return 'Partner\u2019s 4♥ only showed one ace. It says nothing about hearts.';
    if (!isBid(c)) return null;
    if (c.level === 4 && c.strain === 'N') return '4NT is to play: too many aces are missing.';
    if (c.level === 5 && c.strain === 'C') return '5♣ asks for kings. It suggests that no ace is missing.';
    if (c.level === 5 && c.strain === 'D') return '5♦ is to play.';
    if (c.level === 6) return 'A small slam is right when only one ace is missing.';
    if (c.level === 7) return 'A grand slam needs all four aces.';
    return null;
  },
};

export const gerber: Topic = {
  id: 'gerber', name: 'Gerber', gist: 'Jump to 4♣ over partner\u2019s notrump to ask for aces',
  lesson: {
    lead: 'When partner opens 1NT or 2NT, a raise to 4NT is an invitation to 6NT, so it can\u2019t ask for aces. Gerber uses a jump to 4♣ instead. It leaves plenty of room to stop if too many aces are missing.',
    blocks: [
      { head: 'Answers to 4♣', calls: [
        ['4♦', 'No ace, or all four'],
        ['4♥', 'One ace'],
        ['4♠', 'Two aces'],
        ['4NT', 'Three aces']],
      note: 'If the asker then bids 5♣, that asks for kings, with the same steps from 5♦ to 5NT.' },
      { head: 'Gerber or 4NT?', calls: [
        ['4♣', 'How many aces do you have? Best with a long suit that will run'],
        ['4NT', 'Do you have a minimum or a maximum? Best with a balanced hand of about 16 points']] },
      { head: 'After the answer', points: [
        'With two aces missing, stop. 4NT is to play, unless it was partner\u2019s answer.',
        'With one missing, a small slam is usually fine if you have the tricks.',
        'Bid 5♣ only when you have all the aces and are thinking of a grand slam.'] },
      { head: 'Easy to get wrong', points: [
        '4♣ isn\u2019t a club suit. Never pass it.',
        'Gerber applies when partner\u2019s last bid was a natural 1NT or 2NT. After a suit is agreed, 4♣ usually means something else, such as a control bid or a splinter.',
        'With a balanced hand, aces are rarely the problem. Count points and use 4NT.'] },
    ],
    example: { cards: 'S:AQ5 H:KJ104 D:A83 C:Q92', auction: 'You open 1NT and partner bids 4♣', call: '4♠', why: 'Two aces. It doesn\u2019t matter that you have 16 points or four hearts: partner only asked about aces.' },
    version: 'This is the usual version. Some pairs play a version with key cards. The robots don\u2019t play Gerber: a robot partner won\u2019t understand 4♣ over 1NT.',
    more: { text: 'Gerber on Wikipedia', href: 'https://en.wikipedia.org/wiki/Gerber_convention' },
  },
  spots: [overNotrump, answerAces, answerKings, afterAnswer],
};
