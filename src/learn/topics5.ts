/** Nine common agreements more: see topics.ts for the rules the lessons keep to. */
import { SUIT_SYMBOLS, type Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import { ALL, NAME, between, flat, good, isBid, kind, longest, major, opensMajor, order, shortest, type Topic } from './hands';
import { DOUBLED, PASSED, bid, callText, sameCall, type Hand, type Kind, type Spot } from './quiz';

const MAJORS: Suit[] = ['S', 'H'];
const others = (...s: Suit[]): Suit[] => ALL.filter((x) => !s.includes(x));
const other = (M: Suit): Suit => (M === 'S' ? 'H' : 'S');
const one = (s: Suit): string => NAME[s].slice(0, -1);
type S4 = 'N' | 'E' | 'S' | 'W';
const P = (seat: S4): Spot['auction'][0] => ({ seat, call: PASSED });
const C = (seat: S4, call: Call, alert?: string): Spot['auction'][0] => ({ seat, call, ...(alert ? { alert } : {}) });
/** Losers among the first three cards of a suit, with only the top three honours as winners. */
const losers = (v: Hand, s: Suit): number => Math.max(0, Math.min(v.len[s], 3) - v.top(s, 3));
const ace = (v: Hand, s: Suit): boolean => v.top(s, 1) === 1;

/* ================================================== control-showing cue bids */

/** The side suits in the order they come after three of the major, with the cheapest bid in each. */
const climb = (M: Suit): [Suit, number][] => (M === 'S' ? [['C', 4], ['D', 4], ['H', 4]] : [['S', 3], ['C', 4], ['D', 4]]);
const STRONG = '18 or more points, no short suit';

function firstControl(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M]; const steps = climb(M);
  const hand = (v: Hand): boolean => between(v.len[M], 4, 5) && flat(v) && between(v.hcp, 13, 16) && longest(v) <= 5;
  return {
    id: `first-${M}`,
    auction: [C('N', bid(1, M)), P('E'), C('S', bid(2, 'N'), `Jacoby: four or more ${NAME[M]}, forcing to game`), P('W'), C('N', bid(3, M), STRONG), P('E')],
    kinds: [
      ...steps.map(([s, l], i) => kind(`show-${s}`, 1.5, bid(l, s), (v) => hand(v) && ace(v, s) && steps.slice(0, i).every(([x]) => !ace(v, x)),
        `${cap(NAME[M])} are agreed, so a new suit here is a control bid. You have the ${SUIT_SYMBOLS[s]}A, and it is your cheapest one.${i ? ` Going past ${steps.slice(0, i).map(([x]) => NAME[x]).join(' and ')} tells partner you have no first-round control there.` : ' You can show others later.'}`)),
      kind('none', 1.5, bid(4, M), (v) => hand(v) && steps.every(([s]) => !ace(v, s)),
        `You have no ace outside trumps, so there is no control to show. Going back to ${callText(bid(4, M))} says so.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Jacoby 2NT forced to game. You may not pass yet.';
      if (!isBid(c)) return null;
      const i = steps.findIndex(([s, l]) => sameCall(c, bid(l, s)));
      if (i >= 0) return `${callText(c)} shows the ace or a void in ${NAME[c.strain as Suit]}${i ? `, and none in ${steps.slice(0, i).map(([x]) => NAME[x]).join(' or ')}` : ''}.`;
      if (c.strain === M) return c.level === 4 ? `4${S} says you have no first-round control to show.` : null;
      if (c.strain === 'N') return c.level === 4 ? '4NT asks for aces or key cards. Showing a control first tells partner more, and costs nothing.' : 'You have agreed a suit, so notrump isn\u2019t the aim.';
      return null;
    },
  };
}
function cap(s: string): string { return s[0]!.toUpperCase() + s.slice(1); }

function secondControl(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  /* Partner shows the second step, and so denies the first. */
  const [[gap], [shown, l], [last]] = climb(M) as [[Suit, number], [Suit, number], [Suit, number]];
  const hand = (v: Hand): boolean => between(v.len[M], 5, 6) && opensMajor(v) && between(v.hcp, 18, 19);
  return {
    id: `second-${M}`,
    auction: [C('S', bid(1, M)), P('W'), C('N', bid(2, 'N'), `Jacoby: four or more ${NAME[M]}, forcing to game`), P('E'), C('S', bid(3, M), STRONG), P('W'),
      C('N', bid(l, shown), `Control: the ace or a void in ${NAME[shown]}`), P('E')],
    kinds: [
      kind('stop', 1.6, bid(4, M), (v) => hand(v) && v.len[gap] >= 2 && v.top(gap, 2) === 0,
        `Partner went past ${NAME[gap]}, so partner has no ace or void there. You have neither the ace nor the king, and they could take the first two ${NAME[gap]}. Stop in game, however strong you are.`),
      { ...kind('go', 1.4, bid(4, 'N'), (v) => hand(v) && ace(v, gap) && v.top(last, 2) >= 1,
        `Partner has no ${one(gap)} control, but you have the ace. No suit has two quick losers, so it is safe to go on. 4NT asks for aces, and showing a control of your own is just as good.`),
        also: (c, v) => isBid(c) && c.strain === last && c.level === 4 && ace(v, last) && !sameCall(c, bid(4, M)) },
    ],
    shows: (c) => {
      if (c.type === 'pass') return `Partner\u2019s ${callText(bid(l, shown))} showed a control. It isn\u2019t a suit to play in.`;
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 4 ? `4${S} gives up on a slam.` : null;
      if (c.level === 4 && c.strain === 'N') return '4NT is only useful once you know that no suit has two quick losers.';
      return c.strain === 'N' ? null : `${callText(c)} would show a control in ${NAME[c.strain]}, and keep the slam in sight.`;
    },
  };
}

const controls: Topic = {
  id: 'controls', name: 'Control-Showing Cue Bids', gist: 'With a suit agreed, bid new suits to show aces and voids on the way to a slam',
  lesson: {
    lead: 'You and partner have agreed a suit and have enough strength for a slam. One thing can still go wrong: the defenders may take the first two tricks in a suit. Blackwood tells you how many aces partner has, but not which ones. Control bids tell you where they are.',
    blocks: [
      { head: 'How they work', points: [
        'A major suit is agreed, and you are already in for game.',
        'A new suit shows first-round control there: the ace or a void. It isn\u2019t a suit to play in.',
        'Bid your cheapest control first. If you go past a suit, you don\u2019t have a control in it.',
        'Going back to the agreed suit says you have nothing more to show, or don\u2019t want a slam.'] },
      { head: 'After 1♠ 2NT 3♠, with spades agreed', calls: [['4♣', 'The ♣A or a void in clubs'], ['4♦', 'A diamond control, but no club control'], ['4♥', 'A heart control, but no control in clubs or diamonds'], ['4♠', 'No control to show']] },
      { head: 'Using what you hear', points: [
        'If partner goes past a suit and you have no ace or king there, stop. They can take two tricks at once.',
        'If every suit is covered, use Blackwood to check for aces, or bid the slam.'] },
      { head: 'Easy to get wrong', points: [
        'Taking a control bid for a real suit and passing it.',
        'Skipping your cheapest control because the suit looks weak. Partner will think you don\u2019t have it.',
        'Confusing these with other cue bids. Before a suit is agreed, a bid of the opponents\u2019 suit means something else.'] }],
    example: { cards: 'S:KJ84 H:A72 D:K6 C:QJ103', auction: 'Partner opens 1♠, you bid 2NT (Jacoby), and partner bids 3♠, showing a strong hand', call: '4♥', why: 'You have 14 points and one ace outside trumps, the ♥A. Going past 4♣ and 4♦ tells partner that you have no first-round control in either.' },
    version: 'This is the traditional version, where the first control bid shows the ace or a void. In the \u201cItalian\u201d style it can also be a king or a singleton, so agree which you play. The robots make and read control bids this way, but when they already know there are enough points for a slam, they go straight to Blackwood.',
    more: { text: 'Cornell bridge notes on control bids', href: 'https://pi.math.cornell.edu/~belk/control.htm' },
  },
  spots: [firstControl('S'), firstControl('H'), secondControl('S'), secondControl('H')],
};

/* ============================================================ takeout doubles */

function toDouble(t: Suit): Spot {
  const unbid = others(t); const Ms = unbid.filter(major);
  const cheap = (s: Suit): number => (order(s) > order(t) ? 1 : 2);
  return {
    id: `double-1${t}`, auction: [C('E', bid(1, t))],
    kinds: [
      kind('classic', 3, DOUBLED, (v) => v.len[t] <= 2 && unbid.every((s) => between(v.len[s], 3, 5)) && Ms.every((s) => v.len[s] === 4) && between(v.hcp, 12, v.len[t] === 2 ? 14 : 16),
        `Opening strength, short in their suit, and support for everything else. Double and let partner choose.`),
      ...Ms.map((M) => kind(`five-${M}`, 1.2, bid(cheap(M), M), (v) => v.len[M] === 5 && good(v, M) && v.top(M, 5) >= 3 && between(v.hcp, 12, 14) && v.len[t] <= 2 && others(M).every((s) => v.len[s] <= 4),
        `You could support the other suits too, but five good ${NAME[M]} come first. Overcall. If you double, partner will never expect five.`)),
      kind('shape', 1.8, PASSED, (v) => v.balanced && longest(v) === 4 && v.len[t] === 4 && between(v.hcp, 12, 14),
        `An opening hand, but with length in their suit and only moderate support for the others. Partner might choose a suit where you have two or three. Pass, and be happy to defend.`),
      ...Ms.map((M) => kind(`strong-${M}`, 0.8, DOUBLED, (v) => v.len[M] === 6 && between(v.hcp, 18, 20) && good(v, M) && others(M).every((s) => v.len[s] <= 3),
        `Too strong for a simple overcall, which stops at about 16 points. Double first and bid ${NAME[M]} next. That shows this hand.`)),
      kind('notrump', 1.4, bid(1, 'N'), (v) => v.balanced && longest(v) === 4 && v.len[t] >= 3 && v.stop(t) && v.top(t, 3) >= 1 && between(v.hcp, 15, 17),
        `Balanced, 15\u201318 points, and their suit stopped. 1NT says all of that in one bid.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass says you have no good way to come in. It doesn\u2019t deny points.';
      if (c.type === 'double') return `Double asks partner to choose a suit. It shows opening strength and support for the unbid suits, or a very strong hand.`;
      if (!isBid(c)) return null;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows a balanced 15\u201318 points with ${NAME[t]} stopped.` : c.level === 2 ? '2NT is the unusual notrump: the two lowest unbid suits.' : null;
      if (c.strain === t) return c.level === 2 ? `${callText(c)} is Michaels, a two-suited hand.` : null;
      return c.level === cheap(c.strain) ? `${callText(c)} shows five or more ${NAME[c.strain]} and up to about 16 points.` : c.level === cheap(c.strain) + 1 ? `${callText(c)} is a weak jump: a long suit and few points.` : null;
    },
  };
}

function answerDouble(t: Suit): Spot {
  const Ms = MAJORS.filter((s) => s !== t);
  const at = (s: Suit): number => (order(s) > order(t) ? 1 : 2);
  const only = (v: Hand, M: Suit): boolean => v.len[M] === 4 && longest(v) === 4 && Ms.every((x) => x === M || v.len[x] <= 3) && v.len[t] <= 3;
  return {
    id: `answer-1${t}`, auction: [C('W', bid(1, t)), C('N', DOUBLED, 'Takeout'), P('E')],
    kinds: Ms.flatMap((M) => [
      kind(`bust-${M}`, 1.4, bid(at(M), M), (v) => only(v, M) && between(v.hcp, 0, 3), `You have almost nothing, but you must bid. If you pass, they play in 1${SUIT_SYMBOLS[t]} doubled and make it easily. A bid at the cheapest level promises no points at all.`),
      kind(`weak-${M}`, 1, bid(at(M), M), (v) => only(v, M) && between(v.hcp, 5, 7), `Your best suit at the cheapest level. It shows 0\u20138 points.`),
      kind(`jump-${M}`, 1.4, bid(at(M) + 1, M), (v) => only(v, M) && between(v.hcp, 9, 10), `A cheap bid could be made with no points, so you have to jump to show 9\u201311. Four cards are enough, because partner asked for the suit.`),
      kind(`game-${M}`, 0.9, bid(4, M), (v) => v.len[M] === 5 && between(v.hcp, 12, 14) && others(M).every((s) => v.len[s] <= 4), `Partner has opening strength and support, and so do you. With five ${NAME[M]}, bid the game.`)])
      .concat([kind('notrump', 1.5, bid(1, 'N'), (v) => v.balanced && Ms.every((M) => v.len[M] <= 3) && v.stop(t) && v.top(t, 3) >= 1 && between(v.hcp, 7, 8) && longest(v) === 4, `No four-card major, but some points and their suit stopped. 1NT shows about 6\u201310.`)]),
    shows: (c) => {
      if (c.type === 'pass') return `Pass would turn the double into penalties. You need five strong ${NAME[t]} for that.`;
      if (!isBid(c)) return null;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows 6\u201310 points with ${NAME[t]} stopped.` : c.level === 2 ? `2NT shows 11\u201312 points with ${NAME[t]} stopped.` : `3NT is to play.`;
      if (c.strain === t) return 'A bid of their suit is strong, and asks partner to choose.';
      const l = at(c.strain);
      return c.level === l ? `${callText(c)} shows 0\u20138 points.` : c.level === l + 1 ? `${callText(c)} is a jump: 9\u201311 points.` : c.level === 4 ? `${callText(c)} is to play.` : null;
    },
  };
}

const takeout: Topic = {
  id: 'takeout', name: 'Takeout Doubles', gist: 'Double their opening to ask partner for a suit',
  lesson: {
    lead: 'They open one of a suit, and you have a good hand that is short in that suit. You would be happy with any of the other three as trumps. A double asks partner to choose. It isn\u2019t for penalties, and partner has to answer.',
    blocks: [
      { head: 'What you need', points: ['Opening strength, about 12 or more points.', 'Shortness in their suit: two cards at most.', 'Three or more cards in every unbid suit, and preferably four in an unbid major.', 'Or a very strong hand of 17 or more, whatever its shape.'] },
      { head: 'Partner\u2019s answers to a double of 1♦', calls: [['1♥ or 1♠', '0\u20138 points, the best suit'], ['1NT', '6\u201310 points, their suit stopped'], ['2♥ or 2♠', 'Four or more cards, 9\u201311 points'], ['4♥ or 4♠', 'Enough for game'], ['2♦', 'Strong. You choose the suit']] },
      { head: 'Easy to get wrong', points: [
        'Doubling just because you have an opening hand. With length in their suit, pass.',
        'Doubling with a good five-card major. Overcall.',
        'Passing partner\u2019s double because you have no points. That is when you must bid.',
        'Bidding cheaply with 10 points. Partner will think you may have none.'] }],
    example: { cards: 'S:KJ74 H:AQ83 D:5 C:K1062', auction: 'The player before you opens 1♦', call: 'Double', why: 'You have 13 points, one diamond, and four cards in each of the other suits. This is the perfect shape.' },
    version: 'This is standard. The robots play it too, except that they may pass a very strong hand that has a singleton in an unbid suit. Opinions differ on how perfect the shape must be, so the quiz keeps to clear hands.',
    more: { text: 'ACBL on answering a takeout double', href: 'https://acbl.org/?p=4653' },
  },
  spots: [...ALL.map(toDouble), answerDouble('D'), answerDouble('H'), answerDouble('C')],
};

/* ================================================================= overcalls */

function toOvercall(t: Suit): Spot {
  const above = others(t).filter((s) => order(s) > order(t) && major(s));
  const below = others(t).filter((s) => order(s) < order(t));
  const quiet = (v: Hand, s: Suit): boolean => others(s).every((x) => v.len[x] <= 3) && v.len[t] >= 2;
  const suit: Suit = above[0] ?? (below[0] as Suit);
  return {
    id: `over-1${t}`, auction: [C('E', bid(1, t))],
    kinds: [
      ...above.map((s) => kind(`one-${s}`, 1.7, bid(1, s), (v) => v.len[s] === 5 && good(v, s) && between(v.hcp, 9, 14) && quiet(v, s), `Five good ${NAME[s]} and enough points to compete. If you end up defending, partner knows what to lead.`)),
      ...above.map((s) => kind(`jump-${s}`, 1.2, bid(2, s), (v) => v.len[s] === 6 && good(v, s) && v.top(s, 5) >= 3 && between(v.hcp, 6, 7) && quiet(v, s), `A good six-card suit and a weak hand. Jump, just as you would open a weak two. It takes away their room.`)),
      ...below.map((s) => kind(`two-${s}`, 1.2, bid(2, s), (v) => v.len[s] === 6 && good(v, s) && between(v.hcp, 12, 15) && quiet(v, s), `At the two level you need more: a good suit, usually six cards, and about an opening hand. You have both.`)),
      kind('poor', 1.8, PASSED, (v) => v.len[suit] === 5 && v.top(suit, 5) <= 1 && v.top(suit, 3) === 0 && v.balanced && between(v.hcp, 7, 9) && v.len[t] >= 3, `Five ${NAME[suit]}, but a poor suit and no great strength. An overcall tells partner to lead the suit, and you don\u2019t want that. Pass.`),
      ...below.filter((s) => s !== suit).slice(0, 1).map((s) => kind(`thin-${s}`, 1.2, PASSED, (v) => v.len[s] === 5 && v.balanced && between(v.hcp, 9, 11) && v.top(s, 5) <= 2 && v.len[t] >= 3, `This would have to be at the two level, and a five-card suit with moderate strength isn\u2019t enough for that. Pass.`)),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass says you have no good suit to show.';
      if (c.type === 'double') return `Double is for takeout: support for all the unbid suits.`;
      if (!isBid(c)) return null;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows a balanced 15\u201318 points with ${NAME[t]} stopped.` : null;
      if (c.strain === t) return `${callText(c)} is Michaels, a two-suited hand.`;
      const l = order(c.strain) > order(t) ? 1 : 2;
      return c.level === l ? (l === 1 ? `${callText(c)} shows a good five-card suit and about 8\u201316 points.` : `${callText(c)} shows a good suit, usually six cards, and about 11\u201316 points.`) : c.level === l + 1 ? `${callText(c)} is a weak jump: a long suit and about 5\u201310 points.` : null;
    },
  };
}

function advance(t: Suit, M: Suit): Spot {
  const S = SUIT_SYMBOLS[M]; const cue = bid(2, t);
  return {
    id: `advance-1${t}-1${M}`, auction: [C('W', bid(1, t)), C('N', bid(1, M)), P('E')],
    kinds: [
      kind('raise', 1.6, bid(2, M), (v) => v.len[M] === 3 && between(v.hcp, 7, 9) && longest(v) <= 5, `Partner has five, so three is plenty. Raise with 6\u201310 points. It makes life harder for them.`),
      kind('cue', 1.8, cue, (v) => between(v.len[M], 3, 4) && between(v.hcp, 12, 14) && longest(v) <= 5, `Support and a good hand. A bid of their suit shows it: ${callText(cue)} says \u201cI have a real raise, not just a competitive one.\u201d Partner will go back to 2${S} with a minimum.`),
      kind('barrage', 1.4, bid(3, M), (v) => v.len[M] === 4 && between(v.hcp, 2, 5) && shortest(v) <= 2 && longest(v) <= 5, `Four trumps and a weak hand. Jump to three. You have nine trumps between you, and they now have to guess at the three level.`),
      kind('pass', 1.4, PASSED, (v) => v.len[M] <= 2 && between(v.hcp, 3, 6) && longest(v) === 4, `No fit and few points. An overcall isn\u2019t forcing, so you can pass.`),
      kind('notrump', 1.2, bid(1, 'N'), (v) => v.len[M] === 2 && v.balanced && v.stop(t) && v.top(t, 3) >= 1 && between(v.hcp, 9, 11) && longest(v) === 4, `No fit, but some strength and their suit stopped. 1NT shows about 8\u201311 points here, more than after an opening bid.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows no fit and fewer than about 8 points.';
      if (!isBid(c)) return null;
      if (sameCall(c, cue)) return `${callText(c)} shows support for ${NAME[M]} and 11 or more points.`;
      if (c.strain === M) return c.level === 2 ? `2${S} shows support and 6\u201310 points.` : c.level === 3 ? `3${S} is a weak jump: four trumps and few points.` : c.level === 4 ? `4${S} is to play.` : null;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows 8\u201311 points with ${NAME[t]} stopped.` : c.level === 2 ? `2NT shows 12\u201314 points with ${NAME[t]} stopped.` : null;
      return `${callText(c)} shows your own good suit, five cards or more.`;
    },
  };
}

const overcalls: Topic = {
  id: 'overcalls', name: 'Overcalls', gist: 'Come in over their opening with a good suit, and know how partner answers',
  lesson: {
    lead: 'An overcall can win the auction, push them too high, or tell partner what to lead. All three work best when your suit is good. So look at the suit first and the points second.',
    blocks: [
      { head: 'What it shows', calls: [['At the one level', 'A good five-card suit, about 8\u201316 points'], ['At the two level', 'A good suit, usually six cards, about 11\u201316 points'], ['A jump', 'A long suit and a weak hand']],
        note: 'With more than about 16 points, double first and bid your suit next.' },
      { head: 'When partner overcalls 1♠ over 1♦', calls: [['2♠', 'Support, 6\u201310 points'], ['2♦ (their suit)', 'Support, 11 or more points'], ['3♠', 'Four trumps and a weak hand'], ['1NT', '8\u201311 points, their suit stopped'], ['Pass', 'No fit, not much strength']] },
      { head: 'Easy to get wrong', points: [
        'Overcalling on a poor suit because you have the points.',
        'Counting on partner for an opening hand. An overcall can be made with 9 points.',
        'Raising quietly with a strong hand. Bid their suit instead.'] }],
    example: { cards: 'S:AQJ93 H:74 D:K82 C:1063', auction: 'The player before you opens 1♦', call: '1♠', why: 'Five good spades and 10 points. If they win the auction, a spade lead is what you want.' },
    version: 'Styles differ, mostly on how light an overcall may be. The robots play the version taught here, including the bid of their suit as a good raise.',
    more: { text: 'Georgia Tech Bridge Club on overcalls', href: 'https://bridgeclub.gtorg.gatech.edu/SAYJ/Defense/SuitOC.php' },
  },
  spots: [...ALL.map(toOvercall), advance('D', 'S'), advance('C', 'H'), advance('H', 'S')],
};

/* ================================================================ strong 2♣ */

const openStrong: Spot = {
  id: 'open', auction: [],
  kinds: [
    kind('balanced', 2, bid(2, 'C'), (v) => v.balanced && between(v.hcp, 22, 24), 'Balanced, and too strong for 2NT. Open 2♣ and bid 2NT next, to show 22\u201324.'),
    ...MAJORS.map((M) => kind(`suit-${M}`, 1.2, bid(2, 'C'), (v) => between(v.len[M], 5, 6) && !v.balanced && between(v.hcp, 22, 25) && good(v, M) && others(M).every((s) => v.len[s] <= 4), `A hand this strong could make game opposite almost nothing. If you open 1${SUIT_SYMBOLS[M]}, partner may pass. Start with 2♣ and show your ${NAME[M]} next.`)),
    kind('twonotrump', 1.8, bid(2, 'N'), (v) => v.balanced && between(v.hcp, 20, 21), 'Balanced with 20\u201321 points: open 2NT. It tells partner nearly everything at once.'),
    ...MAJORS.map((M) => kind(`one-${M}`, 1.2, bid(1, M), (v) => v.len[M] === 5 && !v.balanced && between(v.hcp, 17, 19) && others(M).every((s) => v.len[s] <= 4), `A strong hand, but not enough for 2♣. If partner can\u2019t find a reply to 1${SUIT_SYMBOLS[M]}, you haven\u2019t missed a game.`)),
  ],
  shows: (c) => {
    if (c.type === 'pass') return 'Pass shows fewer than about 12 points.';
    if (!isBid(c)) return null;
    if (c.strain === 'N') return c.level === 1 ? '1NT shows a balanced 15\u201317 points.' : c.level === 2 ? '2NT shows a balanced 20\u201321 points.' : null;
    if (c.level === 1) return `${callText(c)} shows 12\u201321 points, and partner may pass with a weak hand.`;
    return sameCall(c, bid(2, 'C')) ? '2♣ shows 22 or more points, or a hand almost sure of game. It says nothing about clubs.' : c.level === 2 ? `${callText(c)} is a weak two.` : `${callText(c)} is a preempt.`;
  },
};

const answerStrong: Spot = {
  id: 'answer', auction: [C('N', bid(2, 'C'), 'Strong: 22 or more points'), P('E')],
  kinds: [
    kind('bust', 2, bid(2, 'D'), (v) => between(v.hcp, 0, 3), 'You have nothing, but you may not pass: partner may have no clubs at all. 2♦ is the waiting answer.'),
    kind('waiting', 1.6, bid(2, 'D'), (v) => between(v.hcp, 4, 7), 'Wait with 2♦ and let partner describe the hand. You will show what you have later.'),
    ...MAJORS.map((M) => kind(`positive-${M}`, 1.2, bid(2, M), (v) => v.len[M] === 5 && good(v, M) && between(v.hcp, 8, 11) && others(M).every((s) => v.len[s] <= 4), `A good five-card suit and 8 or more points. This is the hand for a positive answer, and a slam is likely.`)),
  ],
  shows: (c) => c.type === 'pass' ? '2♣ is forcing. Partner may have a huge hand in another suit.' : !isBid(c) ? null
    : sameCall(c, bid(2, 'D')) ? '2♦ is waiting. It says nothing about diamonds, and doesn\u2019t have to be weak.' : c.strain === 'N' ? '2NT shows 8 or more points and a balanced hand.' : c.level <= 3 ? `${callText(c)} shows a good suit of five or more cards and 8 or more points.` : null,
};

const rebidStrong: Spot = {
  id: 'rebid', auction: [C('S', bid(2, 'C'), 'Strong: 22 or more points'), P('W'), C('N', bid(2, 'D'), 'Waiting'), P('E')],
  kinds: [
    kind('notrump', 1.4, bid(2, 'N'), (v) => v.balanced && between(v.hcp, 22, 24) && longest(v) === 4, 'Balanced with 22\u201324. 2NT shows it, and partner can use Stayman and transfers as over any notrump opening.'),
    ...MAJORS.map((M) => kind(`suit-${M}`, 1, bid(2, M), (v) => between(v.len[M], 5, 6) && !v.balanced && between(v.hcp, 22, 25) && others(M).every((s) => v.len[s] <= 4), `Now show your real suit. Partner knows you are strong, so there is no need to jump.`)),
    ...(['C', 'D'] as Suit[]).map((m) => kind(`minor-${m}`, 0.7, bid(3, m), (v) => v.len[m] === 6 && between(v.hcp, 22, 25) && others(m).every((s) => v.len[s] <= 3), `Your suit is ${NAME[m]}, so you have to show it at the three level.`)),
  ],
  shows: (c) => c.type === 'pass' ? '2♦ was only waiting. Partner may have no diamonds.' : !isBid(c) ? null
    : c.strain === 'N' ? (c.level === 2 ? '2NT shows a balanced 22\u201324 points.' : c.level === 3 ? '3NT shows a balanced 25\u201327 points.' : null) : `${callText(c)} shows a long suit and is forcing.`,
};

const afterTwoNT: Spot = {
  id: 'after-nt', auction: [C('N', bid(2, 'C'), 'Strong: 22 or more points'), P('E'), C('S', bid(2, 'D'), 'Waiting'), P('W'), C('N', bid(2, 'N'), '22\u201324 points, balanced'), P('E')],
  kinds: [
    kind('pass', 1.2, PASSED, (v) => v.balanced && MAJORS.every((M) => v.len[M] <= 3) && v.hcp <= 1, 'This is the one time you may stop short of game after 2♣. Partner has at most 24 and you have almost nothing.'),
    kind('game', 1.4, bid(3, 'N'), (v) => v.balanced && MAJORS.every((M) => v.len[M] <= 3) && between(v.hcp, 4, 7), 'Partner has at least 22, so even a few points are enough. Bid 3NT.'),
  ],
  shows: (c) => c.type === 'pass' ? 'Pass shows a hand with almost no points.' : !isBid(c) ? null : c.strain === 'N' ? (c.level === 3 ? '3NT is to play.' : 'That is a try for slam.') : c.level === 3 && c.strain === 'C' ? '3♣ is Stayman: it asks for a four-card major.' : c.level === 3 && (c.strain === 'D' || c.strain === 'H') ? `${callText(c)} is a transfer.` : null,
};

const strongClub: Topic = {
  id: 'strongclub', name: 'Strong 2♣', gist: 'Open 2♣ with a hand too good for anything else',
  lesson: {
    lead: 'Now and then you pick up a hand that can make game by itself. Open it at the one level, and partner may pass. So one opening is reserved for these hands: 2♣. It is artificial, says nothing about clubs, and partner must answer.',
    blocks: [
      { head: 'When to open 2♣', points: ['Any hand with 22 or more points.', 'A little less, if you can nearly make game in your own hand.', 'With a balanced 20 or 21, open 2NT instead.'] },
      { head: 'Partner\u2019s answers', calls: [['2♦', 'Waiting. Nearly every hand starts with this'], ['2♥ or 2♠', 'A good five-card suit and 8 or more points'], ['2NT', '8 or more points, balanced']] },
      { head: 'Your next bid after 2♦', calls: [['2NT', '22\u201324, balanced'], ['A suit', 'Natural and forcing'], ['3NT', '25\u201327, balanced']] },
      { head: 'Easy to get wrong', points: [
        'Passing 2♣ with a hopeless hand. Partner may have a singleton club.',
        'Passing below game. After 2♣ you may stop only when opener has rebid 2NT.',
        'Opening 2♣ with 19 points and a good suit. Open one: if partner can\u2019t answer, you belong there.'] }],
    example: { cards: 'S:AKQJ5 H:AK4 D:KQ64 C:A', auction: 'You are the dealer', call: '2♣', why: 'You have 26 points and almost enough tricks for game on your own. After partner\u2019s 2♦, bid 2♠.' },
    version: 'Partnerships differ on what the negative answers are, and some use 2♥ to show a hopeless hand. The robots play the version taught here, with 2♦ as waiting.',
    more: { text: 'Larry Cohen on the 2♣ opening', href: 'https://www.larryco.com/bridge-articles/two-club-opening' },
  },
  spots: [openStrong, answerStrong, rebidStrong, afterTwoNT],
};

/* ======================================================= help-suit game tries */

function tryGame(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M]; const side = others(M);
  const at = (s: Suit): number => (order(s) > order(M) ? 2 : 3);
  return {
    id: `try-${M}`, auction: [C('S', bid(1, M)), P('W'), C('N', bid(2, M)), P('E')],
    kinds: [
      ...side.map((s) => kind(`help-${s}`, 1.8, bid(at(s), s), (v) => v.len[M] === 5 && between(v.hcp, 16, 17) && !v.balanced && shortest(v) >= 1 && others(M).every((x) => v.len[x] <= 4) && between(v.len[s], 3, 4) && v.top(s, 3) === 0 && others(M, s).every((x) => v.len[x] <= 2 || v.top(x, 3) >= 2),
        `You are on the edge of game, and ${NAME[s]} are your problem. ${callText(bid(at(s), s))} asks partner for help there. Partner bids game with a high card or shortness in ${NAME[s]}, and otherwise stops in 3${S}.`)),
      kind('pass', 1.8, PASSED, (v) => v.len[M] === 5 && v.balanced && between(v.hcp, 12, 14), 'A minimum opening opposite 6\u201310 points. There is no game, so there is nothing to ask. Pass.'),
      kind('game', 1.4, bid(4, M), (v) => v.len[M] === 6 && shortest(v) <= 1 && v.hcp === 18, 'You are strong enough for game whatever partner has. Don\u2019t ask a question when you already know the answer.'),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass gives up on game.';
      if (!isBid(c)) return null;
      if (c.strain === M) return c.level === 3 ? `3${S} is a general invitation. It doesn\u2019t tell partner which high cards you need.` : c.level === 4 ? `4${S} is to play.` : null;
      if (c.strain === 'N') return 'You have found your fit, so notrump isn\u2019t the aim.';
      return sameCall(c, bid(at(c.strain), c.strain)) ? `${callText(c)} is a game try, and asks for help in ${NAME[c.strain]}.` : null;
    },
  };
}

function answerTry(M: Suit, s: Suit): Spot {
  const S = SUIT_SYMBOLS[M]; const l = order(s) > order(M) ? 2 : 3;
  return {
    id: `answer-${M}-${s}`, auction: [C('N', bid(1, M)), P('E'), C('S', bid(2, M)), P('W'), C('N', bid(l, s), `Game try: asks for help in ${NAME[s]}`), P('E')],
    kinds: [
      kind('yes', 1, bid(4, M), (v) => v.len[M] === 3 && between(v.hcp, 8, 9) && losers(v, s) <= 1 && v.len[s] <= 4 && longest(v) <= 5, `Partner needs help in ${NAME[s]}, and you have it: at most one loser there. Bid the game.`),
      kind('no', 1, bid(3, M), (v) => v.len[M] === 3 && between(v.hcp, 5, 6) && losers(v, s) === 3 && flat(v) && longest(v) <= 5, `Three or more small ${NAME[s]} are the worst thing you could have, and you are minimum too. Sign off.`),
    ],
    shows: (c) => c.type === 'pass' ? `Partner\u2019s ${callText(bid(l, s))} is forcing. ${cap(NAME[M])} are trumps.` : isBid(c) && c.strain === M ? (c.level === 3 ? `3${S} says you can\u2019t help in ${NAME[s]}.` : `4${S} accepts: help in ${NAME[s]}, or a maximum.`) : `${cap(NAME[M])} are agreed. Partner wants to know only one thing: game or not.`,
  };
}

const gameTries: Topic = {
  id: 'gametries', name: 'Help-Suit Game Tries', gist: 'After a raise, bid the suit where you need help to make game',
  lesson: {
    lead: 'You open 1♠, partner raises to 2♠, and you have 16 or 17 points. Is there a game? It depends less on how many points partner has than on where they are. A help-suit try asks the right question: can you help me in this suit?',
    blocks: [
      { head: 'Making a try', points: ['Bid a new suit after the raise. It is forcing, and doesn\u2019t suggest a new trump suit.', 'Choose a side suit of three or four cards with two or three losers.', 'With about 16\u201318 points, try. With less, pass. With more, bid game.'] },
      { head: 'Partner\u2019s answer', calls: [['Four of the major', 'I can help: a high card, a singleton or a void there. Or I have a maximum'], ['Three of the major', 'I can\u2019t help']] },
      { head: 'What counts as help', points: ['A king or ace in a short holding, such as Kx.', 'Two high cards, such as KQx.', 'A singleton or void, with trumps to ruff.', 'Three small cards are no help at all.'] },
      { head: 'Easy to get wrong', points: ['Asking in a strong suit. Ask where you are weak.', 'Passing the new suit. It is a question.', 'Asking when you would bid game whatever the answer.'] }],
    example: { cards: 'S:AKJ85 H:A6 D:9743 C:AJ', auction: 'You open 1♠ and partner raises to 2♠', call: '3♦', why: 'You have 17 points, but the diamonds are full of losers. With the ♦K and another, or a singleton, partner bids game.' },
    version: 'Some pairs play short-suit tries instead, where the new suit shows a singleton, so agree which you use. The robots play help-suit tries.',
    more: { text: 'BridgeBum on help-suit game tries', href: 'https://bridgebum.com/help_suit_game_try.php' },
  },
  spots: [tryGame('S'), tryGame('H'), answerTry('S', 'D'), answerTry('S', 'C'), answerTry('H', 'S'), answerTry('H', 'D')],
};

/* ======================================================= fourth suit forcing */

function fourth(x: Suit, y: Suit, z: Suit): Spot {
  const w = others(x, y, z)[0] as Suit;
  const zl = order(z) > order(y) && order(z) > order(x) && y !== 'S' ? 1 : 2;
  const wl = order(w) > order(z) ? zl : zl + 1;
  const W = bid(wl, w);
  const plain = (v: Hand): boolean => v.len[z] <= 3 && v.len[x] <= (major(x) ? 2 : 3);
  /* With four of each major the first answer would have been one heart. */
  const firstMajor = (v: Hand): boolean => y !== 'S' || v.len.H <= 3;
  const kinds: Kind[] = [
    kind('ask', 2.4, W, (v) => v.len[y] === 5 && plain(v) && v.len[w] <= 4 && !v.stop(w) && between(v.hcp, 13, 15),
      `Enough for game, but which one? You have no stopper in ${NAME[w]} for notrump and no sure fit. ${callText(W)}, the fourth suit, asks partner to say more. It says nothing about your ${NAME[w]}.`),
    kind('game', 1.6, bid(3, 'N'), (v) => v.len[y] === 4 && firstMajor(v) && plain(v) && v.balanced && v.stop(w) && v.top(w, 3) >= 1 && between(v.hcp, 13, 14), `You have ${NAME[w]} stopped and no fit, so you know where you are going. Bid 3NT, and don\u2019t ask.`),
    kind('invite', 1.4, bid(2, 'N'), (v) => v.len[y] === 4 && firstMajor(v) && plain(v) && v.balanced && v.stop(w) && v.top(w, 3) >= 1 && v.hcp === 11, `${cap(NAME[w])} stopped, no fit, and 11 points: invite with 2NT.`),
  ];
  if (major(z)) kinds.push(kind('fit', 1.4, bid(4, z), (v) => v.len[z] === 4 && between(v.len[y], 4, 5) && v.len[x] <= 3 && between(v.hcp, 13, 14) && flat(v), `Partner bid ${NAME[z]} and you have four. That is your fit, so bid the game.`));
  return {
    id: `fourth-${x}${y}${z}`, auction: [C('N', bid(1, x)), P('E'), C('S', bid(1, y)), P('W'), C('N', bid(zl, z)), P('E')], kinds,
    shows: (c) => {
      if (c.type === 'pass') return 'Pass gives up on game.';
      if (!isBid(c)) return null;
      if (sameCall(c, W)) return `${callText(c)} is fourth suit forcing. It asks partner to describe the hand further.`;
      if (c.strain === 'N') return c.level === 1 ? `1NT shows 6\u201310 points with ${NAME[w]} stopped.` : c.level === 2 ? `2NT invites game with ${NAME[w]} stopped.` : c.level === 3 ? `3NT is to play, with ${NAME[w]} stopped.` : null;
      if (c.strain === z) return `${callText(c)} shows four ${NAME[z]}.`;
      if (c.strain === x) return `${callText(c)} goes back to partner\u2019s first suit.`;
      if (c.strain === y) return `${callText(c)} shows long ${NAME[y]}, and partner may pass.`;
      return null;
    },
  };
}

const answerFourth: Spot = {
  id: 'answer', auction: [C('S', bid(1, 'D')), P('W'), C('N', bid(1, 'H')), P('E'), C('S', bid(1, 'S')), P('W'), C('N', bid(2, 'C'), 'Fourth suit forcing: asks you to say more'), P('E')],
  kinds: [
    kind('three', 1.4, bid(2, 'H'), (v) => v.len.S === 4 && between(v.len.D, 4, 5) && v.len.H === 3 && between(v.hcp, 12, 14), 'The first thing partner wants to know is whether you have three hearts. You do, so show them.'),
    kind('stopper', 1.4, bid(2, 'N'), (v) => v.len.S === 4 && between(v.len.D, 4, 5) && v.len.H <= 2 && v.stop('C') && v.top('C', 3) >= 1 && between(v.hcp, 12, 14), 'You don\u2019t have three hearts, but you have clubs stopped. That is the next thing to show.'),
    kind('neither', 1, bid(2, 'D'), (v) => v.len.S === 4 && v.len.D >= 6 && v.len.H <= 2 && !v.stop('C') && between(v.hcp, 12, 14), 'No third heart and no club stopper. Rebid your long diamonds.'),
  ],
  shows: (c) => c.type === 'pass' ? 'Partner\u2019s 2♣ asked a question. It isn\u2019t a club suit, so you may not pass.' : !isBid(c) ? null
    : c.strain === 'H' ? `${callText(c)} shows three hearts.` : c.strain === 'N' ? `${callText(c)} shows clubs stopped, and fewer than three hearts.` : c.strain === 'D' ? `${callText(c)} shows long diamonds, no third heart and no club stopper.` : c.strain === 'S' ? `${callText(c)} shows five spades.` : c.strain === 'C' ? `${callText(c)} raises an artificial bid.` : null,
};

const fourthSuit: Topic = {
  id: 'fourthsuit', name: 'Fourth Suit Forcing', gist: 'When three suits have been bid, the fourth asks partner to say more',
  lesson: {
    lead: 'You and partner have bid three suits, you have enough for game, and you don\u2019t know which game. If you had the fourth suit yourself you would bid notrump, so a bid of that suit is free for another use. It asks partner: tell me more.',
    blocks: [
      { head: 'When to use it', points: ['Opener has bid two suits and you have bid one.', 'You have about 13 or more points.', 'You have no clear bid: no known fit, and no stopper in the fourth suit.'] },
      { head: 'Opener\u2019s answers, in order', calls: [['Your major', 'Three-card support'], ['Notrump', 'A stopper in the fourth suit'], ['The first suit again', 'Extra length there'], ['The second suit again', 'Five cards there']] },
      { head: 'Easy to get wrong', points: ['Using it when you already know what to do. With a stopper, bid notrump. With a fit, raise.', 'Taking it as a real suit. It says nothing about the cards you hold there.', 'Passing it.'] }],
    example: { cards: 'S:A6 H:KQ1074 D:KQ3 C:642', auction: 'Partner opens 1♦, you bid 1♥, and partner bids 1♠', call: '2♣', why: 'Enough for game with 14 points, but no club stopper. If partner has three hearts, 4♥ is best, and if partner can help in clubs, 3NT will be fine.' },
    version: 'Most pairs play it as forcing to game, and some as forcing for one round only. The robots play one round. The quiz uses hands with 13 or more points, where both agree.',
    more: { text: 'Larry Cohen on fourth suit forcing', href: 'https://www.larryco.com/bridge-articles/fourth-suit-forcing?p=true' },
  },
  spots: [fourth('D', 'H', 'S'), fourth('D', 'S', 'C'), fourth('H', 'S', 'C'), fourth('C', 'H', 'S'), answerFourth],
};

/* ========================================================= new minor forcing */

function newMinor(x: Suit, M: Suit): Spot {
  const n: Suit = x === 'C' ? 'D' : 'C'; const N2 = bid(2, n); const S = SUIT_SYMBOLS[M];
  const base = (v: Hand): boolean => v.len[other(M)] <= 3;
  return {
    id: `nmf-1${x}-1${M}`, auction: [C('N', bid(1, x)), P('E'), C('S', bid(1, M)), P('W'), C('N', bid(1, 'N'), '12\u201314 points, balanced'), P('E')],
    kinds: [
      kind('ask', 2.6, N2, (v) => base(v) && v.len[M] === 5 && between(v.hcp, 12, 15) && others(M).every((s) => v.len[s] <= 4),
        `You have five ${NAME[M]} and enough for game. Does partner have three? ${callText(N2)}, the minor nobody has bid, asks. It says nothing about ${NAME[n]}.`),
      kind('weak', 1.6, bid(2, M), (v) => base(v) && v.len[M] === 5 && between(v.hcp, 6, 8) && shortest(v) === 1 && others(M).every((s) => v.len[s] <= 4), `Five ${NAME[M]}, a singleton and a weak hand. 2${S} is to play. Asking would promise at least 11 points.`),
      kind('game', 1.4, bid(3, 'N'), (v) => base(v) && v.len[M] === 4 && v.balanced && between(v.hcp, 13, 15) && longest(v) === 4, `Only four ${NAME[M]}, and partner didn\u2019t raise, so there is no fit to look for. Bid 3NT.`),
      kind('invite', 1.4, bid(2, 'N'), (v) => base(v) && v.len[M] === 4 && v.balanced && v.hcp === 11 && longest(v) === 4, `No fit to look for, and 11 points opposite 12\u201314. Invite with 2NT.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows a weak hand, happy in 1NT.';
      if (!isBid(c)) return null;
      if (sameCall(c, N2)) return `${callText(c)} is new minor forcing: 11 or more points, usually with five ${NAME[M]}.`;
      if (c.strain === M) return c.level === 2 ? `2${S} is weak and to play.` : c.level === 3 ? `3${S} shows six ${NAME[M]} and invites game.` : `${callText(c)} is to play, with six ${NAME[M]}.`;
      if (c.strain === 'N') return c.level === 2 ? '2NT invites game.' : c.level === 3 ? '3NT is to play.' : null;
      return `${callText(c)} goes in a different direction.`;
    },
  };
}

function answerNew(x: Suit, M: Suit): Spot {
  const n: Suit = x === 'C' ? 'D' : 'C'; const S = SUIT_SYMBOLS[M];
  const base = (v: Hand): boolean => v.balanced && between(v.hcp, 12, 13) && v.len[x] >= 4 && v.len[n] <= v.len[x] && v.len.S <= 4 && v.len.H <= 4;
  const kinds: Kind[] = [
    kind('three', 1.4, bid(2, M), (v) => base(v) && v.len[M] === 3 && v.len[other(M)] <= 3, `Yes: you have three ${NAME[M]}. 2${S} shows them, with a minimum.`),
    kind('no', 1.2, bid(2, 'N'), (v) => base(v) && v.len[M] === 2 && v.len[other(M)] <= 3, `You have only two ${NAME[M]}${M === 'S' ? ' and fewer than four hearts' : ''}, and a minimum. 2NT says there is no fit.`),
  ];
  if (M === 'S') kinds.push(kind('hearts', 1.2, bid(2, 'H'), (v) => base(v) && v.len.H === 4 && v.len.S === 2, 'Four hearts are worth showing: partner may have four as well as five spades. It also says you don\u2019t have three spades.'));
  return {
    id: `nmf-answer-1${x}`, auction: [C('S', bid(1, x)), P('W'), C('N', bid(1, M)), P('E'), C('S', bid(1, 'N')), P('W'), C('N', bid(2, n), 'New minor forcing: asks about the majors'), P('E')], kinds,
    shows: (c) => c.type === 'pass' ? `${callText(bid(2, n))} is a question, and says nothing about ${NAME[n]}. You must answer.` : !isBid(c) ? null
      : c.strain === M ? (c.level === 2 ? `2${S} shows three ${NAME[M]} and a minimum.` : `${callText(c)} shows three ${NAME[M]} and a maximum.`) : c.strain === 'N' ? `${callText(c)} denies three ${NAME[M]}.`
      : M === 'S' && sameCall(c, bid(2, 'H')) ? '2♥ shows four hearts.' : `Partner asked about the majors.`,
  };
}

const newMinorForcing: Topic = {
  id: 'newminor', name: 'New Minor Forcing', gist: 'After opener rebids 1NT, bid the other minor to look for a major fit',
  lesson: {
    lead: 'Partner opens 1♦, you bid 1♠ with five of them, and partner rebids 1NT. Partner may well have three spades, but had no room to say so. With enough strength for game you want to ask. A bid of the minor nobody has mentioned does that.',
    blocks: [
      { head: 'The question', calls: [['1♦ 1♠ 1NT 2♣', 'New minor forcing'], ['1♣ 1♥ 1NT 2♦', 'New minor forcing']], note: 'You need about 11 or more points. It says nothing about the minor you bid.' },
      { head: 'Opener\u2019s answers to 1♦ 1♠ 1NT 2♣', calls: [['2♠', 'Three spades, a minimum'], ['2♥', 'Four hearts'], ['2NT', 'Neither, a minimum'], ['A jump', 'The same, with a maximum']] },
      { head: 'What the other bids mean', points: ['Two of your own major is weak and to play.', 'Three of your own major shows six cards and invites game.', '2NT and 3NT are natural, usually with only four in the major.'] },
      { head: 'Easy to get wrong', points: ['Using it with a weak hand. The bidding will go too high.', 'Using it with only four cards in your major. Partner didn\u2019t raise, so there is no fit.', 'Forgetting it, and passing 2♣ as natural.'] }],
    example: { cards: 'S:KQ1074 H:A83 D:Q6 C:K92', auction: 'Partner opens 1♦, you bid 1♠, and partner rebids 1NT', call: '2♣', why: 'Five spades and 14 points. If partner bids 2♠ you will play in 4♠, and otherwise in 3NT.' },
    version: 'With both three spades and four hearts, pairs differ on which to show first, so the quiz doesn\u2019t ask. Many tournament players use \u201ctwo-way\u201d versions instead. The robots don\u2019t play new minor forcing: a robot will take the minor as natural.',
    more: { text: 'Wikipedia on new minor forcing', href: 'https://en.wikipedia.org/wiki/New_minor_forcing' },
  },
  spots: [newMinor('D', 'S'), newMinor('C', 'S'), newMinor('C', 'H'), newMinor('D', 'H'), answerNew('D', 'S'), answerNew('C', 'H')],
};

/* =========================================================== inverted minors */

function inverted(m: Suit): Spot {
  const S = SUIT_SYMBOLS[m];
  const none = (v: Hand): boolean => v.len.S <= 3 && v.len.H <= 3;
  return {
    id: `inverted-${m}`, auction: [C('N', bid(1, m)), P('E')],
    kinds: [
      kind('strong', 2.4, bid(2, m), (v) => none(v) && v.len[m] === 5 && between(v.hcp, 11, 15) && v.len[m === 'C' ? 'D' : 'C'] <= 4, `Good support, no four-card major and 10 or more points. In this method the single raise is the strong one. It is forcing, and leaves plenty of room.`),
      kind('weak', 2.4, bid(3, m), (v) => none(v) && between(v.len[m], 5, 6) && between(v.hcp, 3, 6) && shortest(v) <= 2 && v.len[m === 'C' ? 'D' : 'C'] <= 4, `Long support and a weak hand. Jump at once, before they find their major. The jump raise is the weak one here.`),
      ...MAJORS.map((M) => kind(`major-${M}`, 1.2, bid(1, M), (v) => v.len[M] === 4 && v.len[other(M)] <= 3 && v.len[m] === 5 && between(v.hcp, 10, 14), `Four ${NAME[M]} come first, even with good support for ${NAME[m]}. Either raise would deny a four-card major.`)),
      kind('notrump', 1.6, bid(1, 'N'), (v) => none(v) && v.balanced && v.len[m] <= 3 && between(v.hcp, 7, 9) && (m === 'C' ? v.len.D <= 4 : true), `No major and not enough ${NAME[m]} to raise. 1NT shows 6\u201310 points.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows fewer than 6 points and no long support.';
      if (!isBid(c)) return null;
      if (c.strain === m) return c.level === 2 ? `2${S} shows five ${NAME[m]} (or four good ones), no major, and 10 or more points. It is forcing.` : c.level === 3 ? `3${S} shows long ${NAME[m]} and a weak hand.` : null;
      if (c.strain === 'N') return c.level === 1 ? '1NT shows 6\u201310 points and no four-card major.' : c.level === 2 ? '2NT is natural, and hides your support.' : '3NT is to play, and hides your support.';
      return major(c.strain) && c.level === 1 ? `${callText(c)} shows four or more ${NAME[c.strain]}.` : `${callText(c)} shows a suit of your own.`;
    },
  };
}

const invertedMinors: Topic = {
  id: 'inverted', name: 'Inverted Minors', gist: 'Raise partner\u2019s minor to two with a good hand, and to three with a weak one',
  lesson: {
    lead: 'Traditionally a raise to two is weak and a raise to three is stronger. For minor suits that is the wrong way round. With a good hand you want room to look for 3NT, and with a weak one you want to take room away. Inverted minors swaps the two raises.',
    blocks: [
      { head: 'When partner opens 1♣ or 1♦', calls: [['Raise to two', 'Good support, 10 or more points. Forcing'], ['Raise to three', 'Long support, a weak hand']], note: 'Good support is usually five cards, or four strong diamonds. Both raises deny a four-card major.' },
      { head: 'After the strong raise', points: ['Opener bids a suit with a stopper, looking for 3NT.', '2NT shows a balanced minimum.', 'Either of you can stop in three of the minor with nothing extra.'] },
      { head: 'Easy to get wrong', points: ['Raising with a four-card major. Bid the major first.', 'Passing the raise to two. It is forcing.', 'It is usually off after an overcall or a double, when raises go back to normal. Check with your partner.'] }],
    example: { cards: 'S:K6 H:A83 D:KJ942 C:Q105', auction: 'Partner opens 1♦', call: '2♦', why: 'Five diamonds, no four-card major and 13 points. You will probably end up in 3NT, but there is time to find out.' },
    version: 'Pairs differ on whether the raise to two is forcing to game or only for one round. The robots don\u2019t play inverted minors: their raise to two shows 6\u201310 points.',
    more: { text: 'Larry Cohen on inverted minors', href: 'https://larryco.com/bridge-articles/1-level-wrap-up-part-2?p=true' },
  },
  spots: [inverted('C'), inverted('D')],
};

/* ===================================================================== Drury */

function druryAsk(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  const quiet = (v: Hand): boolean => M === 'S' || v.len.S <= 3;
  return {
    id: `drury-${M}`, auction: [P('S'), P('W'), C('N', bid(1, M)), P('E')],
    kinds: [
      kind('drury', 2.6, bid(2, 'C'), (v) => between(v.len[M], 3, 4) && between(v.hcp, 10, 11) && quiet(v) && longest(v) <= 5 && flat(v), `You have support and nearly an opening hand, but partner opened in third seat and may be light. 2♣ is Drury: a good raise that still lets you stop in 2${S}.`),
      kind('raise', 1.8, bid(2, M), (v) => v.len[M] === 3 && between(v.hcp, 7, 8) && quiet(v) && flat(v) && longest(v) <= 4, `Support, but only 6\u20139 points. That is an ordinary raise.`),
      kind('nofit', 1.8, bid(1, 'N'), (v) => v.len[M] === 2 && v.balanced && quiet(v) && between(v.hcp, 7, 9) && longest(v) === 4 && (M === 'S' ? v.len.H <= 4 : true), `Only two ${NAME[M]}. Drury promises support, so bid 1NT.`),
    ],
    shows: (c) => {
      if (c.type === 'pass') return 'Pass shows a very weak hand.';
      if (!isBid(c)) return null;
      if (sameCall(c, bid(2, 'C'))) return `2♣ is Drury: three or more ${NAME[M]} and about 10\u201312 points. It says nothing about clubs.`;
      if (c.strain === M) return c.level === 2 ? `2${S} shows support and 6\u20139 points.` : c.level === 3 ? `3${S} could be too high if partner opened light. That is what Drury avoids.` : `${callText(c)} is a leap in the dark if partner opened light.`;
      if (c.strain === 'N') return c.level === 1 ? '1NT shows 6\u201310 points without support.' : null;
      return `${callText(c)} shows a suit of your own, and says nothing about ${NAME[M]}.`;
    },
  };
}

function druryAnswer(M: Suit): Spot {
  const S = SUIT_SYMBOLS[M];
  return {
    id: `drury-answer-${M}`, auction: [P('N'), P('E'), C('S', bid(1, M)), P('W'), C('N', bid(2, 'C'), `Drury: support for ${NAME[M]} and about 10\u201312 points`), P('E')],
    kinds: [
      kind('light', 1.5, bid(2, M), (v) => v.len[M] === 5 && v.balanced && between(v.hcp, 10, 12) && good(v, M), `You opened light in third seat, and you don\u2019t want to be in game. 2${S} says so, and partner will pass.`),
      kind('game', 1.3, bid(4, M), (v) => between(v.len[M], 5, 6) && !v.balanced && between(v.hcp, 16, 18), `You have a full opening and more, and partner has nearly an opening hand with support. Bid the game.`),
    ],
    shows: (c) => c.type === 'pass' ? '2♣ is artificial. Partner has support for your major, not clubs.' : !isBid(c) ? null
      : c.strain === M ? (c.level === 2 ? `2${S} shows a light or minimum opening, with no interest in game.` : c.level === 4 ? `4${S} is to play.` : `${callText(c)} is a try for game.`) : c.strain === 'D' && c.level === 2 ? '2♦ shows a sound opening, and leaves the decision open.' : 'That shows a good hand and looks for more than game.',
  };
}

const drury: Topic = {
  id: 'drury', name: 'Drury', gist: 'As a passed hand, bid 2♣ to show a good raise of partner\u2019s major',
  lesson: {
    lead: 'In third seat many players open light, to get in first and suggest a lead. That creates a problem: you passed with 11 points, partner opens 1♠, and you have support. A jump to 3♠ may be too high opposite a light opening. Drury shows the same hand with 2♣, one level lower.',
    blocks: [
      { head: 'When it applies', points: ['You passed first, and partner then opened 1♥ or 1♠ in third or fourth seat.', 'You have three or more trumps and about 10\u201312 points, counting shape.', 'The player before you passed.'] },
      { head: 'Opener\u2019s answers', calls: [['Two of the major', 'Light or minimum. Not interested in game'], ['2♦', 'A sound opening. Game is possible'], ['Four of the major', 'Enough for game']] },
      { head: 'Easy to get wrong', points: ['Using it without support. It promises a fit.', 'Using it when you haven\u2019t passed first. Then 2♣ is natural.', 'Opener passing 2♣. It says nothing about clubs.', 'You can no longer show a real club suit at the two level as a passed hand.'] }],
    example: { cards: 'S:Q104 H:A83 D:KJ72 C:J96', auction: 'You pass, and partner opens 1♠ in third seat', call: '2♣', why: 'Three spades and 11 points. If partner bids 2♠, showing a light opening, you pass and are not too high.' },
    version: 'This is \u201creverse\u201d Drury, the version nearly everybody plays now. In the original, 2♦ was the weak answer. Some pairs use 2♣ and 2♦ to show three and four trumps. The robots don\u2019t play Drury: a robot will take 2♣ as a real suit.',
    more: { text: 'Larry Cohen on Drury', href: 'https://www.larryco.com/bridge-articles/drury' },
  },
  spots: [druryAsk('S'), druryAsk('H'), druryAnswer('S'), druryAnswer('H')],
};

export const MORE = { controls, takeout, overcalls, strongClub, gameTries, fourthSuit, newMinorForcing, invertedMinors, drury };
