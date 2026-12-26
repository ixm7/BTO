/** Lessons answered with a card: first discards, and opening leads. */
import { SUIT_SYMBOLS, cardRank, cardSuit, makeCard, rankChar, type Card, type Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import { ALL, NAME, between, longest, type Topic } from './hands';
import { DOUBLED, PASSED, bid, type CardKind, type CardSpot, type Hand, type Spot } from './quiz';

const A = 14, K = 13, Q = 12, J = 11, T = 10;
const others = (...s: Suit[]): Suit[] => ALL.filter((x) => !s.includes(x));
/** The cards of a suit, highest first. */
const suitOf = (cards: readonly Card[], s: Suit): Card[] => cards.filter((c) => cardSuit(c) === s).sort((a, b) => b - a);
const ranks = (cards: readonly Card[], s: Suit): number[] => suitOf(cards, s).map(cardRank);
export const cardText = (c: Card): string => `${SUIT_SYMBOLS[cardSuit(c)]}${rankChar(c) === 'T' ? '10' : rankChar(c)}`;
const kind = (id: string, weight: number, fits: CardKind['fits'], right: CardKind['right'], why: CardKind['why']): CardKind => ({ id, weight, fits, right, why });

/* ================================================================ discards */

type Method = 'natural' | 'udca' | 'oddeven';
/* Declarer is running clubs throughout, so the three other suits are the ones to talk about. */
const TALK: Suit[] = ['S', 'H', 'D'];
const isLow = (r: number): boolean => r <= 4;
const isHigh = (r: number): boolean => between(r, 7, 9);
const isOdd = (r: number): boolean => r <= 9 && r % 2 === 1;
const isEven = (r: number): boolean => r <= 8 && r % 2 === 0;

/** The suit an even discard asks for, or null for a six, which is neither high nor low enough. */
const evenAsks = (c: Card): Suit | null => {
  const [hi, lo] = TALK.filter((s) => s !== cardSuit(c)) as [Suit, Suit];
  const r = cardRank(c);
  return r === 8 ? hi : r <= 4 ? lo : null;
};

/** What a first discard says. */
function discardSays(m: Method, c: Card, who: 'you' | 'partner' = 'you'): string {
  const likes = who === 'you' ? 'like' : 'likes';
  const dont = who === 'you' ? 'don\u2019t' : 'doesn\u2019t';
  const r = cardRank(c); const s = cardSuit(c); const n = NAME[s]; const t = cardText(c);
  if (r >= T) return `${t} is too valuable to throw away as a signal.`;
  if (m === 'oddeven') {
    if (isOdd(r)) return `${t} is odd, so it asks for ${n}.`;
    const asks = evenAsks(c);
    return asks ? `${t} is even, so it says no to ${n}. As a ${r === 8 ? 'high' : 'low'} card it asks for the ${r === 8 ? 'higher' : 'lower'} of the other two suits, ${NAME[asks]}.` : `${t} is even, so it says no to ${n}. But a six is neither high nor low, and partner may not know which suit you do want.`;
  }
  const high = isHigh(r);
  if (!high && !isLow(r)) return `${t} is a middle card. Partner may not be able to tell what it means.`;
  const like = m === 'natural' ? high : !high;
  return `${t} is a ${high ? 'high' : 'low'} card, so it says ${who} ${like ? likes : `${dont} like`} ${n}.`;
}

function giveDiscard(m: Method, want: Suit): CardSpot {
  const rest = TALK.filter((s) => s !== want);
  const strong = (v: Hand): boolean => between(v.len[want], 3, 5) && v.top(want, 3) >= 2;
  /** A card of another suit that carries the message, from a suit that can spare one. */
  const no = (r: number): boolean => (m === 'natural' ? isLow(r) : isHigh(r));
  const fromRest = (cards: readonly Card[]): Card[] => rest.flatMap((s) => suitOf(cards, s))
    .filter((c) => (m === 'oddeven' ? isEven(cardRank(c)) && evenAsks(c) === want : no(cardRank(c))))
    .sort((a, b) => cardRank(a) - cardRank(b));
  const fromWant = (cards: readonly Card[]): Card[] => {
    const own = suitOf(cards, want);
    return m === 'natural' ? own.filter((c) => isHigh(cardRank(c)))
      : m === 'udca' ? own.filter((c) => isLow(cardRank(c))).reverse() : own.filter((c) => isOdd(cardRank(c))).reverse();
  };
  const W = NAME[want];
  return {
    id: `give-${want}`, asks: 'card', auction: [], deal: { size: 9, gone: (c) => cardSuit(c) === 'C' },
    scene: `West is playing 3NT and is running a long club suit. You have no clubs left, and this is your first discard. You want partner to lead ${W}.`,
    question: 'Which card do you discard?',
    kinds: [
      kind('like', 2, (v, cards) => strong(v) && v.len[want] >= 4 && fromWant(cards).length > 0, /* An even card elsewhere can ask for the same suit. */ (cards) => (m === 'oddeven' ? [...fromWant(cards), ...fromRest(cards)] : fromWant(cards)), (cards) => {
        const c = fromWant(cards)[0] as Card;
        return m === 'natural' ? `${cardText(c)} is a high spot card you can spare. It tells partner that you like ${W}.`
          : m === 'udca' ? `Upside-down, a low card is the encouraging one. ${cardText(c)} tells partner that you like ${W}, and you keep your higher cards.`
          : `An odd card asks for the suit you discard. ${cardText(c)} tells partner that you like ${W}.`;
      }),
      kind('spare', 1.5, (v, cards) => strong(v) && fromWant(cards).length === 0
        && (m === 'natural' ? ranks(cards, want).every((r) => r >= J || r <= 5) : m === 'udca' ? ranks(cards, want).every((r) => r >= 7) : ranks(cards, want).every((r) => r >= T || isEven(r)))
        && rest.every((s) => v.len[s] >= 1) && fromRest(cards).length > 0 && fromRest(cards).every((c) => v.len[cardSuit(c)] >= 3)
        && (m !== 'oddeven' || rest.every((s) => !ranks(cards, s).includes(6))),
      fromRest, (cards) => {
        const c = fromRest(cards)[0] as Card; const s = NAME[cardSuit(c)];
        if (m === 'oddeven') return `You have no odd spot card in ${W}, so use an even card in another suit. ${cardText(c)} says no to ${s}. Being ${cardRank(c) === 8 ? 'high' : 'low'}, it asks for the ${cardRank(c) === 8 ? 'higher' : 'lower'} of the other two suits, and that is ${W}.`;
        return `You have no ${m === 'natural' ? 'high' : 'low'} spot card to spare in ${W}, and a ${m === 'natural' ? 'low' : 'high'} one would say you don\u2019t like the suit. So say no to another suit instead. ${cardText(c)} tells partner not to lead ${s}.`;
      }),
    ],
    shows: (c, cards) => {
      if (cardSuit(c) !== want && m !== 'oddeven' && no(cardRank(c)) && fromWant(cards).length) return `${discardSays(m, c)} That helps, but it leaves partner to guess between the other suits. You can ask for ${W} directly.`;
      return discardSays(m, c);
    },
  };
}

function readDiscard(m: Method, want: Suit): CardSpot[] {
  const [u1, u2] = TALK.filter((s) => s !== want) as [Suit, Suit];
  const W = NAME[want];
  const make = (id: string, seen: Card, dummy: Suit | null): CardSpot => ({
    id: `read-${want}-${id}`, asks: 'card', auction: [], partner: seen,
    deal: { size: 8, gone: (c) => cardSuit(c) === 'C' || c === seen || (dummy !== null && cardSuit(c) === dummy && cardRank(c) >= Q) },
    scene: `You are defending 3NT, and declarer has been running clubs. Partner\u2019s first discard was ${cardText(seen)}. Now you win a trick, and it is your turn to lead.${dummy ? ` Dummy still has the ${SUIT_SYMBOLS[dummy]}AKQ.` : ''}`,
    question: 'Which suit do you lead? Click any card in it.',
    kinds: [kind('read', 1.1, (v) => TALK.every((s) => v.len[s] >= 2), (cards) => { const own = suitOf(cards, want); return own.length === 2 ? own : [...own].reverse(); }, () =>
      `${discardSays(m, seen, 'partner')}${dummy ? ` Dummy\u2019s ${NAME[dummy]} are too strong to attack, so that leaves ${W}.` : ''} Lead a ${W.slice(0, -1)}.`)],
    shows: (c) => (cardSuit(c) === cardSuit(seen) ? `Partner said no to ${NAME[cardSuit(c)]}.` : dummy === cardSuit(c) ? `Dummy is too strong in ${NAME[dummy]}.` : `Partner asked for ${W}, not ${NAME[cardSuit(c)]}.`),
  });
  if (m === 'oddeven') {
    const even = make('even', want === 'S' ? makeCard('D', 8) : want === 'H' ? makeCard('D', 2) : makeCard('H', 2), null);
    return [make('odd', makeCard(want, 7), null), even];
  }
  return [make('yes', makeCard(want, m === 'natural' ? 9 : 2), null), make('no', makeCard(u2, m === 'natural' ? 2 : 9), u1)];
}

const discardSpots = (m: Method): CardSpot[] => TALK.flatMap((s) => [giveDiscard(m, s), ...readDiscard(m, s)]);
const HELD = 'S:J72 H:AQJ83 D:94';
const HELD_WHEN = 'West is playing 3NT and running clubs. You have no clubs left, and you want partner to lead hearts';

export const DISCARDS: Topic[] = [
  {
    id: 'natural', name: 'Natural', gist: 'A high discard says you like the suit, and a low one says you don\u2019t',
    lesson: {
      lead: 'When you can\u2019t follow suit, the card you throw away can tell partner something. Your first discard is the one that matters most. In natural (standard) signals, a high spot card says \u201cI like this suit\u201d, and a low one says \u201cI don\u2019t\u201d.',
      blocks: [
        { head: 'Your first discard', calls: [['High: a 7, 8 or 9', 'I like this suit. Lead it when you can'], ['Low: a 2, 3 or 4', 'I don\u2019t like this suit. Try something else']] },
        { head: 'Choosing the card', points: [
          'If you can spare a high spot card in your good suit, throw it. That is the clearest message.',
          'If you can\u2019t, throw a low card from a suit you don\u2019t want. Partner can often work out the rest from dummy.',
          'Make it as clear as you can. The 9 is easier to read than the 7.'] },
        { head: 'Easy to get wrong', points: [
          'Don\u2019t throw a card that could win a trick just to signal.',
          'Only the first discard in a suit carries this message. Later ones usually don\u2019t.',
          'Look at the spot cards you can see. If you hold the 2, 3 and 4 yourself, partner\u2019s 5 is a low card.'] }],
      example: { cards: HELD, auction: HELD_WHEN, call: '♥8', verb: 'Discard', why: 'A high heart you can spare. The ♥3 would say you don\u2019t like hearts.' },
      version: 'This is the most common method, and the robots use it for their own first discard. They don\u2019t read yours, though: a robot partner won\u2019t notice your signal.',
      more: { text: 'Karen Walker on defensive signals', href: 'https://kwbridge.com/signals.htm' },
    },
    spots: discardSpots('natural'),
  },
  {
    id: 'oddeven', name: 'Odd/Even', gist: 'An odd discard asks for the suit, and an even one asks for another',
    lesson: {
      lead: 'With odd/even discards, your first discard always points to a suit. An odd card asks for the suit you throw. An even card says no to it, and its size shows which other suit you want.',
      blocks: [
        { head: 'Your first discard', calls: [['Odd: 3, 5, 7 or 9', 'I like this suit'], ['High even: the 8', 'Not this suit. I want the higher of the other two'], ['Low even: 2 or 4', 'Not this suit. I want the lower of the other two']],
          note: 'The \u201cother two\u201d leave out the suit being played. If declarer is running clubs and you throw a diamond, the other two are spades and hearts.' },
        { head: 'An example with clubs being played', calls: [['♦7', 'Lead diamonds'], ['♦8', 'Lead spades'], ['♦2', 'Lead hearts']] },
        { head: 'Easy to get wrong', points: [
          'You need the right card. With only even cards in your good suit, signal with another suit.',
          'It applies to the first discard only. After that, go back to your usual signals.',
          'A 6 is hard to read. Use it only if you have nothing better.'] }],
      example: { cards: HELD, auction: HELD_WHEN, call: '♥3', verb: 'Discard', why: 'An odd heart asks for hearts. The ♠2 would be a mistake: it is even and low, so it asks for diamonds.' },
      version: 'This is a common version, also called Roman discards. The robots don\u2019t use it. Their first discard is natural: high to like a suit, low not to.',
      more: { text: 'Bridge Bum on odd-even discards', href: 'https://www.bridgebum.com/odd_even_discards.php' },
    },
    spots: discardSpots('oddeven'),
  },
  {
    id: 'udca', name: 'UDCA (Upside-Down)', gist: 'The reverse of natural: a low card says you like the suit',
    lesson: {
      lead: 'UDCA stands for Upside-Down Count and Attitude. A low card says you like a suit and a high card says you don\u2019t. The advantage is simple: when you have a good suit, you can encourage with a small card and keep the 8 or 9, which may win a trick later.',
      blocks: [
        { head: 'Your first discard', calls: [['Low: a 2, 3 or 4', 'I like this suit. Lead it when you can'], ['High: a 7, 8 or 9', 'I don\u2019t like this suit']] },
        { head: 'The rest of the method', points: [
          'It works the same way when partner leads a suit: low encourages, high discourages.',
          'Count is reversed too: low then high shows an even number of cards, and high then low shows an odd number.',
          'Suit-preference signals and opening leads don\u2019t change.'] },
        { head: 'Easy to get wrong', points: [
          'If all your cards in the good suit are high, don\u2019t throw one. Throw a high card from a suit you don\u2019t want.',
          'Agree it with your partner before you start. Half a partnership playing upside-down is worse than none.'] }],
      example: { cards: HELD, auction: HELD_WHEN, call: '♥3', verb: 'Discard', why: 'A low heart says you like hearts, and you keep the ♥8. With natural signals you would have to throw the ♥8 instead.' },
      version: 'Some pairs reverse only attitude and keep count natural. The robots don\u2019t play upside-down: they signal the natural way.',
      more: { text: 'Larry Cohen on defensive signals', href: 'https://www.larryco.com/bridge-articles/defensive-carding' },
    },
    spots: discardSpots('udca'),
  },
];

/* =================================================================== leads */

/** Three honours in a row, or two and then one missing: the top of them, or null. */
function sequence(r: number[]): number | null {
  for (const top of [A, K, Q, J]) {
    if (r.includes(top) && r.includes(top - 1) && (r.includes(top - 2) || r.includes(top - 3)) && !r.includes(top + 1)) return top;
  }
  return null;
}
/** A gap and then a run, such as K-J-10: the top of the run, or null. */
function interior(r: number[]): number | null {
  for (const top of [J, T]) {
    if (r.includes(top) && r.includes(top - 1) && !r.includes(top + 1) && r.some((x) => x > top + 1)) return top;
  }
  return null;
}
const touching = (r: number[]): number | null => [K, Q, J].find((x) => r.includes(x) && r.includes(x - 1) && !r.includes(x + 1)) ?? null;
const headed = (r: number[]): boolean => (r[0] ?? 0) >= J;
const pick = (s: Suit, r: number | undefined) => (cards: readonly Card[]): Card[] => suitOf(cards, s).filter((c) => cardRank(c) === r);
const top = (s: Suit) => (cards: readonly Card[]): Card[] => suitOf(cards, s).slice(0, 1);
const low = (s: Suit) => (cards: readonly Card[]): Card[] => suitOf(cards, s).slice(-1);
const fourth = (s: Suit) => (cards: readonly Card[]): Card[] => suitOf(cards, s).slice(3, 4);
const text = (cards: readonly Card[], s: Suit): string => `${SUIT_SYMBOLS[s]}${suitOf(cards, s).map((c) => (rankChar(c) === 'T' ? '10' : rankChar(c))).join('')}`;

/** Holdings with no better card than the fourth: an honour, and nothing in sequence. */
const plainLong = (r: number[], n: number): boolean => r.length === n && headed(r) && sequence(r) === null && interior(r) === null
  && !(r.includes(A) && r.includes(K)) && (n >= 5 || touching(r) === null);

const cardSays = (c: Card, nt: boolean): string => {
  const r = cardRank(c); const t = cardText(c);
  if (r === A) return `${t} suggests you have the king too.`;
  if (r >= J) return `${t} promises the card just below it.`;
  if (r === T) return `${t} suggests the 9 below it.`;
  return r <= 5 ? `${t} looks like a low card from ${nt ? 'a long suit' : 'a suit'} with an honor.` : `${t} looks like the top of a short suit or of small cards.`;
};

/* ---- which card ---- */

function chooseCard(s: Suit, nt: boolean): CardSpot {
  const n = NAME[s];
  const kinds: CardKind[] = [
    kind('two', 1, (_v, c) => { const r = ranks(c, s); return r.length === 2 && (r[1] as number) <= 9 && (r[0] as number) - (r[1] as number) >= 1; }, top(s),
      (c) => `From two cards, lead the higher: ${cardText(top(s)(c)[0] as Card)} from ${text(c, s)}. Playing high and then low tells partner that you have no more.`),
    kind('three', 1.2, (_v, c) => { const r = ranks(c, s); return r.length === 3 && headed(r) && (nt || r[0] !== A) && (r[1] as number) <= 9; }, low(s),
      (c) => `From three cards with one honor, lead the lowest: ${cardText(low(s)(c)[0] as Card)} from ${text(c, s)}. A low card tells partner that you have something there.`),
  ];
  if (nt) {
    kinds.push(
      kind('sequence', 1.6, (_v, c) => { const r = ranks(c, s); return r.length >= 4 && sequence(r) !== null && !r.includes(A); }, (c) => pick(s, sequence(ranks(c, s)) as number)(c),
        (c) => `${text(c, s)} has three honors in a row, or nearly. Lead the top one: it drives out their high cards without giving anything away.`),
      kind('interior', 1.2, (_v, c) => { const r = ranks(c, s); return r.length >= 4 && interior(r) !== null && sequence(r) === null; }, (c) => pick(s, interior(ranks(c, s)) as number)(c),
        (c) => `${text(c, s)} has a run of cards below a gap. Against notrump, lead the top of the run.`),
      kind('fourth', 2.2, (_v, c) => plainLong(ranks(c, s), 5), fourth(s),
        (c) => `Count down from the top of ${text(c, s)}: the fourth card is ${cardText(fourth(s)(c)[0] as Card)}. Partner will know that you have exactly three higher cards.`),
      kind('fourth-4', 1.2, (_v, c) => plainLong(ranks(c, s), 4), fourth(s),
        (c) => `No sequence, so lead fourth best. From four cards, that is the lowest: ${cardText(fourth(s)(c)[0] as Card)}.`));
  } else {
    kinds.push(
      kind('ace-king', 1.4, (_v, c) => { const r = ranks(c, s); return r.length >= 3 && r.includes(A) && r.includes(K); }, (c) => suitOf(c, s).slice(0, 2),
        () => 'With the ace and king together, start with one of them. You win the trick and see dummy before deciding what to do next. Most pairs lead the ace.'),
      kind('touching', 1.6, (_v, c) => { const r = ranks(c, s); return r.length >= 3 && !r.includes(A) && touching(r) !== null && r[0] === touching(r); }, top(s),
        (c) => `${text(c, s)} starts with two touching honors. Against a suit contract that is enough: lead the top one.`),
      kind('fourth', 1.6, (_v, c) => { const r = ranks(c, s); return between(r.length, 4, 5) && headed(r) && r[0] !== A && (r[1] as number) <= 9; }, fourth(s),
        (c) => `One honor and no sequence, so lead fourth best: ${cardText(fourth(s)(c)[0] as Card)} from ${text(c, s)}.`),
      kind('ace', 1.4, (_v, c) => { const r = ranks(c, s); return r.length >= 3 && r[0] === A && (r[1] as number) <= 9; }, top(s),
        () => 'Against a suit contract, don\u2019t lead low from an ace. Declarer may win a trick with a singleton king, and your ace may be ruffed later. If you lead this suit at all, lead the ace.'),
      kind('one', 0.8, (_v, c) => { const r = ranks(c, s); return r.length === 1 && (r[0] as number) <= 9; }, top(s), () => 'You have only one, so there is nothing to choose. You are hoping to ruff the next round.'));
  }
  return {
    id: `card-${nt ? 'nt' : 'suit'}-${s}`, asks: 'card', auction: [],
    scene: `East is playing ${nt ? '3NT' : '4♠'} and you are on lead. You have decided to lead a ${n.slice(0, -1)}.`,
    question: `Which ${n.slice(0, -1)} do you lead?`, kinds,
    shows: (c) => (cardSuit(c) !== s ? `You had decided to lead ${n}.` : cardSays(c, nt)),
  };
}

/* ---- against notrump ---- */

const NT_AUCTION: Spot['auction'] = [{ seat: 'E', call: bid(1, 'N') }, { seat: 'S', call: PASSED }, { seat: 'W', call: bid(3, 'N') }, { seat: 'N', call: PASSED }, { seat: 'E', call: PASSED }, { seat: 'S', call: PASSED }];
const noRun = (cards: readonly Card[], ...s: Suit[]): boolean => s.every((x) => { const r = ranks(cards, x); return sequence(r) === null && interior(r) === null && !(r.includes(A) && r.includes(K)); });

const againstNotrump: CardSpot = {
  id: 'nt', asks: 'card', auction: NT_AUCTION, scene: 'East plays 3NT, and you are on lead.', question: 'Which card do you lead?',
  kinds: [
    ...ALL.map((s) => kind(`long-${s}`, 1, (v, c) => plainLong(ranks(c, s), 5) && v.top(s, 3) >= 1 && others(s).every((x) => v.len[x] <= 3) && noRun(c, ...others(s)) && between(v.hcp, 4, 10), fourth(s),
      (c) => `Your longest suit is ${NAME[s]}. Small cards in it can become winners once the high ones are gone. There is no sequence, so lead fourth best: ${cardText(fourth(s)(c)[0] as Card)}.`)),
    ...ALL.map((s) => kind(`run-${s}`, 0.8, (v, c) => { const r = ranks(c, s); return between(r.length, 4, 5) && sequence(r) !== null && !r.includes(A) && others(s).every((x) => v.len[x] <= Math.min(4, r.length)) && noRun(c, ...others(s)) && between(v.hcp, 4, 11); },
      (c) => pick(s, sequence(ranks(c, s)) as number)(c), (c) => `${text(c, s)} is long and has honors in sequence. Leading the top one is safe, and it starts to set up the suit.`)),
    ...(['S', 'H'] as Suit[]).flatMap((M) => (['D', 'C'] as Suit[]).map((m) => kind(`major-${M}${m}`, 0.7, (v, c) => v.balanced && v.len[M] === 4 && v.len[m] === 4 && plainLong(ranks(c, M), 4) && plainLong(ranks(c, m), 4) && v.top(M, 3) === 1 && v.top(m, 3) === 1 && noRun(c, ...others(M, m)) && between(v.hcp, 5, 11),
      fourth(M), (c) => `You have two four-card suits. Choose the major: West went straight to 3NT without asking for a major, so dummy probably has no four-card major. From ${text(c, M)}, lead fourth best.`))),
  ],
  shows: (c, cards) => {
    const s = cardSuit(c); const n = suitOf(cards, s).length;
    const best = Math.max(...ALL.map((x) => suitOf(cards, x).length));
    if (n === best && ALL.filter((x) => suitOf(cards, x).length === best).length === 1) return `Right suit, but ${cardSays(c, true)}`;
    if (n < best && !(sequence(ranks(cards, s)))) return `Your ${NAME[s]} are ${n === 1 ? 'a singleton' : 'short'}. There are no ruffs in notrump, so lead from a suit that can grow.`;
    return `${cardSays(c, true)}`;
  },
};

/* ---- against a suit ---- */

function againstSuit(M: Suit): CardSpot {
  const side = others(M);
  const two = (r: number[]): boolean => r.includes(K) && r.includes(Q) || r.includes(Q) && r.includes(J) && (r.includes(T) || r.includes(9));
  const calm = (v: Hand, c: readonly Card[]): boolean => between(v.len[M], 2, 3) && !ranks(c, M).some((r) => between(r, J, K));
  return {
    id: `suit-${M}`, asks: 'card',
    auction: [{ seat: 'E', call: bid(1, M) }, { seat: 'S', call: PASSED }, { seat: 'W', call: bid(2, M) }, { seat: 'N', call: PASSED }, { seat: 'E', call: bid(4, M) }, { seat: 'S', call: PASSED }, { seat: 'W', call: PASSED }, { seat: 'N', call: PASSED }],
    scene: `East plays 4${SUIT_SYMBOLS[M]}, and you are on lead.`, question: 'Which card do you lead?',
    kinds: side.flatMap((s) => [
      kind(`single-${s}`, 1, (v, c) => v.len[s] === 1 && (ranks(c, s)[0] as number) <= 9 && calm(v, c) && between(v.hcp, 4, 10) && others(M, s).every((x) => { const r = ranks(c, x); return r.length >= 2 && !two(r) && !(r.includes(A) && r.includes(K)); }), top(s),
        () => `A singleton, and a few small trumps to ruff with. If partner can win a ${NAME[s].slice(0, -1)} early or get in with a trump, you will get a ruff.`),
      kind(`ace-king-${s}`, 1, (v, c) => { const r = ranks(c, s); return between(r.length, 3, 5) && r.includes(A) && r.includes(K) && v.len[M] >= 1 && others(M, s).every((x) => v.len[x] >= 2 && !two(ranks(c, x)) && !(v.top(x, 2) === 2)) && between(v.hcp, 7, 13); }, (c) => suitOf(c, s).slice(0, 2),
        () => 'An ace-king is the best lead there is. You keep the lead, see dummy, and then choose what to do next. Most pairs lead the ace.'),
      kind(`run-${s}`, 1, (v, c) => { const r = ranks(c, s); return between(r.length, 3, 5) && !r.includes(A) && sequence(r) !== null && two(r) && calm(v, c) && others(M, s).every((x) => v.len[x] >= 2 && !two(ranks(c, x)) && !(v.top(x, 2) === 2)) && between(v.hcp, 4, 11); }, (c) => pick(s, sequence(ranks(c, s)) as number)(c),
        (c) => `${text(c, s)} is a sequence. Lead the top card: it is safe, and it sets up a trick for you.`),
    ]),
    shows: (c, cards) => {
      const s = cardSuit(c); const r = ranks(cards, s);
      if (s === M) return 'A trump lead is passive. You have something better here.';
      if (r[0] === A && cardRank(c) !== A && !r.includes(K)) return `Don\u2019t lead low from an ace against a suit contract. Declarer may win with the king, and your ace may be ruffed later.`;
      if (r[0] === A && r.length > 1 && !r.includes(K)) return `${cardText(c)} gives up control of the suit, and may set up tricks for declarer.`;
      if (r.length === 1 || sequence(r) !== null || (r.includes(A) && r.includes(K))) return `Right suit, but ${cardSays(c, false)}`;
      return headed(r) ? `Leading away from ${text(cards, s)} can give declarer a trick. You have something safer.` : `This lead is safe, but it does little for you. You have a better one.`;
    },
  };
}

/* ---- listening ---- */

const P = (seat: 'N' | 'E' | 'S' | 'W'): Spot['auction'][0] => ({ seat, call: PASSED });
const C = (seat: 'N' | 'E' | 'S' | 'W', call: Call, alert?: string): Spot['auction'][0] => ({ seat, call, ...(alert ? { alert } : {}) });
/** A short holding in the suit partner wants, whose right card nobody argues about. */
const shortHolding = (r: number[], n: number, nt: boolean): boolean => (n === 2
  ? r.length === 2 && (r[1] as number) <= 9
  : r.length === 3 && headed(r) && (nt || r[0] !== A) && (r[1] as number) <= 9);
const wrongInSuit = (s: Suit, why: string, nt: boolean) => (c: Card): string => (cardSuit(c) === s ? `Right suit, but ${cardSays(c, nt)}` : why);

const partnersSuit: CardSpot = {
  id: 'partner', asks: 'card', question: 'Which card do you lead?',
  auction: [C('W', bid(1, 'C')), C('N', bid(1, 'H')), C('E', bid(1, 'N')), P('S'), C('W', bid(2, 'N')), P('N'), C('E', bid(3, 'N')), P('S'), P('W'), P('N')],
  scene: 'East plays 3NT, and you are on lead. Partner overcalled 1♥.',
  kinds: [
    kind('two', 1.8, (v, c) => shortHolding(ranks(c, 'H'), 2, true) && longest(v) <= 5 && between(v.hcp, 2, 8) && noRun(c, 'S', 'D', 'C'), top('H'),
      (c) => `Partner bid hearts, so lead hearts. Partner has the length and you have the first chance to set it up. From two cards, lead the higher: ${cardText(top('H')(c)[0] as Card)}.`),
    kind('three', 1.8, (v, c) => shortHolding(ranks(c, 'H'), 3, true) && longest(v) <= 5 && between(v.hcp, 3, 9) && noRun(c, 'S', 'D', 'C'), low('H'),
      (c) => `Partner bid hearts, so lead hearts. From three cards with an honor, lead the lowest: ${cardText(low('H')(c)[0] as Card)}. The old rule of leading your highest card in partner\u2019s suit often costs a trick.`),
  ],
  shows: wrongInSuit('H', 'Partner bid hearts, and probably has five or more. That suit is a better bet than any of yours.', true),
};

const unbidSuit: CardSpot = {
  id: 'unbid', asks: 'card', question: 'Which card do you lead?',
  auction: [C('W', bid(1, 'D')), P('N'), C('E', bid(1, 'H')), P('S'), C('W', bid(2, 'C')), P('N'), C('E', bid(2, 'N')), P('S'), C('W', bid(3, 'N')), P('N'), P('E'), P('S')],
  scene: 'East plays 3NT, and you are on lead.',
  kinds: [
    kind('fourth', 1.5, (v, c) => plainLong(ranks(c, 'S'), 4) && v.top('S', 3) >= 1 && others('S').every((x) => v.len[x] <= 4) && between(v.hcp, 4, 10) && noRun(c, 'H', 'D', 'C'), fourth('S'),
      (c) => `They have bid diamonds, hearts and clubs. Spades is the suit they haven\u2019t mentioned, so that is where they are likely to be weak. From ${text(c, 'S')}, lead fourth best.`),
    kind('tempting', 1.8, (v, c) => plainLong(ranks(c, 'S'), 4) && v.top('S', 3) >= 1 && (v.len.D === 5 || v.len.C === 5) && between(v.hcp, 4, 10) && noRun(c, 'H', 'D', 'C'), fourth('S'),
      (c) => `Your longest suit is a minor, but dummy bid it. Spades is the only suit they haven\u2019t bid, so lead fourth best from ${text(c, 'S')}.`),
    kind('run', 1.2, (v, c) => { const r = ranks(c, 'S'); return r.length === 4 && sequence(r) !== null && !r.includes(A) && between(v.hcp, 4, 11); }, (c) => pick('S', sequence(ranks(c, 'S')) as number)(c),
      (c) => `Spades is the only suit they haven\u2019t bid, and you have a sequence there: ${text(c, 'S')}. Lead the top.`),
  ],
  shows: wrongInSuit('S', 'They bid that suit, so they are ready for it. Look for the suit they haven\u2019t bid.', true),
};

const trumpLead: CardSpot = {
  id: 'trump', asks: 'card', question: 'Which suit do you lead? Click any card in it.',
  auction: [C('E', bid(1, 'S')), P('S'), C('W', bid(1, 'N')), P('N'), C('E', bid(2, 'H')), P('S'), P('W'), P('N')],
  scene: 'East plays 2♥, and you are on lead. East showed spades and hearts, and West preferred hearts.',
  kinds: [kind('trump', 2, (v, c) => between(v.len.S, 4, 5) && v.top('S', 4) >= 2 && v.pts('S') >= 4 && between(v.len.H, 2, 3) && v.top('H', 4) === 0 && v.len.D >= 2 && v.len.C >= 2 && noRun(c, 'D', 'C') && between(v.hcp, 6, 12), (c) => [...suitOf(c, 'H')].reverse(),
    (c) => `West is probably short in spades, and you are strong there: ${text(c, 'S')}. Declarer will want to ruff spades in dummy. Lead a trump now, and another each time you get in, to use up dummy\u2019s trumps.`)],
  shows: (c) => (cardSuit(c) === 'S' ? 'Your spades will win tricks if declarer can\u2019t ruff them. Don\u2019t help declarer by leading them.' : 'That lets declarer start ruffing spades in dummy. Lead trumps to stop it.'),
};

const doubledSuit: CardSpot = {
  id: 'double', asks: 'card', question: 'Which card do you lead?',
  auction: [C('E', bid(1, 'N')), P('S'), C('W', bid(2, 'C'), 'Stayman: asks for a four-card major'), C('N', DOUBLED), C('E', bid(2, 'H')), P('S'), C('W', bid(4, 'H')), P('N'), P('E'), P('S')],
  scene: 'East plays 4♥, and you are on lead. Partner doubled 2♣, which was Stayman.',
  kinds: [
    kind('two', 1.5, (v, c) => shortHolding(ranks(c, 'C'), 2, false) && between(v.hcp, 2, 8) && noRun(c, 'S', 'D'), top('C'),
      (c) => `2♣ was artificial, so partner\u2019s double showed good clubs and asked you to lead one. From two, lead the higher: ${cardText(top('C')(c)[0] as Card)}.`),
    kind('three', 1.5, (v, c) => shortHolding(ranks(c, 'C'), 3, false) && between(v.hcp, 2, 8) && noRun(c, 'S', 'D'), low('C'),
      (c) => `Partner doubled an artificial 2♣ to ask for a club lead. From three with an honor, lead the lowest: ${cardText(low('C')(c)[0] as Card)}.`),
    kind('one', 0.8, (v, c) => v.len.C === 1 && (ranks(c, 'C')[0] as number) <= 9 && between(v.hcp, 2, 8) && noRun(c, 'S', 'D'), top('C'),
      () => 'Partner asked for a club by doubling 2♣. You have only one, which is even better: you may get a ruff.'),
  ],
  shows: wrongInSuit('C', 'Partner doubled 2♣ to ask for a club lead. Trust it.', false),
};

export const LEADS: Topic[] = [
  {
    id: 'leadcard', name: 'Which Card to Lead', gist: 'You know the suit: now choose the card that tells partner most',
    lesson: {
      lead: 'Once you have chosen a suit, the card you lead sends a message. If you always lead the same card from the same holding, partner can work out what you have. The rules are nearly the same against notrump and suit contracts.',
      blocks: [
        { head: 'Against any contract', calls: [['K from KQJ5, Q from QJ104', 'Top of a sequence'], ['9 from 94, K from K3', 'Higher of two cards'], ['3 from K73', 'Lowest of three cards with one honor'], ['5 from K9752', 'Fourth best from a long suit with an honor']] },
        { head: 'Only against notrump', calls: [['J from KJ104', 'Top of a run below a gap'], ['4 from KQ742', 'Fourth best: two honors aren\u2019t a sequence here']] },
        { head: 'Only against a suit contract', calls: [['K from KQ742', 'Two touching honors are enough'], ['A from AK72', 'Win the trick and look at dummy'], ['A from A952', 'Never low from an ace']] },
        { head: 'Easy to get wrong', points: [
          'Fourth best means count from the top. From five cards it isn\u2019t the lowest.',
          'Don\u2019t lead an unsupported honor from three or more cards. From K73, lead the 3.',
          'After a low lead, partner can use the Rule of 11: take the card led from 11, and that is how many higher cards the other three hands hold.'] }],
      example: { cards: 'S:83 H:K9752 D:Q104 C:J63', auction: 'You are on lead against 3NT, and you have chosen hearts', call: '♥5', verb: 'Lead', why: 'Count down: king, nine, seven, five. Partner takes 5 from 11 and knows that six higher hearts are in the other three hands.' },
      version: 'These are standard leads. Partnerships differ on ace or king from ace-king, and on what to lead from three or four small cards, so the quiz doesn\u2019t ask about small cards and accepts either top card from ace-king. The robots follow the same rules, and a robot partner reads a fourth-best lead against notrump.',
      more: { text: 'Larry Cohen on opening leads', href: 'https://larryco.com/bridge-articles/opening-leads' },
    },
    spots: [chooseCard('S', true), chooseCard('H', true), chooseCard('D', false), chooseCard('H', false)],
  },
  {
    id: 'leadnt', name: 'Against Notrump', gist: 'Attack in your longest suit, before they can run theirs',
    lesson: {
      lead: 'Notrump is a race. Declarer wants to set up a long suit, and so do you. You have the advantage of starting. Lead from your longest suit, so that its small cards turn into tricks once the high ones have gone.',
      blocks: [
        { head: 'Choosing the suit', points: [
          'Your longest suit, if it has some strength.',
          'With two suits of the same length, choose the stronger, or a major if they haven\u2019t looked for one.',
          'A suit with a sequence, such as QJ104, is best of all. It is safe as well as useful.',
          'Partner\u2019s suit, if partner has bid one.'] },
        { head: 'Choosing the card', calls: [['Three honors in sequence', 'The top one'], ['Anything else', 'Fourth best']] },
        { head: 'Easy to get wrong', points: [
          'There is nothing to ruff, so a singleton is a poor lead.',
          'Don\u2019t be afraid to lead from a king or queen in a long suit. Giving up one trick to set up three is a good trade.',
          'When you get in again, go back to the same suit unless you have a good reason not to.'] }],
      example: { cards: 'S:Q8642 H:A5 D:J73 C:1094', auction: 'East opens 1NT, and West raises to 3NT', call: '♠4', verb: 'Lead', why: 'Fourth best from your longest suit. With 7 points and the ♥A as a way back in, you can hope to enjoy the last spades.' },
      version: 'This is standard advice for a 1NT\u20133NT auction. When the bidding tells you more, listen to it: see Listening to the Bidding. The robots lead fourth best too.',
      more: { text: 'Bridge World\u2019s introduction to opening leads', href: 'https://bridgeworld.com/pages/learn/elementary/lesson9.html' },
    },
    spots: [againstNotrump],
  },
  {
    id: 'leadsuit', name: 'Against Suit Contracts', gist: 'Look for a sure start, a sequence or a ruff',
    lesson: {
      lead: 'Against a suit contract, long suits are worth less, because declarer can ruff the third or fourth round. Look for tricks you can take early: high cards in sequence, or a ruff of your own.',
      blocks: [
        { head: 'Good leads', calls: [['An ace-king', 'You keep the lead and see dummy'], ['A sequence, such as KQJ or QJ10', 'Safe, and it sets up a trick'], ['A singleton', 'You may get a ruff, if you have small trumps to spare'], ['Partner\u2019s suit', 'Partner told you about it for a reason']] },
        { head: 'Leads to avoid', points: [
          'Low from an ace. Declarer may win with a singleton king, and you may never take your ace.',
          'An ace without the king, unless you have a reason. Aces are for catching kings.',
          'A singleton when you have strong trumps, such as QJ9. They win tricks anyway, so ruffing gains nothing.'] },
        { head: 'Easy to get wrong', points: [
          'Leading fourth best from a broken suit when you have a sequence elsewhere.',
          'Leading a doubleton in the hope of a ruff. It takes two rounds, and works much less often than a singleton.'] }],
      example: { cards: 'S:A74 H:6 D:Q9853 C:J1072', auction: 'East opens 1♠, West raises to 2♠, and East bids 4♠', call: '♥6', verb: 'Lead', why: 'A singleton, with the ♠A to win the first trump and small trumps to ruff with. You have only 7 points, so partner should have a high card to get in with.' },
      version: 'Experts often disagree about leads against suit contracts, so the quiz asks only about hands with one clearly good lead.',
      more: { text: 'Better Bridge on choosing the suit', href: 'https://www.betterbridge.com/misc/StandardArticles/Standard200907.pdf' },
    },
    spots: [againstSuit('S'), againstSuit('H')],
  },
  {
    id: 'leadlisten', name: 'Listening to the Bidding', gist: 'Let the auction choose the suit',
    lesson: {
      lead: 'The bidding often tells you more than your own cards do. Before you lead, go back over it. What did partner say? Which suits did they bid? What didn\u2019t they bid?',
      blocks: [
        { head: 'What you hear, and what to lead', calls: [
          ['Partner bid a suit', 'That suit'],
          ['Partner doubled an artificial bid', 'The suit partner doubled'],
          ['They bid three suits', 'The fourth, against notrump'],
          ['Dummy preferred declarer\u2019s second suit, and you are strong in the first', 'A trump, to stop ruffs']] },
        { head: 'Which card in partner\u2019s suit?', points: [
          'The same card as in any other suit: the higher of two, the lowest of three with an honor.',
          'Don\u2019t automatically lead your highest.'] },
        { head: 'Easy to get wrong', points: [
          'Leading your own long suit when partner has bid. Partner\u2019s suit is usually better, unless yours is nearly solid.',
          'Leading a suit that declarer or dummy bid, only because you have length there.',
          'Missing what partner didn\u2019t do. If partner could easily have doubled 2♣ Stayman and passed, partner probably doesn\u2019t want a club.'] }],
      example: { cards: 'S:Q1085 H:74 D:KJ962 C:103', auction: 'West opens 1♦, East bids 1♥, West bids 2♣, and East ends up in 3NT', call: '♠5', verb: 'Lead', why: 'Spades is the only suit they haven\u2019t bid. Your 6 points include the ♦KJ, but dummy has those diamonds covered.' },
      version: 'These are guidelines, not laws, and your own hand can overrule them. The robots choose the suit by working out which lead does best, and listen to the bidding when they do.',
      more: { text: 'Better Bridge on choosing the suit', href: 'https://www.betterbridge.com/misc/StandardArticles/Standard200907.pdf' },
    },
    spots: [partnersSuit, unbidSuit, trumpLead, doubledSuit],
  },
];
