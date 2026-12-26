/**
 * The lessons, and the hands each quiz asks about.
 *
 * Conventions come in versions. Each lesson says which one it teaches, and
 * its quiz keeps to hands on which the common versions agree where it can.
 */
import { SUIT_SYMBOLS, type Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import { DOUBLED, PASSED, bid, callText, type Hand, type Kind, type Spot } from './quiz';

export interface Topic {
  id: string;
  name: string;
  /** One line for the list of topics. */
  gist: string;
  lesson: {
    lead: string;
    /** Headed blocks: a table of calls, or points to remember. */
    blocks: ({ head: string; calls: [string, string][]; note?: string } | { head: string; points: string[] })[];
    example: { cards: string; auction: string; call: string; why: string };
    /** The version taught, and what the robots do. */
    version: string;
    more: { text: string; href: string };
  };
  spots: Spot[];
}

const NAME: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const ALL: Suit[] = ['S', 'H', 'D', 'C'];
const major = (s: Suit): boolean => s === 'S' || s === 'H';
const order = (s: Suit): number => 3 - ALL.indexOf(s);
const between = (n: number, lo: number, hi: number): boolean => n >= lo && n <= hi;
const longest = (v: Hand): number => Math.max(...ALL.map((s) => v.len[s]));
const shortest = (v: Hand): number => Math.min(...ALL.map((s) => v.len[s]));
/** Two of the ace, king and queen. */
const good = (v: Hand, s: Suit): boolean => v.top(s, 3) >= 2;
/** An honour in each suit, and most of the points in the two of them. */
const working = (v: Hand, a: Suit, b: Suit): boolean =>
  v.top(a, 4) >= 1 && v.top(b, 4) >= 1 && v.top(a, 5) + v.top(b, 5) >= 3 && v.pts(a) + v.pts(b) >= v.hcp * 0.6;
const kind = (id: string, weight: number, call: Call, fits: Kind['fits'], why: string): Kind => ({ id, weight, call, fits, why });
const isBid = (c: Call): c is Call & { type: 'bid' } => c.type === 'bid';

/* ------------------------------------------------ over their opening bid */

/** The suits Michaels shows over their suit: the second is null for "a minor". */
const michaelsSuits = (t: Suit): [Suit, Suit | null] => major(t) ? [t === 'H' ? 'S' : 'H', null] : ['S', 'H'];
/** The two lowest suits they have not bid. */
const lowTwo = (t: Suit): [Suit, Suit] => ALL.filter((s) => s !== t).reverse().slice(0, 2) as [Suit, Suit];
const michaelsText = (t: Suit): string => major(t)
  ? `Michaels: five or more ${NAME[michaelsSuits(t)[0]]} and a five-card minor` : 'Michaels: five or more cards in each major';
const unusualText = (t: Suit): string => { const [a, b] = lowTwo(t); return `Unusual 2NT: five or more ${NAME[a]} and five or more ${NAME[b]}`; };
/** Five or more in each of the suits a Michaels bid would show. */
const hasMichaels = (v: Hand, t: Suit): boolean => {
  const [a, b] = michaelsSuits(t);
  return v.len[a] >= 5 && (b ? v.len[b] >= 5 : v.len.C >= 5 || v.len.D >= 5);
};
const minorOf = (v: Hand): Suit => (v.len.C > v.len.D ? 'C' : 'D');
const michaelsWorks = (v: Hand, t: Suit): boolean => { const [a, b] = michaelsSuits(t); return working(v, a, b ?? minorOf(v)); };

function overOpening(t: Suit, topic: 'michaels' | 'unusual'): Spot {
  const m = topic === 'michaels';
  const [hi, other] = michaelsSuits(t);
  const [a, b] = lowTwo(t);
  const unbid = ALL.filter((s) => s !== t);
  const kinds: Kind[] = [];
  const two = m ? bid(2, t) : bid(2, 'N');
  const both = m ? (other ? 'both majors' : `${NAME[hi]} and a minor`) : `${NAME[a]} and ${NAME[b]}`;
  const has = (v: Hand): boolean => (m ? hasMichaels(v, t) : v.len[a] >= 5 && v.len[b] >= 5);
  const works = (v: Hand): boolean => (m ? michaelsWorks(v, t) : working(v, a, b));

  kinds.push(kind('weak', 5, two, (v) => has(v) && between(v.hcp, 8, 11) && works(v),
    `Five-five in ${both}, with your points in the long suits. One bid shows both suits at once.`));
  kinds.push(kind('strong', 1.5, two, (v) => has(v) && between(v.hcp, 17, 20) && works(v),
    `Five-five in ${both}. Start by showing both suits, then bid again to show the extra strength.`));
  kinds.push(kind('bust', 1, PASSED, (v) => has(v) && v.hcp <= 4 && longest(v) === 5,
    `You have the shape for ${callText(two)}, but almost no points. You would push partner to the ${m && !(t === 'S') ? 'two or three' : 'three'} level with nothing to help there.`));

  if (m) {
    /* The other convention's hand: the two lowest suits. */
    kinds.push(kind('other', 1.5, bid(2, 'N'), (v) => v.len[a] >= 5 && v.len[b] >= 5 && !hasMichaels(v, t) && between(v.hcp, 8, 11) && working(v, a, b),
      `Your suits are ${NAME[a]} and ${NAME[b]}, the two lowest unbid suits. That is the unusual 2NT. ${callText(two)} would promise ${both}.`));
    if (!major(t)) {
      kinds.push(kind('fivefour', 2, bid(1, 'S'), (v) => v.len.S === 5 && v.len.H === 4 && between(v.hcp, 11, 15) && good(v, 'S') && v.len[t] >= 2,
        `Only four hearts. Michaels promises five cards in each major, so overcall in the five-card suit.`));
      const x: Suit = t === 'C' ? 'D' : 'C';
      kinds.push(kind('wrongtwo', 1.5, bid(1, 'S'), (v) => v.len.S >= 5 && v.len[x] === 5 && v.len.S <= 6 && between(v.hcp, 10, 15) && good(v, 'S') && v.len.H <= 3,
        `A two-suiter, but with ${NAME[x]} and not hearts. ${callText(two)} would promise both majors, so overcall in spades.`));
    } else {
      kinds.push(kind('onesuit', 2, bid(t === 'H' ? 1 : 2, hi), (v) => v.len[hi] === 6 && v.len.C <= 3 && v.len.D <= 3 && between(v.hcp, 12, 15) && good(v, hi),
        `One long suit and no second one. Michaels would promise a five-card minor as well, so make a simple overcall.`));
    }
  } else {
    const long: Suit = a;
    if (order(long) < order(t)) {
      kinds.push(kind('onesuit', 1.5, bid(2, long), (v) => v.len[long] === 6 && between(v.hcp, 12, 15) && good(v, long) && v.len[t] >= 2 && unbid.every((s) => s === long || v.len[s] <= 3),
        `One long suit. 2NT would promise five ${NAME[b]} as well, so make a simple overcall.`));
    }
    kinds.push(kind('balanced', 2, DOUBLED, (v) => v.balanced && between(v.hcp, 20, 22) && v.stop(t) && longest(v) === 4,
      `A strong balanced hand, but 2NT is not natural here: partner would think you had ${NAME[a]} and ${NAME[b]}. Double first, then bid notrump to show this strength.`));
    kinds.push(kind('other', 1.5, bid(2, t), (v) => hasMichaels(v, t) && !(v.len[a] >= 5 && v.len[b] >= 5) && between(v.hcp, 8, 11) && michaelsWorks(v, t),
      `Your suits are ${major(t) ? `${NAME[michaelsSuits(t)[0]]} and a minor` : 'both majors'}, so this is a Michaels hand. 2NT would promise ${NAME[a]} and ${NAME[b]}.`));
  }
  kinds.push(kind('takeout', 1, DOUBLED, (v) => v.len[t] <= 2 && unbid.every((s) => between(v.len[s], 3, 4)) && between(v.hcp, 13, v.len[t] <= 1 ? 16 : 14) && unbid.filter(major).every((s) => v.len[s] === 4),
    `You have support for all three unbid suits and no five-card suit. A take-out double lets partner choose.`));

  const shows = (c: Call): string | null => {
    if (c.type === 'pass') return 'Pass shows a hand with nothing to say yet.';
    if (c.type === 'double') return `Double is for take-out: opening strength and support for the unbid suits, or a very strong hand.`;
    if (!isBid(c)) return null;
    if (c.level === 2 && c.strain === t) return `${michaelsText(t)}.`;
    if (c.level === 2 && c.strain === 'N') return `${unusualText(t)}.`;
    if (c.level === 1 && c.strain === 'N') return `1NT shows a balanced 15\u201318 points with ${NAME[t]} stopped.`;
    if (c.strain === 'N' || c.strain === t) return null;
    const cheap = order(c.strain) > order(t) ? 1 : 2;
    if (c.level === cheap) return `${callText(c)} shows five or more ${NAME[c.strain]}, and says nothing about a second suit.`;
    if (c.level === cheap + 1) return `${callText(c)} is a weak jump: one long suit and a weak hand.`;
    return null;
  };
  return { id: `over-1${t}`, auction: [{ seat: 'E', call: bid(1, t) }], kinds, shows };
}

/* ------------------------------------------------- answering a two-suiter */

function answerMichaels(t: Suit): Spot {
  const start = [
    { seat: 'W' as const, call: bid(1, t) },
    { seat: 'N' as const, call: bid(2, t), alert: michaelsText(t) },
    { seat: 'E' as const, call: PASSED }];
  const kinds: Kind[] = [];
  if (!major(t)) {
    for (const [s, o] of [['S', 'H'], ['H', 'S']] as [Suit, Suit][]) {
      kinds.push(kind(`prefer-${s}`, 2, bid(2, s), (v) => v.len[s] === 3 && v.len[o] <= 2 && between(v.hcp, 3, 8) && longest(v) <= 5,
        `Partner has five or more of each major. You have three ${NAME[s]} and fewer ${NAME[o]}, so choose ${NAME[s]} as cheaply as you can.`));
      kinds.push(kind(`game-${s}`, 1, bid(4, s), (v) => between(v.len[s], 4, 5) && v.len[o] <= 2 && between(v.hcp, 14, 17) && v.aces >= 2,
        `At least nine ${NAME[s]} between you, and opening strength opposite. Bid the game yourself: partner can't know how good your hand is.`));
    }
    return {
      id: `answer-1${t}`, auction: start, kinds,
      shows: (c) => {
        if (c.type === 'pass') return `Pass would leave you playing in ${callText(bid(2, t))}, their suit. Partner's bid is forcing.`;
        if (!isBid(c)) return null;
        if (c.strain === 'H' || c.strain === 'S') {
          return c.level === 2 ? `${callText(c)} only says you prefer ${NAME[c.strain]}. It shows no strength.`
            : c.level === 3 ? `${callText(c)} is a jump: four or more ${NAME[c.strain]}.`
            : c.level === 4 ? `${callText(c)} is to play: a good fit and enough strength for game.` : null;
        }
        return null;
      },
    };
  }
  const o = michaelsSuits(t)[0];
  const at = o === 'S' ? 2 : 3;
  kinds.push(kind('prefer', 3, bid(at, o), (v) => v.len[o] === 3 && between(v.hcp, 3, 8) && longest(v) <= 5,
    `Three ${NAME[o]} opposite five or more is a fit. Show it at the cheapest level, with no promise of strength.`));
  kinds.push(kind('ask', 3, bid(2, 'N'), (v) => v.len[o] <= 1 && between(v.len.C, 4, 5) && between(v.len.D, 4, 5) && between(v.hcp, 5, 11),
    `You have no fit for ${NAME[o]}, but you fit either minor. 2NT asks which one partner has.`));
  kinds.push(kind('game', 1, bid(4, o), (v) => between(v.len[o], 4, 5) && between(v.hcp, 14, 17) && v.aces >= 2,
    `At least nine ${NAME[o]} between you, and opening strength opposite. Bid the game yourself.`));
  return {
    id: `answer-1${t}`, auction: start, kinds,
    shows: (c) => {
      if (c.type === 'pass') return `Pass would leave you playing in ${callText(bid(2, t))}, their suit. Partner's bid is forcing.`;
      if (!isBid(c)) return null;
      if (c.level === 2 && c.strain === 'N') return `2NT asks which minor partner has. Use it without a fit for ${NAME[o]}.`;
      if (c.strain === o) return c.level === at ? `${callText(c)} shows a fit for ${NAME[o]} and no strength.` : c.level === 4 ? `${callText(c)} is to play: a good fit and enough strength for game.` : null;
      if (c.strain === 'C' || c.strain === 'D') return `Partner's minor isn't known yet. You would be guessing.`;
      return null;
    },
  };
}

function nameTheMinor(t: Suit): Spot {
  return {
    id: `minor-1${t}`,
    auction: [
      { seat: 'E', call: bid(1, t) }, { seat: 'S', call: bid(2, t), alert: michaelsText(t) }, { seat: 'W', call: PASSED },
      { seat: 'N', call: bid(2, 'N'), alert: 'Asks which minor' }, { seat: 'E', call: PASSED }],
    kinds: (['C', 'D'] as Suit[]).map((s) => kind(`minor-${s}`, 0.8, bid(3, s),
      (v) => v.len[michaelsSuits(t)[0]] >= 5 && v.len[s] >= 5 && between(v.hcp, 8, 11) && michaelsWorks(v, t),
      `Partner asked for your minor, and it is ${NAME[s]}. Partner will pass, or raise with a good hand.`)),
    shows: (c) => c.type === 'pass' ? 'Partner asked a question. 2NT is forcing.'
      : isBid(c) && c.level === 3 && (c.strain === 'C' || c.strain === 'D') ? `${callText(c)} says your minor is ${NAME[c.strain]}.` : 'Partner already knows your major. The question is which minor you have.',
  };
}

function answerUnusual(t: Suit): Spot {
  const [a, b] = lowTwo(t);
  const kinds: Kind[] = [];
  for (const [s, o] of [[a, b], [b, a]] as [Suit, Suit][]) {
    kinds.push(kind(`prefer-${s}`, 2.5, bid(3, s), (v) => between(v.len[s], 3, 4) && v.len[o] < v.len[s] && v.len[o] <= 2 && between(v.hcp, 2, 8) && longest(v) <= 5
      && !(major(s) && v.len[s] > 3),
      `Partner has five or more of each suit. You have more ${NAME[s]} than ${NAME[o]}, so choose ${NAME[s]} at the three level.`));
  }
  kinds.push(kind('short', 1.5, bid(3, a), (v) => v.len[a] === 2 && v.len[b] === 1 && between(v.hcp, 5, 10) && longest(v) <= 6,
    `Neither suit is good for you, but partner has to play in one of them. Two ${NAME[a]} opposite five is better than one ${b === 'H' ? 'heart' : 'diamond'}.`));
  if (b === 'H') {
    kinds.push(kind('game', 1.5, bid(4, 'H'), (v) => between(v.len.H, 4, 5) && between(v.hcp, 14, 17) && v.aces >= 2 && v.len[a] <= 3,
      `At least nine hearts between you, and opening strength opposite. Bid the game yourself.`));
  }
  return {
    id: `answer-2N-1${t}`,
    auction: [{ seat: 'W', call: bid(1, t) }, { seat: 'N', call: bid(2, 'N'), alert: unusualText(t) }, { seat: 'E', call: PASSED }],
    kinds,
    shows: (c) => {
      if (c.type === 'pass') return `Partner's 2NT is not an offer to play there. It asks you to choose ${NAME[a]} or ${NAME[b]}.`;
      if (!isBid(c)) return null;
      if (c.strain === 'N') return `Partner doesn't have a notrump hand. 2NT asked you to choose ${NAME[a]} or ${NAME[b]}.`;
      if (c.level === 3 && (c.strain === a || c.strain === b)) return `${callText(c)} says you like ${NAME[c.strain]} better than partner's other suit.`;
      if (c.strain === a || c.strain === b) return `${callText(c)} is a jump: a big fit for ${NAME[c.strain]}.`;
      return `Partner didn't show that suit. You were asked to choose ${NAME[a]} or ${NAME[b]}.`;
    },
  };
}

/* ------------------------------------------------ raising partner's major */

const flat = (v: Hand): boolean => shortest(v) >= 2;
/** No short suit, and no notrump opening either: balanced hands of 15–17 and 20–21 don't open a major. */
const opensMajor = (v: Hand): boolean => v.semi && !(v.balanced && (between(v.hcp, 15, 17) || v.hcp >= 20));

function jacobyResponse(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  return {
    id: `jacoby-1${M}`, auction: [{ seat: 'N', call: bid(1, M) }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('jacoby', 5, bid(2, 'N'), (v) => between(v.len[M], 4, 5) && between(v.hcp, 14, 18) && flat(v) && longest(v) <= 5,
        `Four or more ${NAME[M]} and the strength for game. 2NT agrees ${NAME[M]} and asks partner to describe the hand, in case there is a slam.`),
      ...(['C', 'D'] as Suit[]).map((s) => kind(`three-${s}`, 1, bid(2, s), (v) => v.len[M] === 3 && v.len[s] === 5 && between(v.hcp, 14, 17) && ALL.every((x) => x === s || v.len[x] <= 3),
        `Strong enough for game, but only three ${NAME[M]}. Jacoby 2NT promises four. Bid your suit first and support ${NAME[M]} next.`)),
      kind('simple', 1.5, bid(2, M), (v) => v.len[M] === 3 && between(v.hcp, 7, 9) && flat(v) && longest(v) <= 4,
        `Three-card support and 6\u201310 points is a simple raise. Jacoby 2NT forces to game.`),
      kind('preempt', 1.5, bid(4, M), (v) => v.len[M] === 5 && between(v.hcp, 4, 7) && shortest(v) <= 1,
        `Five trumps, a short suit and a weak hand: jump to game at once and make it hard for them to come in. Jacoby 2NT promises 13 or more points.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows fewer than 6 points.';
      if (!isBid(c)) return null;
      if (c.strain === 'N') return c.level === 2 ? `Jacoby 2NT shows four or more ${NAME[M]} and 13 or more points.` : c.level === 1 ? `1NT denies a hand that can raise ${NAME[M]} and says nothing about support.` : `Notrump would hide your fit for ${NAME[M]}.`;
      if (c.strain === M) return c.level === 2 ? `2${S} shows three or more ${NAME[M]} and only 6\u201310 points.` : c.level === 4 ? `4${S} shows five trumps and a weak hand.` : c.level === 3 ? `3${S} is not forcing.` : null;
      if (M === 'H' && c.strain === 'S' && c.level === 1) return '1♠ shows four or more spades, and hides your heart support for now.';
      if (c.level === 2) return `${callText(c)} is natural. It shows ${NAME[c.strain as Suit]}, and says nothing yet about ${NAME[M]}.`;
      return null;
    },
  };
}

function jacobyRebid(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  const side = ALL.filter((s) => s !== M);
  const open = (v: Hand): boolean => v.len[M] >= 5 && side.every((s) => v.len[s] < v.len[M] || (v.len[s] === 5 && order(s) < order(M)));
  const plain = (v: Hand): boolean => v.len[M] === 5 && opensMajor(v);
  return {
    id: `rebid-1${M}`,
    auction: [{ seat: 'S', call: bid(1, M) }, { seat: 'W', call: PASSED },
      { seat: 'N', call: bid(2, 'N'), alert: `Jacoby: four or more ${NAME[M]}, forcing to game` }, { seat: 'E', call: PASSED }],
    kinds: [
      ...side.map((s) => kind(`short-${s}`, 1.7, bid(3, s), (v) => open(v) && v.len[s] <= 1 && v.pts(s) === 0 && side.every((x) => x === s || (v.len[x] >= 2 && v.len[x] <= 4)) && between(v.hcp, 12, 17),
        `A new suit at the three level shows a singleton or void there. You are short in ${NAME[s]}, so partner now knows which high cards are wasted and which are useful.`)),
      ...(['C', 'D'] as Suit[]).map((s) => kind(`suit-${s}`, 0.8, bid(4, s), (v) => open(v) && v.len[M] === 5 && v.len[s] === 5 && good(v, s) && v.pts(s) >= 5 && between(v.hcp, 13, 16),
        `A jump to four of a new suit shows a good five-card suit there. It is a source of tricks, and worth more to partner than hearing about your singleton.`)),
      kind('minimum', 2, bid(4, M), (v) => plain(v) && between(v.hcp, 12, 13), `No short suit and a minimum opening. Going straight to game is the weakest thing you can say.`),
      kind('medium', 2, bid(3, 'N'), (v) => plain(v) && between(v.hcp, 15, 16), `No short suit and 15\u201317 points. 3NT shows the middle range. It is not a wish to play in notrump.`),
      kind('maximum', 2, bid(3, M), (v) => plain(v) && between(v.hcp, 18, 19), `No short suit and 18 or more points. Staying low leaves the most room to look for slam.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Jacoby 2NT is forcing to game. You may not pass.';
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 3 ? `3${S} shows 18 or more points and no short suit.` : c.level === 4 ? `4${S} shows a minimum and no short suit.` : null;
      if (c.strain === 'N') return c.level === 3 ? '3NT shows 15\u201317 points and no short suit.' : null;
      if (c.level === 3) return `${callText(c)} shows a singleton or void in ${NAME[c.strain]}.`;
      if (c.level === 4) return `${callText(c)} shows a good five-card ${NAME[c.strain].slice(0, -1)} suit.`;
      return null;
    },
  };
}

function bergenResponse(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  return {
    id: `bergen-1${M}`, auction: [{ seat: 'N', call: bid(1, M) }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('constructive', 3, bid(3, 'C'), (v) => v.len[M] === 4 && between(v.hcp, 7, 9) && flat(v) && longest(v) <= 5,
        `Four trumps and 7\u201310 points. 3♣ says nothing about clubs. It tells partner you have nine or more ${NAME[M]} between you.`),
      kind('limit', 3, bid(3, 'D'), (v) => v.len[M] === 4 && between(v.hcp, 11, 12) && flat(v) && longest(v) <= 5,
        `Four trumps and 11\u201312 points. 3♦ invites game. It says nothing about diamonds.`),
      kind('weak', 3, bid(3, M), (v) => v.len[M] === 4 && between(v.hcp, 2, 5) && shortest(v) === 2 && !(ALL.some((s) => v.len[s] > 5)),
        `Four trumps and a very weak hand. With nine trumps between you, the three level is usually safe enough, and it takes away their bidding room.`),
      kind('three', 2, bid(2, M), (v) => v.len[M] === 3 && between(v.hcp, 7, 9) && flat(v) && longest(v) <= 4,
        `Only three trumps. The Bergen bids all promise four, so make a simple raise.`),
      kind('game', 1.5, bid(2, 'N'), (v) => v.len[M] === 4 && between(v.hcp, 14, 17) && flat(v) && longest(v) <= 5,
        `Four trumps and enough for game. That is Jacoby 2NT: every Bergen raise shows less than this.`),
      kind('jump', 1.5, bid(4, M), (v) => v.len[M] === 5 && between(v.hcp, 3, 6) && shortest(v) <= 1,
        `Five trumps, a short suit and a weak hand. With ten trumps between you, go straight to the four level.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows a weak hand with no four-card support.';
      if (!isBid(c)) return null;
      if (c.level === 3 && c.strain === 'C') return `3♣ shows four ${NAME[M]} and 7\u201310 points.`;
      if (c.level === 3 && c.strain === 'D') return `3♦ shows four ${NAME[M]} and 11\u201312 points.`;
      if (c.strain === M) return c.level === 2 ? `2${S} shows three-card support and 6\u201310 points.` : c.level === 3 ? `3${S} shows four trumps and 0\u20136 points.` : c.level === 4 ? `4${S} shows five trumps and a weak hand.` : null;
      if (c.level === 2 && c.strain === 'N') return `2NT is Jacoby: four ${NAME[M]} and 13 or more points.`;
      return `${callText(c)} doesn't tell partner about your ${NAME[M]}.`;
    },
  };
}

function afterBergen(M: Suit, raise: 'C' | 'D' | 'M'): Spot {
  const S = SUIT_SYMBOLS[M];
  const strain = raise === 'M' ? M : raise;
  const alert = raise === 'C' ? `Bergen: four ${NAME[M]}, 7\u201310 points` : raise === 'D' ? `Bergen: four ${NAME[M]}, 11\u201312 points` : `Weak: four ${NAME[M]}, 0\u20136 points`;
  const five = (v: Hand): boolean => v.len[M] === 5 && opensMajor(v);
  const stop: Call = raise === 'M' ? PASSED : bid(3, M);
  const [lo, hi, big] = raise === 'C' ? [12, 14, 18] : raise === 'D' ? [12, 12, 15] : [12, 14, 20];
  const total = raise !== 'M' ? 'at most 24' : 'at most 20';
  return {
    id: `after-${raise}-1${M}`,
    auction: [{ seat: 'S', call: bid(1, M) }, { seat: 'W', call: PASSED }, { seat: 'N', call: bid(3, strain), alert }, { seat: 'E', call: PASSED }],
    kinds: [
      kind('stop', 1, stop, (v) => five(v) && between(v.hcp, lo, hi),
        `Partner has ${raise === 'C' ? '7\u201310' : raise === 'D' ? '11\u201312' : '0\u20136'} points, so the two hands have ${total}. ${raise === 'M' ? 'Pass: partner was only getting in their way.' : `Stop in 3${S}.`}`),
      kind('game', 0.9, bid(4, M), (v) => five(v) && between(v.hcp, big, 21),
        `Partner has ${raise === 'C' ? '7\u201310' : raise === 'D' ? '11\u201312' : '0\u20136'} points and four trumps. ${raise === 'M' ? 'You are strong enough to try for game even opposite a weak hand.' : 'That is enough for game with your extra strength.'}`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return raise === 'M' ? 'Pass accepts that 3' + S + ' is high enough.' : `Pass would leave you playing in ${callText(bid(3, strain))}, and partner has not shown ${NAME[strain]}.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 3 ? `3${S} says you don't want to be in game.` : c.level === 4 ? `4${S} says the two hands have enough for game.` : null;
      return null;
    },
  };
}

/* --------------------------------------------------------------- the lessons */

export const TOPICS: Topic[] = [
  {
    id: 'michaels', name: 'Michaels', gist: 'Bid their suit to show two long suits at once',
    lesson: {
      lead: 'They open one of a suit, and you bid two of the same suit. You can\u2019t want to play in their suit, so the bid is free to mean something better: a hand with two five-card suits.',
      blocks: [
        { head: 'What it shows', calls: [
          ['(1♣) 2♣', 'Five or more hearts and five or more spades'],
          ['(1♦) 2♦', 'Five or more hearts and five or more spades'],
          ['(1♥) 2♥', 'Five or more spades, and five or more of a minor'],
          ['(1♠) 2♠', 'Five or more hearts, and five or more of a minor']],
        note: 'You need about 8 points or more, mostly in your two suits. ♠KQJ75 ♥AJ1064 is worth far more than the same points in short suits.' },
        { head: 'Partner\u2019s replies', calls: [
          ['Cheapest bid in your major', 'I prefer this suit. No strength promised'],
          ['Four of your major', 'To play'],
          ['2NT over 2♥ or 2♠', 'I don\u2019t fit your major. Which minor do you have?'],
          ['Pass', 'Never. The bid is forcing']],
        note: 'After 2NT, bid 3♣ or 3♦, whichever is your minor.' },
        { head: 'Easy to get wrong', points: [
          'Five cards in one major and four in the other is not enough. Overcall in the five-card suit.',
          'With a weak hand, let partner decide how high to go. You have already shown your hand.',
          'Partner is choosing between your suits, not showing one. A 2♠ reply can be made on three small spades and no points.'] },
      ],
      example: { cards: 'S:KQ1064 H:AJ983 D:7 C:52', auction: 'They open 1♦', call: '2♦', why: 'Five-five in the majors with 10 points, all in the long suits. If you overcall 1♠, the hearts may never be shown.' },
      version: 'Here Michaels can be made on any strength from about 8 points. Some partnerships leave out hands of about 12 to 15 points and overcall with those. Agree with your partner. The quiz doesn\u2019t ask about that range. The robots play the version taught here.',
      more: { text: 'Larry Cohen on Michaels', href: 'https://www.larryco.com/bridge-articles/michaels-cue-bid' },
    },
    spots: [...(['C', 'D', 'H', 'S'] as Suit[]).map((t) => overOpening(t, 'michaels')), ...(['C', 'D', 'H', 'S'] as Suit[]).map(answerMichaels), nameTheMinor('H'), nameTheMinor('S')],
  },
  {
    id: 'unusual', name: 'Unusual 2NT', gist: 'Jump to 2NT over their opening to show the two lowest unbid suits',
    lesson: {
      lead: 'A strong balanced hand can start with a double, so a jump to 2NT over their opening bid isn\u2019t needed as a natural bid. Instead it shows a two-suiter: five or more cards in each of the two lowest suits they haven\u2019t bid.',
      blocks: [
        { head: 'What it shows', calls: [
          ['(1♠) 2NT', 'Clubs and diamonds'],
          ['(1♥) 2NT', 'Clubs and diamonds'],
          ['(1♦) 2NT', 'Clubs and hearts'],
          ['(1♣) 2NT', 'Diamonds and hearts']],
        note: 'You need about 8 points or more, mostly in the two suits. Partner must choose at the three level, so be more careful when you are vulnerable.' },
        { head: 'Partner\u2019s replies', calls: [
          ['Three of either suit', 'I like this one better. No strength promised'],
          ['Four of a minor', 'A big fit for that suit'],
          ['4♥, when hearts is one of the suits', 'To play'],
          ['Pass', 'Only with a very unusual hand. 2NT isn\u2019t an offer to play there']] },
        { head: 'Easy to get wrong', points: [
          'After a 1♣ or 1♦ opening it doesn\u2019t show both minors. It shows hearts and the other minor.',
          'With 20 or 21 balanced points, don\u2019t bid 2NT. Double first, then bid notrump.',
          'When you are answering, choose the longer of partner\u2019s two suits, even if it is only two small cards.'] },
      ],
      example: { cards: 'S:4 H:83 D:KQJ95 C:AJ1072', auction: 'They open 1♠', call: '2NT', why: 'Five-five in the two lowest suits with 11 points, all of them in the long suits. If they go on to 4♠, partner may be able to bid 5♣ or 5♦ as a sacrifice.' },
      version: 'This is the usual version, and the robots play it. It goes together with Michaels: between them, most five-five hands have a bid. As with Michaels, some partnerships leave out hands of about 12 to 15 points.',
      more: { text: 'Karen Walker on Michaels and the unusual notrump', href: 'https://kwbridge.com/michaels.htm' },
    },
    spots: [...(['C', 'D', 'H', 'S'] as Suit[]).map((t) => overOpening(t, 'unusual')), ...(['C', 'D', 'H', 'S'] as Suit[]).map(answerUnusual)],
  },
  {
    id: 'jacoby', name: 'Jacoby 2NT', gist: 'A game-forcing raise of partner\u2019s major that asks about shortness',
    lesson: {
      lead: 'Partner opens 1♥ or 1♠, and you have four trumps and an opening hand. You will be in game. The question is whether there is a slam. 2NT agrees the suit, forces to game, and asks partner to describe the hand.',
      blocks: [
        { head: 'When to bid it', points: [
          'Partner opened 1♥ or 1♠ and the next player passed.',
          'You have four or more trumps and 13 or more points.',
          'You have no singleton or void. With one, and about 12 to 15 points, a splinter describes the hand better.'] },
        { head: 'Opener\u2019s replies, when hearts are trumps', calls: [
          ['3♣, 3♦ or 3♠', 'A singleton or void in the suit bid'],
          ['4♣ or 4♦', 'A good five-card suit there'],
          ['3♥', 'No short suit, 18 or more points'],
          ['3NT', 'No short suit, 15\u201317 points'],
          ['4♥', 'No short suit, a minimum']],
        note: 'When spades are trumps the pattern is the same: 3♠ is strongest and 4♠ is weakest.' },
        { head: 'Using the answer', points: [
          'If partner is short where you have small cards, your high cards are all working. Think about slam.',
          'If partner is short where you have the king and queen, those points are mostly wasted. Sign off in game.'] },
        { head: 'Easy to get wrong', points: [
          'Three-card support isn\u2019t enough. Bid a new suit first and raise next time.',
          'Opener\u2019s 3♥ is stronger than 4♥. The quickest way to game is the weakest.',
          'Opener\u2019s new suit at the three level is where opener is short, not long.'] },
      ],
      example: { cards: 'S:A5 H:KJ84 D:KQ73 C:Q92', auction: 'Partner opens 1♥', call: '2NT', why: 'Four hearts and 15 points. If partner shows a singleton club, only your ♣Q is wasted, and a slam is worth looking for.' },
      version: 'Point ranges for 3♥, 3NT and 4♥ vary a little between partnerships. At Bridge Break tables the robots use a simpler set of replies: they show strength only (3♥, 3NT or 4♥), never a short suit or a second suit.',
      more: { text: 'Larry Cohen on Jacoby 2NT', href: 'https://www.larryco.com/bridge-articles/jacoby-2nt' },
    },
    spots: [...(['H', 'S'] as Suit[]).map(jacobyResponse), ...(['H', 'S'] as Suit[]).map(jacobyRebid)],
  },
  {
    id: 'bergen', name: 'Bergen Raises', gist: 'Show four-card support for partner\u2019s major, and how strong you are',
    lesson: {
      lead: 'Partner opens 1♥ or 1♠, promising five, and you have four. Nine trumps together are usually safe at the three level, even with modest hands. Bergen raises go there at once, and tell partner how strong you are on the way.',
      blocks: [
        { head: 'What to bid when partner opens 1♠', calls: [
          ['3♣', 'Four spades, 7\u201310 points'],
          ['3♦', 'Four spades, 11\u201312 points. Invites game'],
          ['3♠', 'Four spades, 0\u20136 points. Meant to get in their way'],
          ['4♠', 'Five spades, a short suit and a weak hand'],
          ['2♠', 'Three spades, 6\u201310 points'],
          ['2NT', 'Four spades, 13 or more points (Jacoby 2NT)']],
        note: 'After 1♥ it is the same, with hearts as trumps. 3♣ and 3♦ say nothing about clubs or diamonds.' },
        { head: 'Opener\u2019s next bid', points: [
          'After 3♣, bid three of the major to stop. Bid game with about 18 or more, or less with a shapely hand.',
          'After 3♦, bid three of the major with a bare minimum. Bid game with about 14 or more.',
          'After three of the major, pass unless you are very strong.',
          'Never pass 3♣ or 3♦. Partner may have two small cards there.'] },
        { head: 'Easy to get wrong', points: [
          'Count trumps before points. With three, make a simple raise, however well the points fit.',
          'It is off when they come in. If the next player overcalls or doubles, 3♣ and 3♦ go back to being ordinary bids unless you have agreed otherwise.',
          'If you passed first, agree with partner whether Bergen still applies.'] },
      ],
      example: { cards: 'S:Q1074 H:83 D:KJ62 C:Q95', auction: 'Partner opens 1♠', call: '3♣', why: 'Four spades and 8 points. Partner learns about the ninth trump straight away, and the opponents have to start at the three level.' },
      version: 'Point ranges vary by a point or so. Some pairs play Reverse Bergen, with the meanings of 3♣ and 3♦ swapped, so check with your partner. The robots don\u2019t play Bergen raises: at a Bridge Break table, a robot won\u2019t understand them.',
      more: { text: 'Bergen raises on Wikipedia', href: 'https://en.wikipedia.org/wiki/Bergen_raises' },
    },
    spots: [...(['H', 'S'] as Suit[]).map(bergenResponse), ...(['H', 'S'] as Suit[]).flatMap((M) => (['C', 'D', 'M'] as const).map((r) => afterBergen(M, r)))],
  },
];
