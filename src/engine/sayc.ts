/**
 * Standard American Yellow Card, written as a table of rules.
 *
 * At each turn the system lists, in order of preference, the calls it knows
 * for that situation, each with what the call shows: a range of high-card
 * points and of lengths in each suit. The robot makes the first call on the
 * list its hand fits. Reading the same list the other way — "which hands make
 * this call?" — tells everybody at the table what a call showed, which is
 * what a partner needs in order to answer it, what the opponents are entitled
 * to be told, and what the card-play engine uses to picture the unseen hands.
 *
 * Covered: 5-card majors, 15–17 1NT with Stayman and Jacoby transfers, strong
 * 2♣, weak twos and pre-empts, weak jump raises, Jacoby 2NT, splinters,
 * take-out and negative doubles, overcalls, Michaels (a cue bid of their
 * one-level opening), the unusual 2NT, cue bids of their suit that ask for a
 * stopper, reverses with Ingberman 2NT, fourth suit forcing (one round), help-suit
 * game tries, control bids (the ace or a void, cheapest first) and Blackwood.
 * Once a suit is agreed, a new suit is a game try below three of it and a
 * control bid above, never a place to play and never passed.
 * Later rounds are placed by arithmetic on what the partnership has shown:
 * points for game or slam, and an eight-card fit.
 */
import { SUITS, cardRank, cardSuit, hcp as countHcp, nextSeat, partnerOf, sideOf, suitLengths, type Card, type Seat, type Strain, type Suit } from './cards';
import { PASS, bidValue, illegalReason, lastBid, type AuctionEntry, type AuctionState, type Call } from './bidding';

type Range = [number, number];

/** What is known about a hand from its calls: points and suit lengths. */
export interface Shape { hcp: Range; len: Record<Suit, Range> }

export const anyShape = (): Shape => ({ hcp: [0, 37], len: { C: [0, 13], D: [0, 13], H: [0, 13], S: [0, 13] } });

interface Rule {
  call: Call;
  /** Plain words for what the call shows, for the explanation shown at the table. */
  says: string;
  hcp?: Range;
  len?: Partial<Record<Suit, Range>>;
  /** Anything the ranges cannot express. Used to choose a call, not to read one. */
  when?: (v: View) => boolean;
  /** Partner may not pass (unless the next hand bids). */
  forcing?: boolean;
  /** A label later rules look for: 'stayman', 'transfer:H', 'takeout', … */
  tag?: string;
  /** The call does not mean what it names, so the opponents are alerted. */
  alert?: boolean;
  /** A last resort. It is not what the call normally shows, so it is not read into one. */
  fb?: boolean;
  /** The points partner should count on, where the rule itself admits the odd lighter hand. */
  read?: Range;
}

const lastResort = (rules: Rule[]): Rule[] => rules.map((r) => ({ ...r, fb: true }));

/* ------------------------------------------------------------- the hand */

interface View {
  hcp: number;
  len: Record<Suit, number>;
  balanced: boolean;
  /** Balanced, or 5-4-2-2 / 6-3-2-2. */
  semi: boolean;
  /** High cards plus a point for each card over four in a suit. */
  lp: number;
  /** Extra for shortness when raising: void 5, singleton 3, doubleton 1. */
  short(trump: Suit): number;
  /** How many of the top `n` honours (A K Q J 10) are held in the suit. */
  top(s: Suit, n: number): number;
  /** A stopper: A, Kx, Qxx or Jxxx. */
  stop(s: Suit): boolean;
  aces: number;
  /** High-card points held in one suit. */
  pts(s: Suit): number;
}

export function viewOf(cards: readonly Card[]): View {
  const len = suitLengths(cards);
  const pattern = SUITS.map((s) => len[s]).sort((a, b) => b - a).join('');
  const balanced = pattern === '4333' || pattern === '4432' || pattern === '5332';
  const ranks = (s: Suit): number[] => cards.filter((c) => cardSuit(c) === s).map(cardRank);
  const hcp = countHcp(cards);
  return {
    hcp, len, balanced,
    semi: balanced || pattern === '5422' || pattern === '6322',
    lp: hcp + SUITS.reduce((n, s) => n + Math.max(0, len[s] - 4), 0),
    short: (trump) => SUITS.reduce((n, s) => n + (s === trump ? 0 : len[s] === 0 ? 5 : len[s] === 1 ? 3 : len[s] === 2 ? 1 : 0), 0),
    top: (s, n) => ranks(s).filter((r) => r >= 15 - n).length,
    stop: (s) => { const r = ranks(s); return r.includes(14) || (r.includes(13) && r.length >= 2) || (r.includes(12) && r.length >= 3) || (r.includes(11) && r.length >= 4); },
    aces: cards.filter((c) => cardRank(c) === 14).length,
    pts: (s) => ranks(s).reduce((n, r) => n + Math.max(0, r - 10), 0),
  };
}

/* ------------------------------------------------------------ small helpers */

const B = (level: number, strain: Strain): Call => ({ type: 'bid', level, strain });
const DBL: Call = { type: 'double' };
const RDBL: Call = { type: 'redouble' };
const same = (a: Call, b: Call): boolean =>
  a.type === b.type && (a.type !== 'bid' || (b.type === 'bid' && a.level === b.level && a.strain === b.strain));
const isMajor = (s: Strain): s is 'H' | 'S' => s === 'H' || s === 'S';
const isSuit = (s: Strain): s is Suit => s !== 'N';
const MAJORS: Suit[] = ['S', 'H'];
const NAME: Record<Strain, string> = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades', N: 'no-trump' };
/** A bid to be passed says where it means to play. */
const toPlay = (level: number, strain: Strain): string =>
  `To play: ${level === 6 ? 'a small slam' : 'game'} in ${strain === 'N' ? 'no-trump' : NAME[strain]}`;
/**
 * A bid is a jump only when the same suit could have been bid lower. After
 * 1♥ (2♠), 3♥ is the cheapest raise there is, so it is an ordinary one; after
 * 1♥ (2♦) it is a level higher than needed, and that is the jump.
 */
const jumpLevel = (c: Ctx, s: Strain): number | null => {
  const cheap = c.cheapest(s);
  return cheap && cheap < 7 ? cheap + 1 : null;
};

const clamp = (n: number): number => Math.max(0, Math.min(37, n));
const R = (lo: number, hi: number): Range => [clamp(lo), clamp(hi)];
const mid = (r: Range): number => (r[0] + r[1]) / 2;

/* ---------------------------------------------------------- the situation */

interface Told { tag: string; forcing: boolean }

/** Calls in a suit that say nothing about holding it. */
const CUES = ['cue-raise', 'western', 'cue', 'cuebid'];

/** Calls that do not show the suit they name. */
const ARTIFICIAL = new Set([...CUES, 'stayman', 'accept', 'jacoby2nt', 'blackwood', 'waiting', '2c', 'negdbl', 'takeout',
  'penalty', 'rdbl', 'michaels', 'michaels-ask', 'gametry', 'control', 'splinter', 'fsf', 'ingberman', 'relay', 'nt22', 'quant']);
const natural = (tag: string, s: Strain): boolean => isSuit(s) && !ARTIFICIAL.has(tag)
  && !tag.startsWith('aces:') && !tag.startsWith('transfer:') && !tag.startsWith('unusual:') && !tag.startsWith('michaels')
  && (tag !== 'stayans' || isMajor(s));
/** Calls that agree partner's first suit without naming it. */
const SUPPORT = new Set(['jacoby2nt', 'splinter', 'cue-raise']);

/** A first-round control: the ace, or a void. */
const control = (v: View, s: Suit): boolean => v.len[s] === 0 || v.top(s, 1) >= 1;
/** Losers among the first three cards of a suit, counting only the ace, king and queen as winners. */
const losers = (v: View, s: Suit): number => Math.max(0, Math.min(v.len[s], 3) - v.top(s, 3));

/**
 * Which system is being bid. Two-over-one is Standard American with two
 * changes: a new suit at the two level over partner's opening forces to game,
 * and one no-trump over a major is forcing — which is also where its
 * invitational raises go, a jump raise being weak in both systems.
 * Everything else is shared.
 */
export type System = 'sayc' | '2/1';
export const SYSTEM_NAME: Record<System, string> = { sayc: 'SAYC', '2/1': '2/1' };

interface Ctx {
  a: AuctionState;
  me: Seat; pd: Seat; lho: Seat; rho: Seat;
  know: Record<Seat, Shape>;
  told: Told[];
  last: { seat: Seat; level: number; strain: Strain } | null;
  legal(c: Call): boolean;
  /** Everything a seat has called, passes included. */
  by(s: Seat): { e: AuctionEntry; i: number }[];
  /** A seat's bids and doubles. */
  acts(s: Seat): { e: AuctionEntry; i: number }[];
  /** Who made the first bid. */
  opener: Seat | null;
  /** Suits the opponents have bid. */
  theirs: Suit[];
  /** Suits the opponents have bid naturally, as showing that suit. */
  theirNatural: Suit[];
  /** The lowest legal level in a strain, or 0 if there is none. */
  cheapest(strain: Strain): number;
  /** Partner's last call was forcing and the hand between passed. */
  forced: boolean;
  /** The call just before mine, when my right-hand opponent made it. */
  rhoCall: Call | null;
  tagOf(i: number): string;
  sys: System;
  /** Our side has made a call that forces to game. */
  gf: boolean;
  /** I passed before partner opened: nothing I bid now can be game forcing. */
  passedHand: boolean;
}

function makeCtx(a: AuctionState, me: Seat, know: Record<Seat, Shape>, told: Told[], sys: System): Ctx {
  const pd = partnerOf(me);
  const lho = nextSeat(me);
  const rho = partnerOf(lho);
  const idx = a.calls.map((e, i) => ({ e, i }));
  const by = (s: Seat) => idx.filter((x) => x.e.seat === s);
  const acts = (s: Seat) => by(s).filter((x) => x.e.call.type !== 'pass');
  const last = lastBid(a);
  const firstBid = a.calls.find((e) => e.call.type === 'bid');
  const theirs: Suit[] = [];
  const theirNatural: Suit[] = [];
  a.calls.forEach((e, i) => {
    /* A cue of our suit is not a suit of theirs: it says nothing about
       holding it, and treating it as theirs turned our own suit into one we
       had to stop — and made our raise of it read as a cue. */
    if (e.call.type !== 'bid' || sideOf(e.seat) === sideOf(me) || !isSuit(e.call.strain)) return;
    const tag = told[i]?.tag ?? '';
    /* Their bids that truly show the suit named: a bid of one of those by us is a cue. */
    if (natural(tag, e.call.strain) && !theirNatural.includes(e.call.strain)) theirNatural.push(e.call.strain);
    /* Nor is their Michaels a suit of theirs: it shows two others. */
    if (CUES.includes(tag) || tag.startsWith('michaels')) return;
    if (!theirs.includes(e.call.strain)) theirs.push(e.call.strain);
  });
  const legal = (c: Call): boolean => illegalReason(a, me, c) === null;
  const pdLast = by(pd).at(-1);
  const prev = a.calls.at(-1);
  const rhoCall = prev && prev.seat === rho ? prev.call : null;
  return {
    a, me, pd, lho, rho, know, told, last, legal, by, acts,
    opener: firstBid?.seat ?? null,
    theirs, theirNatural,
    cheapest: (strain) => { for (let l = 1; l <= 7; l++) if (legal(B(l, strain))) return l; return 0; },
    forced: !!pdLast && !!told[pdLast.i]?.forcing && (!rhoCall || rhoCall.type === 'pass'),
    rhoCall,
    tagOf: (i) => told[i]?.tag ?? '',
    sys,
    /*
     * A strong two clubs is a hand on its own: once it is opened, the
     * partnership is in for game whatever responder holds. The one exception
     * is opener's 22-24 no-trump rebid, which responder is allowed to pass
     * with a bust — from there the auction is read as a no-trump opening of
     * that strength, and the points decide where it stops.
     */
    gf: (() => {
      const ours = a.calls.map((e, i) => (sideOf(e.seat) === sideOf(me) ? told[i]?.tag ?? '' : null));
      return ours.includes('gf') || (ours.includes('2c') && !ours.includes('nt22'));
    })(),
    passedHand: by(me)[0]?.e.call.type === 'pass',
  };
}

/* ================================================================ OPENING */

/**
 * Which suit to open at the one level.
 *
 * Without a five-card major, 1♦ promises four or more diamonds, so the one
 * hand with only three diamonds and no longer clubs — four spades, four
 * hearts, three diamonds, two clubs — opens 1♣, which can therefore be as
 * short as two cards and is alerted as such. That is the usual modern way;
 * it used to open 1♦ on the three.
 */
function openingSuit(v: View): Suit {
  const { S, H, D, C } = v.len;
  if (S >= 5 || H >= 5) {
    const major: Suit = S >= H ? 'S' : 'H';
    const minor: Suit = D >= C ? 'D' : 'C';
    return v.len[minor] > v.len[major] ? minor : major;
  }
  if (D > C) return D >= 4 ? 'D' : 'C';
  if (C > D) return 'C';
  return D >= 4 ? 'D' : 'C';
}

function opening(c: Ctx): Rule[] {
  const fourth = c.a.calls.length === 3;
  const out: Rule[] = [
    { call: B(2, 'C'), says: 'Strong and artificial: 22 or more points', hcp: R(22, 37), forcing: true, tag: '2c', alert: true },
    { call: B(2, 'N'), says: '20–21 points, balanced', hcp: R(20, 21), when: (v) => v.balanced },
    { call: B(1, 'N'), says: '15–17 points, balanced', hcp: R(15, 17), when: (v) => v.balanced },
  ];
  for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
    const min = isMajor(s) ? 5 : s === 'D' ? 4 : 2;
    const says = s === 'C' ? 'Can be short: two or more clubs, 12–21 points'
      : `${isMajor(s) ? 'Five or more' : 'Four or more'} ${NAME[s]}, 12–21 points`;
    out.push({
      call: B(1, s), says, ...(s === 'C' ? { alert: true } : {}),
      hcp: R(10, 21), read: R(12, 21), len: { [s]: [min, 13] },
      when: (v) => openingSuit(v) === s && (v.hcp >= 12 || (v.hcp >= 10 && v.hcp + twoLongest(v) >= 20))
        && (!fourth || v.hcp >= 12 || v.hcp + v.len.S >= 15),
    });
  }
  if (!fourth) {
    for (const s of ['S', 'H', 'D'] as Suit[]) {
      out.push({
        call: B(2, s), says: `Weak two: six ${NAME[s]}, 5–10 points`, hcp: R(5, 10), len: { [s]: [6, 6] },
        when: (v) => (v.top(s, 3) >= 2 || v.top(s, 5) >= 3) && MAJORS.every((m) => m === s || v.len[m] < 4),
      });
    }
    for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
      out.push({ call: B(4, s), says: `Pre-empt: eight ${NAME[s]}`, hcp: R(4, 10), len: { [s]: [8, 13] }, when: (v) => isMajor(s) && v.top(s, 5) >= 3 });
      out.push({ call: B(3, s), says: `Pre-empt: seven ${NAME[s]}, 5–10 points`, hcp: R(5, 10), len: { [s]: [7, 13] }, when: (v) => v.top(s, 5) >= 3 });
    }
  }
  out.push({ call: PASS, says: 'Not enough to open', hcp: R(0, 12) });
  return out;
}

const twoLongest = (v: View): number => {
  const l = SUITS.map((s) => v.len[s]).sort((a, b) => b - a);
  return (l[0] as number) + (l[1] as number);
};

/* ==================================================== RESPONSES TO NO-TRUMP */

/**
 * Stayman, transfers and the quantitative raises, for any natural no-trump
 * bid that showed `lo`–`hi` points. `level` is the level it was bid at.
 */
function ntResponses(c: Ctx, level: number, lo: number, hi: number): Rule[] {
  const game = 25 - lo;        // points for game opposite a minimum
  const invite = game - 2;     // worth a try
  const quant = 33 - hi;       // slam if partner is maximum
  const slam = 33 - lo;
  const L = level + 1;
  const out: Rule[] = [];
  const fiveMajor = (v: View): Suit | null => (v.len.S >= 5 && v.len.S >= v.len.H ? 'S' : v.len.H >= 5 ? 'H' : null);
  if (c.legal(B(L, 'D'))) {
    out.push({ call: B(L, 'D'), says: 'Transfer: five or more hearts', len: { H: [5, 13] }, when: (v) => fiveMajor(v) === 'H', forcing: true, tag: 'transfer:H', alert: true });
    out.push({ call: B(L, 'H'), says: 'Transfer: five or more spades', len: { S: [5, 13] }, when: (v) => fiveMajor(v) === 'S', forcing: true, tag: 'transfer:S', alert: true });
    out.push({
      /* Over one no-trump there is room to ask and then invite; at the three
         level there is not, so asking at all promises the values for game. */
      call: B(L, 'C'), says: 'Stayman: asks for a four-card major', hcp: R(level === 1 ? invite : game, 37),
      when: (v) => (v.len.H === 4 || v.len.S === 4) && !(v.len.H === 4 && v.len.S <= 3 && v.len.D === 3 && v.len.C === 3 && false),
      forcing: true, tag: 'stayman', alert: true,
    });
  }
  out.push({ call: B(6, 'N'), says: 'To play: enough for a small slam', hcp: R(slam, 37) });
  out.push({ call: B(4, 'N'), says: 'Invites six no-trump: pass with a minimum', hcp: R(quant, slam - 1), tag: 'quant' });
  /* In a forcing auction there is no stopping below game, so three no-trump
     is where a hand with nothing to say belongs, however little it holds. */
  out.push({ call: B(3, 'N'), says: toPlay(3, 'N'), hcp: R(c.gf ? 0 : game, quant - 1) });
  if (level === 1) out.push({ call: B(2, 'N'), says: `Invites game: ${invite}–${game - 1} points`, hcp: R(invite, game - 1), tag: 'invite' });
  if (!c.gf) out.push({ call: PASS, says: `Not enough for game: fewer than ${level === 1 ? invite : game} points`, hcp: R(0, (level === 1 ? invite : game) - 1) });
  return out;
}

/** Partner opened or overcalled 1NT and the next hand came in: bid naturally. */
function ntInterfered(c: Ctx): Rule[] {
  const out: Rule[] = [];
  /*
   * The transfers survive the overcall: two diamonds is still hearts and two
   * hearts still spades. Where their bid has taken the transfer away, a
   * double says it instead — the stolen bid — so the same three messages are
   * always available: two clubs stolen is Stayman, two diamonds the heart
   * transfer, two hearts the spade transfer.
   */
  const theirBid = c.last && sideOf(c.last.seat) !== sideOf(c.me) && c.last.level === 2 ? c.last.strain : null;
  const fiveMajor = (v: View): Suit | null => (v.len.S >= 5 && v.len.S >= v.len.H ? 'S' : v.len.H >= 5 ? 'H' : null);
  const transfer = (call: Call, to: Suit, stolen: boolean): Rule => ({
    call, says: `Transfer: five or more ${NAME[to]}${stolen ? ', made by doubling their bid' : ''}`,
    len: { [to]: [5, 13] }, when: (v) => fiveMajor(v) === to, forcing: true, tag: `transfer:${to}`, alert: true,
  });
  const stayman = (call: Call, stolen: boolean): Rule => ({
    call, says: `Stayman: asks for a four-card major${stolen ? ', made by doubling their bid' : ''}`,
    hcp: R(8, 37), when: (v) => v.len.H === 4 || v.len.S === 4, forcing: true, tag: 'stayman', alert: true,
  });
  if (theirBid === 'D') out.push(transfer(DBL, 'H', true));
  if (theirBid === 'H') out.push(transfer(DBL, 'S', true));
  if (theirBid === 'C') out.push(stayman(DBL, true));
  if (c.cheapest('D') === 2) out.push(transfer(B(2, 'D'), 'H', false));
  if (c.cheapest('H') === 2) out.push(transfer(B(2, 'H'), 'S', false));

  for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
    if (c.theirs.includes(s)) continue;
    const l = c.cheapest(s);
    /* Two diamonds and two hearts are spoken for above, so the only natural
       rescue left at this level is two spades. */
    if (l === 2 && s === 'S') out.push({ call: B(2, s), says: `To play: five or more ${NAME[s]}`, hcp: R(0, 9), len: { [s]: [5, 13] } });
    if (l === 3 && !isMajor(s)) out.push({ call: B(3, s), says: `To play: six or more ${NAME[s]}`, hcp: R(0, 9), len: { [s]: [6, 13] } });
    if (isMajor(s) && c.legal(B(4, s))) out.push({ call: B(4, s), says: toPlay(4, s), hcp: R(10, 37), len: { [s]: [6, 13] } });
  }
  out.push({ call: B(3, 'N'), says: toPlay(3, 'N'), hcp: R(10, 37), when: (v) => c.theirs.every((t) => v.stop(t)) });
  out.push({ call: PASS, says: 'Fewer than 10 points, nothing to show', hcp: R(0, 9) });
  return out;
}

function respondToOne(c: Ctx, x: Suit): Rule[] {
  const out: Rule[] = [];
  const rho = c.rhoCall;
  const overcall = rho?.type === 'bid' ? rho : null;
  const doubled = rho?.type === 'double';
  const need = isMajor(x) ? 3 : x === 'D' ? 4 : 5;
  const lvl = (s: Strain): number => c.cheapest(s);
  /* Two-over-one applies to an unpassed hand in an auction the opponents have stayed out of. */
  const twoOne = c.sys === '2/1' && !c.passedHand && (!rho || rho.type === 'pass');

  if (doubled) out.push({ call: RDBL, says: '10 or more points', hcp: R(10, 37), when: (v) => v.len[x] < need + 1, tag: 'rdbl' });

  if (overcall && isSuit(overcall.strain)) {
    const y = overcall.strain;
    /* Their suit asks for a stopper — and is also the strong raise. */
    out.push(...cueAsks(c, x, 10, need, 13, (v) => isMajor(x) || !MAJORS.some((m) => m !== y && v.len[m] >= 5)));
    /* Four trumps are worth the three level and no more, so the weak raise
       exists only where the jump lands there. Higher, the hand simply passes. */
    const jump = jumpLevel(c, x);
    if (jump === 3) out.push({ call: B(jump, x), says: `Weak jump raise: four or more ${NAME[x]}, fewer than 6 points`, hcp: R(0, 5), len: { [x]: [Math.max(4, need), 13] }, when: (v) => v.short(x) >= 1, tag: 'preempt', alert: true });
    out.push({ call: B(lvl(x), x), says: `Raise: support for ${NAME[x]}, 6–10 points`, hcp: R(5, 10), len: { [x]: [need, 13] }, when: (v) => v.hcp + (v.len[x] >= need ? v.short(x) : 0) >= 6 });
    /* Negative double: the unbid majors, not enough to bid one freely. */
    const unbidMajors = MAJORS.filter((m) => m !== x && m !== y);
    if (unbidMajors.length > 0 && bidValue(overcall.level, y) <= bidValue(2, 'S')) {
      const min = overcall.level === 1 ? 6 : 8;
      const len = Object.fromEntries(unbidMajors.map((m) => [m, [4, 13] as Range]));
      out.push({
        call: DBL, says: `Negative double: four cards in ${unbidMajors.map((m) => NAME[m]).join(' and ')}`, hcp: R(min, 37), len,
        when: (v) => unbidMajors.every((m) => v.len[m] >= 4) && !unbidMajors.some((m) => v.len[m] >= 5 && (lvl(m) === 1 || v.hcp >= 10)),
        forcing: true, tag: 'negdbl', alert: true,
      });
    }
    for (const s of newSuits(x, [y])) {
      const l = lvl(s);
      if (l === 1) out.push({ call: B(1, s), says: `Four or more ${NAME[s]}, 6 or more points`, hcp: R(6, 37), len: { [s]: [4, 13] }, forcing: true, when: (v) => bestNewSuit(v, x, [y], c) === s });
      else if (l === 2) out.push({ call: B(2, s), says: `Five or more ${NAME[s]}, 10 or more points`, hcp: R(10, 37), len: { [s]: [5, 13] }, forcing: true, when: (v) => bestNewSuit(v, x, [y], c) === s });
    }
    out.push({ call: B(3, 'N'), says: 'To play: 13–15 with their suit stopped', hcp: R(13, 15), when: (v) => v.stop(y) });
    out.push({ call: B(2, 'N'), says: '11–12 with their suit stopped', hcp: R(11, 12), when: (v) => v.stop(y), tag: 'invite' });
    if (lvl('N') === 1) out.push({ call: B(1, 'N'), says: '8–10 with their suit stopped', hcp: R(8, 10), when: (v) => v.stop(y) });
    out.push({ call: PASS, says: 'Fewer than 10 points, nothing to show', hcp: R(0, 9) });
    return out;
  }

  /* --- no overcall (they passed or doubled) --- */
  if (isMajor(x)) {
    /* Splinter: a double jump in a new suit is four-card support, game
       values and a singleton or void in the suit named — what opener needs
       to judge slam, since honours there are wasted. */
    if (!doubled && !c.passedHand) {
      for (const t of SUITS) {
        if (t === x) continue;
        const l = lvl(t) + 2;
        if (lvl(t) === 0 || l > 4 || bidValue(l, t) >= bidValue(4, x)) continue;
        out.push({
          call: B(l, t), says: `Splinter: four or more ${NAME[x]}, game values, a singleton or void in ${NAME[t]}`,
          hcp: R(12, 16), len: { [x]: [4, 13], [t]: [0, 1] }, forcing: true, tag: 'splinter', alert: true,
          when: (v) => v.hcp >= 12 && v.hcp + v.short(x) >= 15,
        });
      }
    }
    if (!doubled) out.push({ call: B(2, 'N'), says: `Jacoby: four or more ${NAME[x]}, game values`, hcp: R(13, 37), len: { [x]: [4, 13] }, forcing: true, tag: 'jacoby2nt', alert: true });
    else out.push({ call: B(2, 'N'), says: `A good raise: four or more ${NAME[x]}, 10 or more points`, hcp: R(10, 37), len: { [x]: [4, 13] }, forcing: true, tag: 'cue-raise', alert: true });
    out.push({ call: B(4, x), says: `Pre-emptive: five or more ${NAME[x]}, weak`, hcp: R(0, 9), len: { [x]: [5, 13] }, when: (v) => v.short(x) >= 3 });
    if (lvl(x) === 2) out.push({ call: B(3, x), says: `Weak jump raise: four or more ${NAME[x]}, fewer than 6 points`, hcp: R(0, 5), len: { [x]: [4, 13] }, when: (v) => v.short(x) >= 1, tag: 'preempt', alert: true });
    out.push({ call: B(2, x), says: `Raise: three or more ${NAME[x]}, 6–10 points`, hcp: R(5, 10), len: { [x]: [3, 13] }, when: (v) => { const p = v.hcp + v.short(x); return p >= 6 && p <= 10; } });
  }
  for (const s of newSuits(x, [])) {
    const l = lvl(s);
    if (l === 1) out.push({ call: B(1, s), says: `Four or more ${NAME[s]}, 6 or more points`, hcp: R(6, 37), len: { [s]: [4, 13] }, forcing: true, when: (v) => bestNewSuit(v, x, [], c) === s });
    else if (l === 2 && twoOne) out.push({ call: B(2, s), says: `Game forcing: four or more ${NAME[s]}, 12 or more points`, hcp: R(12, 37), len: { [s]: [s === 'H' ? 5 : 4, 13] }, forcing: true, tag: 'gf', when: (v) => bestNewSuit(v, x, [], c, 12) === s });
    else if (l === 2) out.push({ call: B(2, s), says: `Four or more ${NAME[s]}, 10 or more points`, hcp: R(10, 37), len: { [s]: [s === 'H' ? 5 : 4, 13] }, forcing: true, when: (v) => bestNewSuit(v, x, [], c) === s });
  }
  if (!isMajor(x)) {
    const noMajor = (v: View): boolean => v.len.H < 4 && v.len.S < 4;
    if (lvl(x) === 2) out.push({ call: B(3, x), says: `Weak jump raise: four or more ${NAME[x]}, fewer than 6 points`, hcp: R(0, 5), len: { [x]: [Math.max(5, need), 13] }, when: (v) => v.short(x) >= 1 && noMajor(v), tag: 'preempt', alert: true });
    out.push({ call: B(2, x), says: `Raise: 6–10 points with ${NAME[x]}`, hcp: R(6, 10), len: { [x]: [need, 13] }, when: noMajor });
  }
  out.push({ call: B(3, 'N'), says: '16–18 points, balanced', hcp: R(16, 18), when: (v) => v.balanced });
  if (isMajor(x) && !doubled) {
    /* Game values and nothing to bid naturally: a minor, even on three cards, to keep the bidding open. */
    /* In Standard American an invitational hand with support has no jump raise:
       it bids a new suit and raises next time. */
    const open = 13;
    const supported = (v: View): boolean => c.sys === 'sayc' && v.len[x] >= 3 && v.hcp + v.short(x) >= 11;
    for (const s of ['C', 'D'] as Suit[]) {
      if (lvl(s) === 2) out.push({
        call: B(2, s),
        says: twoOne ? `Game forcing: 13 or more points; may be only three ${NAME[s]}` : `Forcing: 10 or more points; may be only three ${NAME[s]}`,
        hcp: R(twoOne ? 13 : 9, 37), len: { [s]: [3, 13] }, forcing: true, ...(twoOne ? { tag: 'gf' } : {}),
        when: (v) => v.len[s] >= 3 && (s === 'C' ? v.len.C >= v.len.D : true) && (v.hcp >= open || supported(v)),
      });
    }
  }
  if (!isMajor(x) || true) out.push({ call: B(2, 'N'), says: '13–15 points, balanced, forcing to game', hcp: R(13, 15), when: (v) => v.balanced && !isMajor(x), forcing: true });
  if (twoOne && isMajor(x)) out.push({ call: B(1, 'N'), says: 'Forcing: 6–12 points, no suit to show at the one level', hcp: R(6, 12), forcing: true, tag: '1ntf', alert: true });
  out.push({ call: B(1, 'N'), says: '6–10 points, no suit to show at the one level', hcp: R(6, 10) });
  /* 11–12 with nowhere to go: the least misleading thing left. */
  out.push({ call: B(2, 'N'), says: '11–12 points, balanced', hcp: R(11, 12), when: (v) => !isMajor(x) || v.len[x] < 3, tag: 'invite' });
  out.push({ call: PASS, says: 'Fewer than 6 points', hcp: R(0, 5) });
  return out;
}

/**
 * Once partner has bid a suit, a bid of theirs is never natural and never
 * passed. At the two level it is the good raise of partner's suit: limit
 * values or better with support. Above that, up to three spades, it asks
 * partner to bid no-trump with a stopper in their suit: game values without
 * one. Higher than three spades a bid of theirs is a control bid.
 * Where they have bid two suits, the one on the right is the usual choice.
 */
function cueAsks(c: Ctx, p: Suit, raiseMin: number, need: number, gameMin: number,
  raiseWhen?: (v: View) => boolean, enough?: (v: View) => boolean): Rule[] {
  const out: Rule[] = [];
  for (const t of theirSuits(c)) {
    const l = c.cheapest(t);
    if (!l || bidValue(l, t) > bidValue(3, 'S')) continue;
    if (l === 2) {
      out.push({
        call: B(l, t), says: `A good raise of ${NAME[p]}: ${raiseMin} or more points with support`,
        hcp: R(raiseMin, 37), len: { [p]: [need, 13] }, when: (v) => (!raiseWhen || raiseWhen(v)) && (!enough || enough(v)),
        forcing: true, tag: 'cue-raise', alert: true,
      });
    } else {
      out.push({
        call: B(l, t), says: `Cue bid: asks for a stopper in ${NAME[t]} for no-trump`,
        hcp: R(gameMin, 37), when: (v) => !v.stop(t) && (!enough || enough(v)),
        forcing: true, tag: 'western', alert: true,
      });
    }
  }
  return out;
}

/** Their suits, the one on the right first: the usual choice where there are two. */
function theirSuits(c: Ctx): Suit[] {
  const rhoLast = c.acts(c.rho).at(-1)?.e.call;
  const rhoSuit = rhoLast?.type === 'bid' && isSuit(rhoLast.strain) ? rhoLast.strain : null;
  return c.theirs.slice().sort((a, b) => (a === rhoSuit ? -1 : b === rhoSuit ? 1 : c.cheapest(a) - c.cheapest(b)));
}

/** Suits that would be new: not partner's, not theirs. */
const newSuits = (x: Suit, theirs: Suit[]): Suit[] => (['C', 'D', 'H', 'S'] as Suit[]).filter((s) => s !== x && !theirs.includes(s));

/**
 * The suit to respond in: the longest, the higher of two five-card suits, the
 * cheaper of two fours. A suit that has to be bid at the two level needs ten
 * points (and five cards if it is hearts over spades, or after an overcall).
 */
function bestNewSuit(v: View, x: Suit, theirs: Suit[], c: Ctx, twoLevel = 10): Suit | null {
  const able = newSuits(x, theirs).filter((s) => {
    const l = c.cheapest(s);
    if (l === 1) return v.len[s] >= 4 && v.hcp >= 6;
    if (l === 2) return v.hcp >= twoLevel && v.len[s] >= (theirs.length > 0 || (s === 'H' && x === 'S') ? 5 : 4);
    return false;
  });
  if (able.length === 0) return null;
  /* With a major to show at the one level, a weak hand skips the diamonds. */
  const longest = Math.max(...able.map((s) => v.len[s]));
  const cands = able.filter((s) => v.len[s] === longest);
  if (longest >= 5) return cands.sort((p, q) => SUITS.indexOf(q) - SUITS.indexOf(p))[0] as Suit;
  const oneLevel = cands.filter((s) => c.cheapest(s) === 1);
  const pool = oneLevel.length ? oneLevel : cands;
  const majors = pool.filter(isMajor);
  if (v.hcp < 11 && majors.length) return majors.sort((p, q) => SUITS.indexOf(p) - SUITS.indexOf(q))[0] as Suit;
  return pool.sort((p, q) => SUITS.indexOf(p) - SUITS.indexOf(q))[0] as Suit;
}

/* ===================================== RESPONSES TO 2♣, WEAK TWOS, PRE-EMPTS */

function respondTo2C(): Rule[] {
  const out: Rule[] = [];
  for (const s of ['S', 'H'] as Suit[]) out.push({ call: B(2, s), says: `Five or more ${NAME[s]}, 8 or more points`, hcp: R(8, 37), len: { [s]: [5, 13] }, when: (v) => v.top(s, 3) >= 2, forcing: true });
  for (const s of ['D', 'C'] as Suit[]) out.push({ call: B(3, s), says: `Five or more ${NAME[s]}, 8 or more points`, hcp: R(8, 37), len: { [s]: [5, 13] }, when: (v) => v.top(s, 3) >= 2, forcing: true });
  out.push({ call: B(2, 'N'), says: '8 or more points, balanced', hcp: R(8, 37), when: (v) => v.balanced, forcing: true });
  out.push({ call: B(2, 'D'), says: 'Waiting: says nothing about diamonds', hcp: R(0, 37), forcing: true, tag: 'waiting', alert: true });
  return out;
}

function respondToPreempt(c: Ctx, level: number, x: Suit): Rule[] {
  const out: Rule[] = [];
  const game = isMajor(x) ? 4 : 5;
  if (isMajor(x) && level < 4) {
    out.push({ call: B(4, x), says: toPlay(4, x), hcp: R(0, 37), len: { [x]: [2, 13] }, when: (v) => (v.len[x] >= 2 && v.hcp >= 16) || (v.len[x] >= 4 && v.short(x) >= 3) });
  }
  if (!isMajor(x)) out.push({ call: B(3, 'N'), says: toPlay(3, 'N'), hcp: R(16, 37), when: (v) => SUITS.every((s) => s === x || v.stop(s)) && v.len[x] >= 2 });
  const cheap = c.cheapest(x);
  if (level === 2 && cheap && cheap <= 3) {
    const says = cheap > level + 1 ? 'Weak jump raise: support, fewer than 6 points' : 'Raise: support, fewer than 6 points';
    out.push({ call: B(cheap, x), says, hcp: R(0, 13), len: { [x]: [3, 13] }, when: (v) => v.hcp >= 5, tag: 'preempt', ...(cheap > level + 1 ? { alert: true } : {}) });
  }
  void game;
  out.push({ call: PASS, says: 'Fewer than 16 points, nothing to add', hcp: R(0, 15) });
  return out;
}

/* ========================================================== THEY OPENED */

function defensive(c: Ctx): Rule[] {
  const out: Rule[] = [];
  const last = c.last;
  if (!last || sideOf(last.seat) === sideOf(c.me)) return [{ call: PASS, says: 'Pass' }];
  const balancing = c.a.calls.slice(-2).every((e) => e.call.type === 'pass') && c.a.calls.length >= 3;
  const light = balancing ? 3 : 0;
  const theirs = c.theirs;
  const unbid = (['S', 'H', 'D', 'C'] as Suit[]).filter((s) => !theirs.includes(s));

  /* Over their no-trump: a good suit, or a penalty double with a strong hand. */
  if (last.strain === 'N' && theirs.length === 0) {
    if (last.level === 1) out.push({ call: DBL, says: 'Penalty: 16 or more points', hcp: R(16, 37), tag: 'penalty' });
    for (const s of unbid) {
      if (c.cheapest(s) === 2) out.push({ call: B(2, s), says: `Natural: six ${NAME[s]}, or a good five`, hcp: R(9, 15), len: { [s]: [5, 13] }, when: (v) => v.len[s] >= 6 || (v.top(s, 5) >= 3 && v.hcp >= 12) });
    }
    out.push({ call: PASS, says: 'Pass' });
    return out;
  }

  const simple = theirs.length === 1;      // only their opening suit so far
  const t = theirs[0] as Suit;

  if (simple && last.level === 1 && last.strain !== 'N') {
    out.push({ call: B(1, 'N'), says: `${15 - light}–${18 - light} points, balanced, their suit stopped`, hcp: R(15 - light, 18 - light), when: (v) => v.balanced && v.stop(t), tag: 'nt-overcall' });
    /* Michaels: their suit, bid back at once, is never passed. Over a minor
       it shows both majors; over a major, the other major and a minor. */
    if (!isMajor(t)) out.push({ call: B(2, t), says: 'Michaels: five hearts and five spades', hcp: R(7, 37), len: { H: [5, 13], S: [5, 13] }, forcing: true, tag: 'michaels', alert: true });
    else {
      const o: Suit = t === 'H' ? 'S' : 'H';
      out.push({ call: B(2, t), says: `Michaels: five ${NAME[o]} and five cards in a minor`, hcp: R(7, 37), len: { [o]: [5, 13] }, when: (v) => v.len.C >= 5 || v.len.D >= 5, forcing: true, tag: `michaels:${o}`, alert: true });
    }
    const low = unbid.slice().sort((p, q) => SUITS.indexOf(p) - SUITS.indexOf(q)).slice(0, 2) as [Suit, Suit];
    if (!balancing) out.push({ call: B(2, 'N'), says: `Unusual: five ${NAME[low[0]]} and five ${NAME[low[1]]}`, hcp: R(7, 37), len: { [low[0]]: [5, 13], [low[1]]: [5, 13] }, forcing: true, tag: `unusual:${low[0]}${low[1]}`, alert: true });
  }

  /* A hand too strong for a simple overcall doubles first. */
  if (last.level <= 3) {
    const min = (last.level === 1 ? 12 : last.level === 2 ? 13 : 15) - light;
    const len = Object.fromEntries(unbid.map((s) => [s, [3, 13] as Range]));
    out.push({
      call: DBL, says: `Take-out: support for the unbid suits, ${min} or more points`, hcp: R(min, 37), len,
      when: (v) => theirs.every((s) => v.len[s] <= 2 || (v.len[s] === 3 && v.hcp >= 15)) && unbid.every((s) => v.len[s] >= 3)
        && !(unbid.some((s) => isMajor(s) && v.len[s] >= 5 && v.hcp <= 16)),
      forcing: true, tag: 'takeout',
    });
    out.push({ call: DBL, says: 'Take-out: a strong hand', hcp: R(17, 37), len: Object.fromEntries(unbid.map((s) => [s, [2, 13] as Range])), when: (v) => !(v.balanced && v.hcp <= 18 && theirs.every((s) => v.stop(s))), forcing: true, tag: 'takeout' });
    /* Short in an unbid suit, but far too good to pass: with a suit of its own
       or no-trump to bid next. Its own tag keeps the rare shape out of what
       partner reads into a take-out double. */
    if (last.level <= 2) {
      const own = (v: View): boolean => unbid.some((s) => v.len[s] >= 5);
      const stopped = (v: View): boolean => theirs.every((s) => v.stop(s) && v.len[s] <= 4);
      out.push({ call: DBL, says: 'Take-out: a strong hand', hcp: R(17, 37), when: (v) => own(v) || v.hcp >= 20 || (v.hcp >= 18 && stopped(v)), forcing: true, tag: 'strong-takeout' });
    }
  }

  for (const s of unbid.slice().sort((p, q) => SUITS.indexOf(q) - SUITS.indexOf(p))) {
    const l = c.cheapest(s);
    if (!l) continue;
    const best = (v: View): boolean => unbid.every((o) => v.len[o] < v.len[s] || (v.len[o] === v.len[s] && SUITS.indexOf(o) <= SUITS.indexOf(s)));
    if (l === 1) out.push({ call: B(1, s), says: `Overcall: five or more ${NAME[s]}, 8–16 points`, hcp: R(8 - light, 16), len: { [s]: [5, 13] }, when: (v) => best(v) && (v.top(s, 5) >= 2 || v.hcp >= 11) });
    else if (l === 2) out.push({ call: B(2, s), says: `Overcall: five or more ${NAME[s]}, 11–16 points`, hcp: R(11 - light, 16), len: { [s]: [5, 13] }, when: (v) => best(v) && (v.len[s] >= 6 || v.top(s, 5) >= 3) });
    else if (l === 3) out.push({ call: B(3, s), says: `Overcall: six or more ${NAME[s]}, opening values`, hcp: R(12, 17), len: { [s]: [6, 13] }, when: (v) => best(v) && v.top(s, 5) >= 3 });
    /* Weak jump overcalls. */
    if (simple && !balancing && l <= 2 && c.legal(B(l + 1, s))) {
      out.push({ call: B(l + 1, s), says: `Weak jump: ${l === 1 ? 'six' : 'seven'} ${NAME[s]}, 5–10 points`, hcp: R(5, 10), len: { [s]: [l === 1 ? 6 : 7, 13] }, when: (v) => v.top(s, 5) >= 3 && (l === 1 ? v.len[s] === 6 : true) });
    }
  }
  if (simple && last.level === 2) out.push({ call: B(2, 'N'), says: '15–18 points, balanced, their suit stopped', hcp: R(15, 18), when: (v) => v.balanced && v.stop(t), tag: 'nt-overcall' });
  if (simple && last.level === 3) out.push({ call: B(3, 'N'), says: 'To play: their suit stopped', hcp: R(16, 37), when: (v) => v.stop(t) && v.semi });
  out.push({ call: PASS, says: 'Pass' });
  return out;
}

/* ============================================ PARTNER OVERCALLED OR DOUBLED */

function advanceOvercall(c: Ctx, p: Suit, level: number): Rule[] {
  const out: Rule[] = [];
  out.push(...cueAsks(c, p, 11, 3, 14));
  const jump = jumpLevel(c, p);
  if (jump === 3) out.push({ call: B(jump, p), says: 'Weak jump raise: four or more trumps, fewer than 6 points', hcp: R(0, 5), len: { [p]: [4, 13] }, when: (v) => v.short(p) >= 1, tag: 'preempt', alert: true });
  const cheap = c.cheapest(p);
  if (cheap && cheap <= 4) out.push({ call: B(cheap, p), says: `Raise: three or more ${NAME[p]}, 6–10 points`, hcp: R(6, 10), len: { [p]: [3, 13] } });
  void level;
  for (const s of (['S', 'H', 'D', 'C'] as Suit[])) {
    if (s === p || c.theirs.includes(s)) continue;
    const l = c.cheapest(s);
    if (l === 1 || l === 2) out.push({ call: B(l, s), says: `Five or more ${NAME[s]}, ${l === 1 ? 8 : 10} or more points`, hcp: R(l === 1 ? 8 : 10, 16), len: { [s]: [5, 13] }, when: (v) => v.len[p] <= 2 && v.top(s, 5) >= 2 });
  }
  const stopped = (v: View): boolean => c.theirs.every((s) => v.stop(s));
  out.push({ call: B(3, 'N'), says: toPlay(3, 'N'), hcp: R(15, 37), when: stopped });
  out.push({ call: B(2, 'N'), says: '12–14 points, their suit stopped', hcp: R(12, 14), when: stopped, tag: 'invite' });
  if (c.cheapest('N') === 1) out.push({ call: B(1, 'N'), says: '8–11 points, their suit stopped', hcp: R(8, 11), when: stopped });
  out.push({ call: PASS, says: 'Fewer than 11 points, nothing to show', hcp: R(0, 10) });
  return out;
}

function advanceDouble(c: Ctx): Rule[] {
  const out: Rule[] = [];
  const theirs = c.theirs;
  const unbid = (['S', 'H', 'D', 'C'] as Suit[]).filter((s) => !theirs.includes(s));
  const free = c.rhoCall?.type === 'bid';   // the next hand bid, so I need not
  const best = (v: View): Suit => unbid.slice().sort((p, q) => (v.len[q] - v.len[p]) || (Number(isMajor(q)) - Number(isMajor(p))) || (SUITS.indexOf(p) - SUITS.indexOf(q)))[0] as Suit;
  const stopped = (v: View): boolean => theirs.every((s) => v.stop(s));
  const t = theirs[0] as Suit;

  if (!free) out.push({ call: PASS, says: 'Converts the double to penalties', len: { [t]: [5, 13] }, when: (v) => v.len[t] >= 5 && v.top(t, 5) >= 3, tag: 'final' });
  for (const s of MAJORS) {
    if (unbid.includes(s) && c.legal(B(4, s))) out.push({ call: B(4, s), says: toPlay(4, s), hcp: R(11, 37), len: { [s]: [4, 13] }, when: (v) => best(v) === s && (v.len[s] >= 5 || v.hcp >= 13) && v.hcp + v.short(s) >= 13 });
  }
  out.push({ call: B(3, 'N'), says: 'To play: their suit stopped', hcp: R(13, 37), when: (v) => stopped(v) && !MAJORS.some((m) => unbid.includes(m) && v.len[m] >= 4) });
  { const l = c.cheapest(t); if (l && l <= 3) out.push({ call: B(l, t), says: 'Strong: asks the doubler to choose', hcp: R(12, 37), forcing: true, tag: 'cue', alert: true }); }
  for (const s of unbid) {
    const l = c.cheapest(s);
    if (l && c.legal(B(l + 1, s)) && l + 1 <= 3) out.push({ call: B(l + 1, s), says: `Jump: four or more ${NAME[s]}, 9–11 points`, hcp: R(9, 11), len: { [s]: [4, 13] }, when: (v) => best(v) === s, tag: 'invite' });
  }
  out.push({ call: B(2, 'N'), says: '11–12 points, their suit stopped', hcp: R(11, 12), when: stopped, tag: 'invite' });
  if (c.cheapest('N') === 1) out.push({ call: B(1, 'N'), says: '6–10 points, their suit stopped', hcp: R(6, 10), when: (v) => stopped(v) && !MAJORS.some((m) => unbid.includes(m) && v.len[m] >= 4) });
  for (const s of unbid) {
    const l = c.cheapest(s);
    if (!l || l > 3) continue;
    const top = c.legal(B(l + 1, s)) && l + 1 <= 3 ? (free ? 9 : 8) : 11;   // no room to jump: the range stretches
    out.push({ call: B(l, s), says: `${free ? 6 : 0}–${top} points, best suit ${NAME[s]}`, hcp: R(free ? 6 : 0, top), len: { [s]: [free ? 4 : 3, 13] }, when: (v) => best(v) === s });
  }
  if (free) out.push({ call: PASS, says: 'Fewer than 6 points', hcp: R(0, 5) });
  else for (const s of unbid) { const l = c.cheapest(s); if (l) out.push({ call: B(l, s), says: `Has to bid: the best suit is ${NAME[s]}`, when: (v) => best(v) === s, fb: true }); }
  if (free) out.push({ call: PASS, says: 'No good suit to show', fb: true });
  return out;
}

/** Partner showed two suits (Michaels or the unusual no-trump): choose one. */
function advanceTwoSuiter(c: Ctx, suits: Suit[]): Rule[] {
  const out: Rule[] = [];
  const pick = (v: View): Suit => suits.slice().sort((p, q) => (v.len[q] - v.len[p]) || (c.cheapest(p) - c.cheapest(q)) || (SUITS.indexOf(p) - SUITS.indexOf(q)))[0] as Suit;
  for (const s of suits) {
    if (isMajor(s) && c.legal(B(4, s))) out.push({ call: B(4, s), says: toPlay(4, s), hcp: R(12, 37), len: { [s]: [3, 13] }, when: (v) => pick(v) === s });
    const l = c.cheapest(s);
    if (l) out.push({ call: B(l, s), says: `Prefers ${NAME[s]}`, hcp: R(0, 11), when: (v) => pick(v) === s });
  }
  return out;
}

/**
 * Partner's Michaels over a major: the other major and an unknown minor. With
 * three of the major, bid it; without, two no-trump asks which minor.
 */
function advanceMajorMichaels(c: Ctx, o: Suit): Rule[] {
  const out: Rule[] = [];
  if (c.legal(B(4, o))) out.push({ call: B(4, o), says: toPlay(4, o), hcp: R(12, 37), len: { [o]: [3, 13] } });
  if (c.cheapest('N') === 2) out.push({ call: B(2, 'N'), says: 'Asks which minor', len: { [o]: [0, 2] }, forcing: true, tag: 'michaels-ask', alert: true });
  const l = c.cheapest(o);
  if (l) out.push({ call: B(l, o), says: `Prefers ${NAME[o]}`, hcp: R(0, 11) });
  if (l) out.push({ call: B(l, o), says: `Prefers ${NAME[o]}`, fb: true });
  return out;
}

/* ============================================================ LATER ROUNDS */

function rebid(c: Ctx): Rule[] {
  const mine = c.acts(c.me);
  const pds = c.acts(c.pd);
  const pdLast = c.by(c.pd).at(-1);
  const myLast = mine.at(-1) as { e: AuctionEntry; i: number };
  const pdTag = pdLast ? c.tagOf(pdLast.i) : '';
  const myTag = c.tagOf(myLast.i);
  const pdCall = pdLast?.e.call;
  const quiet = !c.rhoCall || c.rhoCall.type === 'pass';

  if (pdTag === 'final') return [{ call: PASS, says: 'Pass' }];
  if (pdCall?.type === 'double' && pdTag === 'penalty') return [{ call: PASS, says: 'Leaves the double in' }];

  /* ---- answers to partner's conventional calls ---- */
  if (pdCall && pdCall.type !== 'pass' && quiet) {
    const myFirst = mine[0]?.e.call;
    const pdFirst = pds[0]?.e.call;
    if (pdTag === 'gametry' && pdCall.type === 'bid' && isSuit(pdCall.strain)) {
      const A = agreedSuit(c);
      if (A) return [...answerTry(c, A, pdCall.strain), ...lastResort(place(c))];
    }
    if (pdTag === 'control') {
      const A = agreedSuit(c);
      if (A) return [...answerControl(c, A), ...lastResort(place(c))];
    }
    if (pdTag === 'splinter' && pdCall.type === 'bid' && isSuit(pdCall.strain) && myFirst?.type === 'bid' && isSuit(myFirst.strain)) {
      return [...answerSplinter(c, myFirst.strain, pdCall.strain), ...lastResort(place(c))];
    }
    if (pdTag === 'reverse' && pdCall.type === 'bid' && isSuit(pdCall.strain) && pdFirst?.type === 'bid' && isSuit(pdFirst.strain)
        && myFirst?.type === 'bid' && isSuit(myFirst.strain)) {
      return [...afterReverse(c, pdFirst.strain, myFirst.strain, pdCall.strain), ...lastResort(place(c))];
    }
    if (pdTag === 'ingberman') return [...answerIngberman(), ...lastResort(place(c))];
    if (pdTag === 'fsf' && pdCall.type === 'bid' && isSuit(pdCall.strain) && mine.length === 2) {
      const [a, b] = mine.map((x) => x.e.call);
      if (a?.type === 'bid' && isSuit(a.strain) && b?.type === 'bid' && isSuit(b.strain) && myFirst && pdFirst?.type === 'bid' && isSuit(pdFirst.strain)) {
        return [...answerFsf(c, a.strain, pdFirst.strain, b.strain, pdCall.strain), ...lastResort(place(c))];
      }
    }
    if (pdTag === 'stayman') {
      /* A stolen-bid double has no level of its own: answer as cheaply as
         the overcall allows. */
      const L = pdCall.type === 'bid' ? pdCall.level : Math.max(c.cheapest('D'), c.cheapest('H'), c.cheapest('S'));
      return [
        { call: B(L, 'H'), says: 'Four hearts', len: { H: [4, 5] }, tag: 'stayans' },
        { call: B(L, 'S'), says: 'Four spades, fewer than four hearts', len: { S: [4, 5], H: [0, 3] }, tag: 'stayans' },
        { call: B(L, 'D'), says: 'No four-card major', len: { H: [0, 3], S: [0, 3] }, tag: 'stayans', alert: true },
      ];
    }
    if (pdTag.startsWith('transfer:')) {
      const s = pdTag.slice(9) as Suit;
      return [{ call: B(c.cheapest(s), s), says: 'Completes the transfer', tag: 'accept' }];
    }
    if (pdTag === 'blackwood') {
      return (['C', 'D', 'H', 'S'] as Suit[]).map((s, n) => ({
        call: B(5, s), says: n === 0 ? 'No ace, or all four' : `${n} ace${n === 1 ? '' : 's'}`, when: (v: View) => v.aces % 4 === n, tag: `aces:${n}`, alert: true,
      }));
    }
    if (pdTag === 'jacoby2nt' && myLast.e.call.type === 'bid' && isSuit(myLast.e.call.strain)) {
      const x = myLast.e.call.strain;
      return [
        { call: B(3, x), says: '18 or more points', hcp: R(18, 21) },
        { call: B(3, 'N'), says: '15–17 points', hcp: R(15, 17) },
        { call: B(4, x), says: 'A minimum opening', hcp: R(0, 14), read: R(12, 14) },
      ];
    }
    /* Opener's 22-24 rebid after two clubs. It is a no-trump opening in all
       but name, so it is answered like one: three clubs asks for a major,
       three of a red suit transfers. Without this, opener heard three clubs
       as a suit of responder's own and passed it. */
    if (pdTag === 'nt22' && pdCall.type === 'bid' && pdCall.strain === 'N') return ntResponses(c, pdCall.level, 22, 24);
    if (pdTag === 'waiting') {
      const out: Rule[] = [
        { call: B(3, 'N'), says: '25–27 points, balanced', hcp: R(25, 27), when: (v) => v.balanced },
        { call: B(2, 'N'), says: '22–24 points, balanced', hcp: R(22, 24), when: (v) => v.balanced, tag: 'nt22' },
      ];
      for (const s of ['S', 'H'] as Suit[]) out.push({ call: B(2, s), says: `Five or more ${NAME[s]}`, len: { [s]: [5, 13] }, when: (v) => openingSuit(v) === s, forcing: true });
      for (const s of ['D', 'C'] as Suit[]) out.push({ call: B(3, s), says: `Five or more ${NAME[s]}`, len: { [s]: [5, 13] }, when: (v) => openingSuit(v) === s, forcing: true });
      out.push({ call: B(2, 'N'), says: '22–24 points, no five-card suit to show', hcp: R(22, 24), tag: 'nt22' });
      return out;
    }
    if (pdTag === 'cue-raise' && myLast.e.call.type === 'bid' && isSuit(myLast.e.call.strain)) {
      const x = myLast.e.call.strain;
      const opened = c.opener === c.me;
      const extra = opened ? 14 : 13;
      const out: Rule[] = [];
      if (isMajor(x)) out.push({ call: B(4, x), says: `Better than a minimum: game in ${NAME[x]}`, hcp: R(extra - 1, 37), when: (v) => v.lp >= extra });
      else out.push({ call: B(3, 'N'), says: 'Better than a minimum: game in no-trump, their suit stopped', hcp: R(extra, 37), when: (v) => c.theirs.every((s) => v.stop(s)) });
      out.push({ call: B(c.cheapest(x), x), says: `A minimum: back to ${NAME[x]}`, hcp: R(0, extra) });
      return out;
    }
    if (pdTag === 'michaels-ask') {
      return [
        { call: B(3, 'C'), says: 'My minor is clubs', len: { C: [5, 13] }, when: (v) => v.len.C >= v.len.D },
        { call: B(3, 'D'), says: 'My minor is diamonds', len: { D: [5, 13] } },
        { call: B(3, 'C'), says: 'My minor is clubs', fb: true },
      ];
    }
    if ((pdTag === 'western' || pdTag === 'cuebid') && pdCall.type === 'bid' && isSuit(pdCall.strain)) {
      const t = pdCall.strain;
      const n = c.cheapest('N');
      /* With a stopper, no-trump: the cheapest, or game with something to spare. */
      const out: Rule[] = [];
      if (n === 2) {
        const extra = c.opener === c.me ? 14 : 13;
        out.push({ call: B(3, 'N'), says: `${NAME[t][0]!.toUpperCase()}${NAME[t].slice(1)} stopped, extra values`, hcp: R(extra, 37), when: (v) => v.stop(t) });
        out.push({ call: B(2, 'N'), says: `${NAME[t][0]!.toUpperCase()}${NAME[t].slice(1)} stopped`, hcp: R(0, extra - 1), when: (v) => v.stop(t) });
      } else if (n === 3) out.push({ call: B(3, 'N'), says: `Three no-trump: ${NAME[t]} stopped`, when: (v) => v.stop(t) });
      /* Without a stopper the hand belongs in a suit, so back to one of ours
         rather than a no-trump neither of us can hold up in. */
      const ourSuits: Suit[] = [];
      for (const x of [...c.acts(c.me), ...c.acts(c.pd)].map((e) => e.e.call)) {
        if (x.type === 'bid' && isSuit(x.strain) && !c.theirs.includes(x.strain) && !ourSuits.includes(x.strain)) ourSuits.push(x.strain);
      }
      /* After the two-level cue, which may be only a raise: with extra values,
         one level more than needed in my own suit — game in a major, a push
         towards it in a minor. Higher, partner has game values already. */
      const own = ourSuits.find((x) => c.acts(c.me).some((e) => e.e.call.type === 'bid' && e.e.call.strain === x));
      if (own && pdCall.level === 2) {
        const l = c.cheapest(own);
        const jump = isMajor(own) ? 4 : l + 1;
        if (l && jump <= 4 && jump > l - (isMajor(own) ? 1 : 0) && c.legal(B(jump, own))) {
          /* Opposite the good raise, an opening with something over a minimum is game in a major. */
          const extra = c.opener === c.me ? 14 : 13;
          out.push({ call: B(jump, own), says: `No stopper in ${NAME[t]}, extra values`, hcp: R(isMajor(own) ? extra - 1 : 15, 37), len: { [own]: [5, 13] }, when: (v) => !v.stop(t) && (isMajor(own) ? v.lp >= extra : v.hcp >= 15) });
        }
      }
      for (const x of ourSuits) {
        const l = c.cheapest(x);
        if (!l || l > 4) continue;
        out.push({ call: B(l, x), says: `No stopper in ${NAME[t]}`, len: { [x]: [4, 13] } });
      }
      for (const x of ourSuits) {
        const l = c.cheapest(x);
        if (l && l <= 4) out.push({ call: B(l, x), says: `No stopper in ${NAME[t]}`, fb: true });
      }
      return [...out, ...lastResort(place(c))];
    }
    if (pdTag === 'cue') {
      /* Partner asked me to pick again after my take-out double. */
      return place(c);
    }
  }
  if (pdCall?.type === 'double' && pdTag === 'negdbl' && quiet) return answerNegativeDouble(c);
  if (pdCall?.type === 'double' && pdTag === 'takeout' && quiet) return advanceDouble(c);

  /* ---- partner answered mine ---- */
  if (myTag === 'ingberman' && pdTag === 'relay') {
    const p1 = pds[0]?.e.call; const p2 = pds[1]?.e.call; const m1 = mine[0]?.e.call;
    if (p1?.type === 'bid' && isSuit(p1.strain) && p2?.type === 'bid' && isSuit(p2.strain) && m1?.type === 'bid' && isSuit(m1.strain)) {
      return [...afterRelay(c, p1.strain, m1.strain, p2.strain), ...lastResort(place(c))];
    }
  }
  if (myTag === 'stayman' && pdTag === 'stayans' && pdCall?.type === 'bid') return afterStayman(c, pdCall);
  if (myTag.startsWith('transfer:') && pdTag === 'accept') return afterTransfer(c, myTag.slice(9) as Suit);
  if (myTag === 'blackwood' && pdTag.startsWith('aces:')) return afterBlackwood(c, Number(pdTag.slice(5)));
  if (myTag === 'takeout' && mine.length === 1 && pdCall?.type === 'bid' && isSuit(pdCall.strain) && pdTag !== 'cue') {
    /* The doubler speaks again only with a hand too good for the first double to have shown. */
    const y = pdCall.strain;
    const out: Rule[] = [];
    if (isMajor(y) && c.legal(B(4, y))) out.push({ call: B(4, y), says: 'Support and 20 or more points', hcp: R(20, 37), len: { [y]: [4, 13] }, when: (v) => v.hcp + v.short(y) >= 21 });
    for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
      const l = c.cheapest(s);
      if (s !== y && !c.theirs.includes(s) && l && l <= 3) out.push({ call: B(l, s), says: `A strong hand with five or more ${NAME[s]}`, hcp: R(17, 37), len: { [s]: [5, 13] }, tag: 'invite' });
    }
    { const l = c.cheapest(y); if (l && l <= 3) out.push({ call: B(l, y), says: 'Support and 16–19 points: invites game', hcp: R(16, 19), len: { [y]: [4, 13] }, when: (v) => v.hcp + v.short(y) >= 17, tag: 'invite' }); }
    { const l = c.cheapest('N'); if (l && l <= 2) out.push({ call: B(l, 'N'), says: '18–20 points, their suit stopped', hcp: R(18, 20), when: (v) => c.theirs.every((t) => v.stop(t)), tag: 'invite' }); }
    if (c.cheapest('N') === 3) out.push({ call: B(3, 'N'), says: 'To play: 18 or more points, their suit stopped', hcp: R(18, 37), when: (v) => c.theirs.every((t) => v.stop(t)) });
    return [...out, ...lastResort(place(c))];
  }
  if (myTag.startsWith('unusual:') || myTag.startsWith('michaels')) return [{ call: PASS, says: 'Pass', when: (v) => v.hcp < 17 }, ...lastResort(place(c))];

  /* ---- the no-trump bidder after an invitation ---- */
  if (pdTag === 'quant') return [{ call: B(6, 'N'), says: 'Accepts the invitation to six: a maximum', when: (v) => v.hcp > mid(c.know[c.me].hcp) }, { call: PASS, says: 'Declines the invitation to six: a minimum' }];

  /* ---- responder's second call: the fourth suit ---- */
  { const f = fourthSuit(c); if (f) return [f, ...place(c)]; }
  /* A second suit of responder's own: forcing, so the same bid is no longer a place to stop. */
  { const f = secondSuit(c); if (f.length) return [...f, ...place(c).filter((r) => !f.some((o) => same(o.call, r.call)))]; }

  /* ---- opener's second call after a natural response ---- */
  if (c.opener === c.me && mine.length === 1 && pds.length === 1 && myLast.e.call.type === 'bid' && myLast.e.call.level === 1
      && isSuit(myLast.e.call.strain) && pdCall?.type === 'bid' && pdTag !== 'negdbl') {
    return [...openerRebid(c, myLast.e.call.strain, pdCall), ...lastResort(place(c))];
  }
  return place(c);
}

function answerNegativeDouble(c: Ctx): Rule[] {
  const out: Rule[] = [];
  const mine = c.acts(c.me)[0]?.e.call;
  const x = mine?.type === 'bid' && isSuit(mine.strain) ? mine.strain : 'C';
  const majors = MAJORS.filter((m) => m !== x && !c.theirs.includes(m));
  for (const m of majors) {
    const l = c.cheapest(m);
    if (!l) continue;
    if (c.legal(B(4, m))) out.push({ call: B(4, m), says: `Four ${NAME[m]}, 19 or more points`, hcp: R(18, 21), len: { [m]: [4, 13] }, when: (v) => v.lp >= 19 });
    if (c.legal(B(l + 1, m))) out.push({ call: B(l + 1, m), says: `Four ${NAME[m]}, 16–18 points`, hcp: R(15, 18), len: { [m]: [4, 13] }, when: (v) => v.lp >= 16, tag: 'invite' });
    out.push({ call: B(l, m), says: `Four ${NAME[m]}, a minimum`, hcp: R(0, 15), read: R(12, 15), len: { [m]: [4, 13] } });
  }
  const stopped = (v: View): boolean => c.theirs.every((s) => v.stop(s));
  out.push({ call: B(3, 'N'), says: '18 or more points, their suit stopped', hcp: R(18, 21), when: stopped });
  if (c.legal(B(3, x)) && c.cheapest(x) <= 2) out.push({ call: B(3, x), says: `Six ${NAME[x]}, 16 or more points`, hcp: R(16, 21), len: { [x]: [6, 13] }, tag: 'invite' });
  if (c.cheapest('N') === 1) out.push({ call: B(1, 'N'), says: '12–14 points, their suit stopped', hcp: R(0, 14), read: R(12, 14), when: stopped });
  out.push({ call: B(c.cheapest(x), x), says: `Five or more ${NAME[x]}, a minimum`, hcp: R(0, 15), read: R(12, 15), len: { [x]: [5, 13] }, when: (v) => v.len[x] >= 5 });
  for (const s of (['C', 'D'] as Suit[])) {
    if (s !== x && !c.theirs.includes(s) && c.cheapest(s) && c.cheapest(s) <= 2) out.push({ call: B(c.cheapest(s), s), says: `Four or more ${NAME[s]}`, len: { [s]: [4, 13] } });
  }
  out.push({ call: B(c.cheapest(x), x), says: `Back to ${NAME[x]}, nothing more to show` });
  return out;
}

function afterStayman(c: Ctx, answer: Call & { type: 'bid' }): Rule[] {
  const pd = c.know[c.pd].hcp;
  const game = 25 - pd[0];
  const L = answer.level;
  const out: Rule[] = [];
  out.push({ call: B(6, 'N'), says: 'To play: enough for a small slam', hcp: R(33 - pd[0], 37), tag: 'final' });
  if (isMajor(answer.strain)) {
    const m = answer.strain;
    out.push({ call: B(4, m), says: 'To play: a fit, and enough for game', hcp: R(game, 37), len: { [m]: [4, 4] }, when: (v) => v.len[m] >= 4 });
    if (L === 2) out.push({ call: B(3, m), says: `Invites game: four ${NAME[m]}`, hcp: R(game - 2, game - 1), len: { [m]: [4, 4] }, when: (v) => v.len[m] >= 4, tag: 'invite' });
  }
  out.push({ call: B(3, 'N'), says: toPlay(3, 'N'), hcp: R(c.gf ? 0 : game, 37) });
  if (L === 2 && !c.gf) out.push({ call: B(2, 'N'), says: `Invites game: ${game - 2}–${game - 1} points`, hcp: R(game - 2, game - 1), tag: 'invite' });
  if (!c.gf) out.push({ call: PASS, says: 'Pass' });
  return out;
}

function afterTransfer(c: Ctx, m: Suit): Rule[] {
  const pd = c.know[c.pd].hcp;
  const game = 25 - pd[0];
  const accepted = c.last?.level ?? 2;
  const out: Rule[] = [];
  out.push({ call: B(6, m), says: 'To play: enough for a small slam', hcp: R(33 - pd[0] - 1, 37), len: { [m]: [6, 13] }, tag: 'final' });
  out.push({ call: B(6, 'N'), says: 'To play: enough for a small slam', hcp: R(33 - pd[0], 37), tag: 'final' });
  out.push({ call: B(4, m), says: 'To play: six or more trumps', hcp: R(game - 1, 37), len: { [m]: [6, 13] } });
  if (accepted === 2) out.push({ call: B(3, m), says: 'Six trumps: invites game', hcp: R(game - 3, game - 2), len: { [m]: [6, 13] }, tag: 'invite' });
  out.push({ call: B(3, 'N'), says: `Exactly five ${NAME[m]}, enough for game: opener chooses which`, hcp: R(c.gf ? 0 : game, 37), len: { [m]: [5, 5] }, tag: 'choice' });
  if (accepted === 2 && !c.gf) out.push({ call: B(2, 'N'), says: `Invites game: exactly five ${NAME[m]}`, hcp: R(game - 2, game - 1), len: { [m]: [5, 5] }, tag: 'invite-choice' });
  if (c.gf) out.push({ call: B(4, m), says: 'To play: six or more trumps', len: { [m]: [6, 13] } });
  else out.push({ call: PASS, says: 'Not enough for game', hcp: R(0, game - 3) });
  return out;
}

function afterBlackwood(c: Ctx, shown: number): Rule[] {
  const fit = findFit(c);
  const strain: Strain = fit ?? 'N';
  return [
    { call: B(6, strain), says: toPlay(6, strain), when: (v) => { const n = shown === 0 && v.aces <= 1 ? 4 : shown; return v.aces + n >= 3; }, tag: 'final' },
    ...(c.legal(B(5, strain)) ? [{ call: B(5, strain), says: 'To play: two aces are missing', tag: 'final' } as Rule] : []),
    { call: PASS, says: 'Content to play here', when: () => c.last?.strain === strain, tag: 'final' },
    { call: B(6, strain), says: toPlay(6, strain), tag: 'final' },
  ];
}

/* ------------------------------------------------------- opener's rebid */

function openerRebid(c: Ctx, x: Suit, r: Call & { type: 'bid' }): Rule[] {
  const out: Rule[] = [];
  const cheap = (s: Strain): number => c.cheapest(s);
  const rTag = c.tagOf((c.by(c.pd).at(-1) as { i: number }).i);

  /* Partner raised. */
  if (r.strain === x) {
    if (rTag === 'preempt') {
      if (isMajor(x) && r.level < 4) out.push({ call: B(4, x), says: `19 or more points: game in ${NAME[x]}`, hcp: R(19, 21) });
      out.push({ call: PASS, says: 'Pass' });
      return out;
    }
    if (r.level === 2) {
      if (isMajor(x)) {
        out.push({ call: B(4, x), says: `19 or more points with the fit: game in ${NAME[x]}`, hcp: R(18, 21), when: (v) => v.lp + (v.short(x) > 2 ? 1 : 0) >= 19 });
        /* Invitational: a new suit asks for help in it, where a weak suit of
           three or more cards would decide whether game makes. */
        out.push(...afterFit(c, x, (v, t) => v.lp >= 16 && v.lp <= 18 && trySuit(c, v, x) === t, () => false)
          .map((r) => ({ ...r, hcp: R(15, 18) })));
        out.push({ call: B(3, x), says: 'Invites game: 16–18 points', hcp: R(15, 18), when: (v) => v.lp >= 16, tag: 'invite' });
      } else {
        out.push({ call: B(3, 'N'), says: '18–19 points, balanced', hcp: R(18, 19), when: (v) => v.balanced });
        out.push({ call: B(2, 'N'), says: 'Invites game: 16–17 points, fairly balanced', hcp: R(16, 17), when: (v) => v.semi, tag: 'invite' });
      }
      out.push({ call: PASS, says: 'A minimum: not enough for game', hcp: R(0, 15), read: R(12, 15) });
    } else if (r.level === 3) {
      if (isMajor(x)) out.push({ call: B(4, x), says: `Accepts the invitation: enough for game in ${NAME[x]}`, hcp: R(13, 21), when: (v) => v.lp >= 14 || v.hcp >= 13 });
      else out.push({ call: B(3, 'N'), says: `Accepts the invitation: enough for game, with nine tricks in no-trump rather than eleven in ${NAME[x]}`, hcp: R(14, 21), when: (v) => v.semi || v.hcp >= 16 });
      out.push({ call: PASS, says: 'Declines the invitation: a minimum', hcp: R(0, 13), read: R(12, 13) });
    } else out.push({ call: PASS, says: 'Pass' });
    return out;
  }

  if (r.strain === 'N') {
    if (r.level === 1) {
      for (const s of SUITS) if (s !== x && SUITS.indexOf(s) > SUITS.indexOf(x)) out.push({ call: B(2, s), says: `Reverse: 17 or more points, four ${NAME[s]}`, hcp: R(17, 21), len: { [s]: [4, 13], [x]: [5, 13] }, when: (v) => v.len[x] > v.len[s], forcing: true, tag: 'reverse' });
      for (const s of SUITS) if (s !== x && SUITS.indexOf(s) < SUITS.indexOf(x)) out.push({ call: B(3, s), says: `Jump shift: 19 or more points, four or more ${NAME[s]}`, hcp: R(19, 21), len: { [s]: [4, 13], [x]: [5, 13] }, when: (v) => !v.semi, forcing: true, tag: c.sys === '2/1' ? 'gf' : '' });
      out.push({ call: B(3, 'N'), says: '19–21 points', hcp: R(19, 21) });
      out.push({ call: B(2, 'N'), says: 'Invites game: 18–19 points', hcp: R(17, 19), when: (v) => v.semi && v.hcp >= 18, tag: 'invite' });
      out.push({ call: B(3, x), says: `Six ${NAME[x]}, 16–18 points`, hcp: R(15, 18), len: { [x]: [6, 13] }, when: (v) => v.lp >= 17, tag: 'invite' });
      const mustBid = rTag === '1ntf';
      for (const s of SUITS) if (s !== x && SUITS.indexOf(s) < SUITS.indexOf(x)) out.push({ call: B(2, s), says: `Four or more ${NAME[s]}`, hcp: R(0, 18), read: R(12, 18), len: { [s]: [4, 13], [x]: [5, 13] }, when: (v) => mustBid || !v.balanced });
      out.push({ call: B(2, x), says: `Six ${NAME[x]}, a minimum`, hcp: R(0, 15), read: R(12, 15), len: { [x]: [6, 13] } });
      if (mustBid) {
        /* Partner's no-trump was forcing: with nothing else to say, the longer minor, even on three cards. */
        out.push({ call: B(2, 'C'), says: 'A minimum; may be only three clubs', hcp: R(0, 16), read: R(12, 16), len: { C: [3, 13] }, when: (v) => v.len.C >= v.len.D });
        out.push({ call: B(2, 'D'), says: 'A minimum; may be only three diamonds', hcp: R(0, 16), read: R(12, 16), len: { D: [3, 13] } });
        out.push({ call: B(2, x), says: `Back to ${NAME[x]}, nothing more to show`, fb: true });
        return out;
      }
      out.push({ call: PASS, says: 'A minimum, balanced', hcp: R(0, 16), read: R(12, 16) });
      return out;
    }
    if (r.level === 2 && rTag !== 'invite') {            // 13–15, forcing to game
      if (isMajor(x)) out.push({ call: B(4, x), says: `Six ${NAME[x]}: game there`, len: { [x]: [6, 13] } });
      out.push({ call: B(6, 'N'), says: toPlay(6, 'N'), hcp: R(20, 21) });
      out.push({ call: B(3, 'N'), says: toPlay(3, 'N') });
      return out;
    }
    if (r.level === 2) {                                   // 11–12, invitational
      out.push({ call: B(3, 'N'), says: 'Accepts the invitation: 14 or more points', hcp: R(14, 21) });
      out.push({ call: PASS, says: 'Declines the invitation: 12–13 points', hcp: R(0, 13), read: R(12, 13) });
      return out;
    }
    if (r.level === 3) { out.push({ call: B(6, 'N'), says: toPlay(6, 'N'), hcp: R(17, 21) }); out.push({ call: PASS, says: 'Pass', hcp: R(0, 16), read: R(12, 16) }); return out; }
  }

  if (!isSuit(r.strain)) return out;
  const y = r.strain;

  /* Partner bid a new suit at the one level: 6 or more, forcing. */
  if (r.level === 1) {
    if (isMajor(y)) {
      out.push({ call: B(4, y), says: 'Four-card support, 19 or more points', hcp: R(18, 21), len: { [y]: [4, 13] }, when: (v) => v.hcp + v.short(y) >= 20 });
      out.push({ call: B(3, y), says: 'Four-card support, 16–18 points', hcp: R(15, 18), len: { [y]: [4, 13] }, when: (v) => v.hcp + v.short(y) >= 16, tag: 'invite' });
      out.push({ call: B(2, y), says: 'Four-card support, a minimum', hcp: R(0, 15), read: R(12, 15), len: { [y]: [4, 13] } });
    }
    for (const s of MAJORS) if (s !== x && s !== y && cheap(s) === 1) out.push({ call: B(1, s), says: `Four or more ${NAME[s]}`, hcp: R(0, 18), read: R(12, 18), len: { [s]: [4, 13] }, forcing: false });
    out.push({ call: B(2, 'N'), says: '18–19 points, balanced', hcp: R(18, 19), when: (v) => v.balanced });
    out.push({ call: B(1, 'N'), says: '12–14 points, balanced', hcp: R(0, 14), read: R(12, 14), when: (v) => v.balanced });
    for (const s of SUITS) if (s !== x && s !== y) out.push({ call: B(3, s), says: `Jump shift: 19 or more points, four ${NAME[s]}`, hcp: R(19, 21), len: { [s]: [4, 13] }, when: (v) => !v.balanced && cheap(s) === 2, forcing: true });
    for (const s of SUITS) if (s !== x && s !== y && SUITS.indexOf(s) > SUITS.indexOf(x) && cheap(s) === 2) out.push({ call: B(2, s), says: `Reverse: 17 or more points, four ${NAME[s]}`, hcp: R(17, 21), len: { [s]: [4, 13], [x]: [5, 13] }, when: (v) => v.len[x] > v.len[s], forcing: true, tag: 'reverse' });
    out.push({ call: B(3, x), says: `Six ${NAME[x]}, 16–18 points`, hcp: R(15, 18), len: { [x]: [6, 13] }, when: (v) => v.lp >= 17, tag: 'invite' });
    for (const s of SUITS) if (s !== x && s !== y && SUITS.indexOf(s) < SUITS.indexOf(x)) out.push({ call: B(2, s), says: `Four or more ${NAME[s]}`, hcp: R(0, 18), read: R(12, 18), len: { [s]: [4, 13], [x]: [4, 13] } });
    out.push({ call: B(2, x), says: `Six ${NAME[x]}, a minimum`, hcp: R(0, 15), read: R(12, 15), len: { [x]: [6, 13] } });
    if (isMajor(y)) out.push({ call: B(2, y), says: 'Three-card support, a minimum', hcp: R(0, 15), read: R(12, 15), len: { [y]: [3, 13] }, when: (v) => v.short(y) >= 3 });
    out.push({ call: B(2, x), says: `Five ${NAME[x]}, a minimum`, hcp: R(0, 15), read: R(12, 15), len: { [x]: [5, 13] } });
    out.push({ call: B(1, 'N'), says: 'A minimum, with nothing else to show', hcp: R(0, 15), read: R(12, 15) });
    return out;
  }

  /* Partner bid a new suit at the two level: 10 or more, forcing. */
  if (r.level === 2 && SUITS.indexOf(y) < SUITS.indexOf(x)) {
    const need = y === 'H' ? 3 : 4;
    if (isMajor(y)) out.push({ call: B(4, y), says: `Support for ${NAME[y]} and extra values`, hcp: R(15, 21), len: { [y]: [need, 13] } });
    out.push({ call: B(3, y), says: `Support for ${NAME[y]}`, hcp: R(0, 16), read: R(12, 16), len: { [y]: [need, 13] }, forcing: true });
    out.push({ call: B(3, 'N'), says: '15 or more points, balanced', hcp: R(15, 19), when: (v) => v.balanced });
    for (const s of SUITS) if (s !== x && s !== y && cheap(s) === 2) {
      const reverse = SUITS.indexOf(s) > SUITS.indexOf(x);
      out.push({ call: B(2, s), says: `Four or more ${NAME[s]}${reverse ? ', extra values' : ''}`, hcp: R(reverse ? 15 : 11, 21), len: { [s]: [4, 13] }, forcing: true });
    }
    out.push({ call: B(3, x), says: `Six ${NAME[x]}, extra values`, hcp: R(15, 21), len: { [x]: [6, 13] }, forcing: true });
    out.push({ call: B(2, 'N'), says: '12–14 points, balanced', hcp: R(0, 14), read: R(12, 14), when: (v) => v.balanced, forcing: true });
    out.push({ call: B(2, x), says: `Rebids ${NAME[x]}, a minimum`, hcp: R(0, 15), read: R(12, 15), len: { [x]: [5, 13] }, forcing: true });
    out.push({ call: B(2, 'N'), says: 'A minimum, with nothing else to show', hcp: R(0, 14), read: R(12, 14), forcing: true });
    return out;
  }
  return out;
}

/* ============================================================ after a fit */

/**
 * The suit our side has agreed on: bid naturally by both of us, or supported
 * by a call that names something else (Jacoby 2NT, a splinter, a cue raise).
 * The latest agreement counts.
 */
function agreedSuit(c: Ctx): Suit | null {
  const side = sideOf(c.me);
  const nat: Record<Seat, Suit[]> = { N: [], E: [], S: [], W: [] };
  let agreed: Suit | null = null;
  c.a.calls.forEach((e, i) => {
    if (sideOf(e.seat) !== side || e.call.type !== 'bid') return;
    const t = c.tagOf(i);
    const p = partnerOf(e.seat);
    if (SUPPORT.has(t)) { const f = nat[p][0]; if (f) agreed = f; return; }
    if (!natural(t, e.call.strain)) return;
    const s = e.call.strain as Suit;
    if (!nat[e.seat].includes(s)) nat[e.seat].push(s);
    if (nat[p].includes(s)) agreed = s;
  });
  return agreed;
}

/** Below three of the agreed major (three no-trump for a minor) a new suit is a game try. */
const tryTop = (A: Suit): number => (isMajor(A) ? bidValue(3, A) : bidValue(3, 'N'));

/** Every other suit's cheapest bid, cheapest first. */
const ladder = (c: Ctx, A: Suit): { s: Suit; l: number }[] =>
  SUITS.filter((s) => s !== A).map((s) => ({ s, l: c.cheapest(s) })).filter((x) => x.l > 0)
    .sort((a, b) => bidValue(a.l, a.s) - bidValue(b.l, b.s));

/** Suits our side has bid naturally: bidding one again still shows it. */
function shownSuits(c: Ctx): Set<Suit> {
  const out = new Set<Suit>();
  c.a.calls.forEach((e, i) => {
    if (sideOf(e.seat) === sideOf(c.me) && e.call.type === 'bid' && natural(c.tagOf(i), e.call.strain)) out.add(e.call.strain as Suit);
  });
  return out;
}

/**
 * Once a suit is agreed, a new suit is never a place to play, and never one
 * to pass. Below three of the agreed major it asks for help there, for game;
 * above that, up to six, it shows the ace or a void there, for slam. The
 * rules are listed whether or not this hand would make the call, so that the
 * same calls made by a person are read the same way.
 */
function afterFit(c: Ctx, A: Suit, robotTry: (v: View, s: Suit) => boolean, robotControl: (v: View, s: Suit) => boolean): Rule[] {
  const out: Rule[] = [];
  /* A suit one of us has already bid is still that suit: opener's rebid of
     the major after a minor is agreed looks for a better game, not help. */
  const shown = shownSuits(c);
  for (const { s, l } of ladder(c, A)) {
    if (shown.has(s)) continue;
    const bv = bidValue(l, s);
    if (bv < tryTop(A)) {
      out.push({ call: B(l, s), says: `Game try: asks for help in ${NAME[s]}`, when: (v) => robotTry(v, s), forcing: true, tag: 'gametry', alert: true });
    } else if (isMajor(A) && bv < bidValue(6, A)) {
      out.push({ call: B(l, s), says: `Control bid: the ace or a void in ${NAME[s]}, slam interest in ${NAME[A]}`, when: (v) => robotControl(v, s), forcing: true, tag: 'control', alert: true });
    }
  }
  return out;
}

/** Which suit to make a game try in: the weakest suit of three or more cards. */
function trySuit(c: Ctx, v: View, A: Suit): Suit | null {
  let best: Suit | null = null;
  const shown = shownSuits(c);
  for (const { s, l } of ladder(c, A)) {
    if (shown.has(s) || bidValue(l, s) >= tryTop(A) || v.len[s] < 3 || losers(v, s) < 2) continue;
    if (!best || losers(v, s) > losers(v, best)) best = s;
  }
  return best;
}

/** Partner asked for help in a suit. */
function answerTry(c: Ctx, A: Suit, s: Suit): Rule[] {
  const shown = c.know[c.me].hcp;
  const pts = (v: View): number => v.hcp + v.short(A);
  const help = (v: View): boolean => losers(v, s) <= 1;
  const accept = (v: View): boolean => (help(v) && pts(v) > shown[0]) || pts(v) > mid(shown);
  const out: Rule[] = [];
  if (isMajor(A)) {
    if (c.legal(B(4, A))) out.push({ call: B(4, A), says: `Accepts the game try: help in ${NAME[s]}, or a maximum`, when: accept });
  } else {
    const ours = new Set<Suit>([A, s]);
    c.a.calls.forEach((e) => { if (sideOf(e.seat) === sideOf(c.me) && e.call.type === 'bid' && isSuit(e.call.strain)) ours.add(e.call.strain); });
    const unbid = SUITS.filter((t) => !ours.has(t));
    if (c.legal(B(3, 'N'))) out.push({ call: B(3, 'N'), says: 'Accepts the game try, with the other suits stopped', when: (v) => accept(v) && unbid.every((t) => v.stop(t)) });
    if (c.legal(B(5, A))) out.push({ call: B(5, A), says: `Accepts the game try: help in ${NAME[s]}`, when: (v) => accept(v) && help(v) });
  }
  const l = c.cheapest(A);
  if (l) out.push({ call: B(l, A), says: `Declines: a minimum without help in ${NAME[s]}` });
  return out;
}

/** Partner showed a control: show mine, sign off, or ask for aces. */
function answerControl(c: Ctx, A: Suit): Rule[] {
  const pd = c.know[c.pd].hcp;
  const me = c.know[c.me].hcp;
  const pts = (v: View): number => Math.max(v.lp, v.hcp + v.short(A));
  const total = (v: View): number => pts(v) + pd[0];
  const asked = [...c.acts(c.me), ...c.acts(c.pd)].some((x) => c.tagOf(x.i) === 'blackwood');
  const out: Rule[] = [];
  if (!asked && c.legal(B(4, 'N'))) out.push({ call: B(4, 'N'), says: 'Blackwood: how many aces?', when: (v) => total(v) >= 33, forcing: true, tag: 'blackwood', alert: true });
  if (c.legal(B(6, A))) out.push({ call: B(6, A), says: toPlay(6, A), when: (v) => total(v) >= 33 && (asked || !c.legal(B(4, 'N'))), tag: 'final' });
  const keen = (v: View): boolean => total(v) >= 30 || pts(v) > mid(me);
  for (const { s, l } of ladder(c, A)) {
    if (bidValue(l, s) >= bidValue(5, A)) break;
    out.push({ call: B(l, s), says: `Control bid: the ace or a void in ${NAME[s]}`, when: (v) => keen(v) && control(v, s), forcing: true, tag: 'control', alert: true });
  }
  const l = c.cheapest(A);
  if (l && l <= 5) out.push({ call: B(l, A), says: 'Signs off: no more to show' });
  else if (l === 6) out.push({ call: B(6, A), says: toPlay(6, A) });
  return out;
}

/**
 * Partner splintered: four-card support, game values, and a singleton or
 * void in the suit bid. Honours there other than the ace are wasted opposite
 * the shortness, so they count for nothing.
 */
function answerSplinter(c: Ctx, x: Suit, short: Suit): Rule[] {
  const eff = (v: View): number => v.hcp - (v.pts(short) - 4 * v.top(short, 1));
  const pdMin = c.know[c.pd].hcp[0];
  const out: Rule[] = [];
  if (c.legal(B(4, 'N'))) out.push({ call: B(4, 'N'), says: 'Blackwood: how many aces?', when: (v) => eff(v) + pdMin >= 32, forcing: true, tag: 'blackwood', alert: true });
  for (const { s, l } of ladder(c, x)) {
    if (s === short || bidValue(l, s) >= bidValue(5, x)) continue;
    out.push({ call: B(l, s), says: `Control bid: the ace or a void in ${NAME[s]}, slam interest`, when: (v) => eff(v) >= 16 && control(v, s), forcing: true, tag: 'control', alert: true });
  }
  out.push({ call: B(c.cheapest(x), x), says: 'No interest in slam' });
  return out;
}

/* =================================================== reverses, fourth suit */

/**
 * Opener reversed (17 or more, forcing). With a weak hand responder bids 2NT,
 * which asks opener to bid 3♣ (Ingberman); responder then passes or picks the
 * part-score. Anything else is natural and forcing to game.
 */
function afterReverse(c: Ctx, x: Suit, y: Suit, z: Suit): Rule[] {
  const out: Rule[] = [];
  const unbid = SUITS.filter((t) => t !== x && t !== y && t !== z);
  if (c.cheapest('N') === 2) out.push({ call: B(2, 'N'), says: 'Ingberman: a weak hand; asks opener to bid 3♣', hcp: R(0, 6), read: R(5, 6), forcing: true, tag: 'ingberman', alert: true });
  const gf = (call: Call, says: string, len: Partial<Record<Suit, Range>>, when?: (v: View) => boolean): void => {
    if (c.legal(call)) out.push({ call, says, hcp: R(7, 37), len, ...(when ? { when } : {}), forcing: true, tag: 'gf' });
  };
  /* Game is on: a major fit first, then no-trump, then the minors. */
  if (isMajor(x)) gf(B(c.cheapest(x), x), `Support for ${NAME[x]}, forcing to game`, { [x]: [3, 13] });
  if (isMajor(z)) gf(B(c.cheapest(z), z), `Four or more ${NAME[z]}, forcing to game`, { [z]: [4, 13] });
  if (c.cheapest('N') <= 3) out.push({ call: B(3, 'N'), says: `To play: 7–12 points, ${unbid.map((t) => NAME[t]).join(' and ')} stopped`, hcp: R(7, 12), when: (v) => unbid.every((t) => v.stop(t)) });
  gf(B(c.cheapest(y), y), `Five or more ${NAME[y]}, forcing to game`, { [y]: [5, 13] });
  if (!isMajor(x)) gf(B(c.cheapest(x), x), `Support for ${NAME[x]}, forcing to game`, { [x]: [4, 13] });
  if (!isMajor(z)) gf(B(c.cheapest(z), z), `Four or more ${NAME[z]}, forcing to game`, { [z]: [4, 13] });
  gf(B(3, 'N'), 'Forcing to game: nothing more to show', {});
  return out;
}

/** Responder bid 2NT over the reverse: 3♣ unless opener has game on its own. */
function answerIngberman(): Rule[] {
  return [
    { call: B(3, 'N'), says: '19 or more points: to play', hcp: R(19, 21) },
    { call: B(3, 'C'), says: 'Completes the relay: bids 3♣ as asked', tag: 'relay', alert: true },
  ];
}

/** Opener did as asked after Ingberman: responder chooses the part-score. */
function afterRelay(c: Ctx, x: Suit, y: Suit, z: Suit): Rule[] {
  const out: Rule[] = [];
  if (x === 'C') out.push({ call: PASS, says: 'To play in clubs', when: (v) => v.len.C >= 2 });
  else out.push({ call: B(3, x), says: `To play in ${NAME[x]}`, when: (v) => v.len[x] >= 2 });
  if (z !== 'C' && z !== x) out.push({ call: B(3, z), says: `To play in ${NAME[z]}`, len: { [z]: [4, 13] } });
  else if (z === 'C') out.push({ call: PASS, says: 'To play in clubs', when: (v) => v.len.C >= 4 });
  if (y !== 'C' && c.legal(B(3, y))) out.push({ call: B(3, y), says: `To play: six or more ${NAME[y]}`, len: { [y]: [6, 13] } });
  out.push({ call: PASS, says: 'Content to play here' });
  return out;
}

/**
 * Responder's second call when opener has bid two suits and responder one:
 * the fourth suit asks opener to describe the hand further. It says nothing
 * about the suit itself, and it is forcing for one round.
 */
function fourthSuit(c: Ctx): Rule | null {
  if (c.opener !== c.pd || c.theirs.length) return null;
  const mine = c.acts(c.me);
  const pds = c.acts(c.pd);
  if (mine.length !== 1 || pds.length !== 2) return null;
  const [p1, p2] = pds as [{ e: AuctionEntry; i: number }, { e: AuctionEntry; i: number }];
  const m1 = mine[0] as { e: AuctionEntry; i: number };
  const suitOf = (a: { e: AuctionEntry; i: number }): Suit | null =>
    a.e.call.type === 'bid' && natural(c.tagOf(a.i), a.e.call.strain) && c.tagOf(a.i) === '' ? a.e.call.strain as Suit : null;
  const x = suitOf(p1); const z = suitOf(p2); const y = suitOf(m1);
  if (!x || !y || !z || new Set([x, y, z]).size !== 3) return null;
  const w = SUITS.find((t) => t !== x && t !== y && t !== z) as Suit;
  const l = c.cheapest(w);
  if (!l || l > 3 || (c.rhoCall && c.rhoCall.type !== 'pass')) return null;
  return {
    call: B(l, w), says: `Fourth suit forcing: asks opener to say more; nothing about ${NAME[w]}`,
    hcp: R(12, 37), forcing: true, tag: 'fsf', alert: true,
    /* Game values opposite any opening, so the partnership need not stop short after the answer. */
    when: (v) => v.hcp >= 13 && !(isMajor(x) && v.len[x] >= 3) && !(isMajor(z) && v.len[z] >= 4)
      && !(v.stop(w) && v.semi) && v.len[y] < 6,
  };
}

/**
 * Responder's second suit, nobody else bidding: natural, and forcing for one
 * round, since a responder who has bid only a suit has not limited the hand.
 * That holds after a 1NT rebid too, where many pairs would let opener pass a
 * suit lower than the first: the owner of this site prefers the force there.
 * A hand that passed at first is limited, and one that has raised, or bid
 * no-trump, has said its strength. The fourth suit has its own rule above.
 */
function secondSuit(c: Ctx): Rule[] {
  if (c.opener !== c.pd || c.passedHand || c.acts(c.lho).length || c.acts(c.rho).length) return [];
  const mine = c.acts(c.me); const pds = c.acts(c.pd);
  if (mine.length !== 1 || pds.length !== 2) return [];
  const [p1, p2, m1] = [pds[0]!, pds[1]!, mine[0]!].map((a) => ({ call: a.e.call, tag: c.tagOf(a.i) }));
  if (p1!.call.type !== 'bid' || p2!.call.type !== 'bid' || m1!.call.type !== 'bid') return [];
  const x = p1!.call.strain; const y = m1!.call.strain; const z = p2!.call.strain;
  if (p1!.call.level !== 1 || !isSuit(x) || !isSuit(y) || x === y || z === y) return [];
  if (p1!.tag || !(m1!.tag === '' || m1!.tag === 'gf') || !(p2!.tag === '' || p2!.tag === 'invite')) return [];
  if (jumpedFirst(m1!.call.level, y, x) || (z !== x && z !== 'N')) return [];
  const out: Rule[] = [];
  for (const w of SUITS) {
    if (w === x || w === y) continue;
    const l = c.cheapest(w);
    if (!l || l > 3 || (z === 'N' && p2!.call.level === 1 && l > 2)) continue;
    const min = l === 2 ? 11 : 13;
    out.push({
      call: B(l, w), says: `Forcing: four or more ${NAME[w]}, ${min} or more points`,
      hcp: R(min, 37), len: { [w]: [4, 13], [y]: [isMajor(y) ? 5 : 4, 13] }, forcing: true,
      /* A robot bids it with a major still to be found, and at the two level
         only: at the three level it is understood, but over many deals the
         room it takes cost more than it found. */
      when: (v) => l === 2 && v.len[y] >= 5 && v.len[w] <= v.len[y] && (isMajor(w) || isMajor(y)) && !findFit(c, v),
    });
  }
  return out;
}
/** Whether a response of `level` in `y` over one of `x` was a jump. */
const jumpedFirst = (level: number, y: Suit, x: Suit): boolean => level > (SUITS.indexOf(y) > SUITS.indexOf(x) ? 1 : 2);

/** Opener's answer to fourth suit forcing. */
function answerFsf(c: Ctx, x: Suit, y: Suit, z: Suit, w: Suit): Rule[] {
  const out: Rule[] = [];
  const at = (t: Strain): number => c.cheapest(t);
  if (at(y) && at(y) <= 3) out.push({ call: B(at(y), y), says: `Three-card support for ${NAME[y]}`, len: { [y]: [3, 13] } });
  if (at('N') && at('N') <= 3) out.push({ call: B(at('N'), 'N'), says: `A stopper in ${NAME[w]}`, when: (v) => v.stop(w) });
  if (at(x) && at(x) <= 3) out.push({ call: B(at(x), x), says: `Six or more ${NAME[x]}`, len: { [x]: [6, 13] } });
  if (at(z) && at(z) <= 3) out.push({ call: B(at(z), z), says: `Five or more ${NAME[z]}`, len: { [z]: [5, 13] } });
  if (at(w) && at(w) <= 3) out.push({ call: B(at(w), w), says: `Four ${NAME[w]} as well`, len: { [w]: [4, 13] } });
  if (at(x)) out.push({ call: B(at(x), x), says: 'Nothing more to show' });
  return out;
}

/* ---------------------------------------------- placing the final contract */

/** The suit to play in: eight cards between the hands, majors first. */
function findFit(c: Ctx, v?: View): Suit | null {
  const mine = c.know[c.me].len;
  const pd = c.know[c.pd].len;
  let best: Suit | null = null;
  let bestN = 0;
  for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
    if (c.theirs.includes(s)) continue;
    const n = (v ? v.len[s] : mine[s][0]) + pd[s][0];
    if (n < 8) continue;
    const score = n + (isMajor(s) ? 10 : 0);
    if (score > bestN) { bestN = score; best = s; }
  }
  return best;
}

/**
 * Past the first round or two, the meanings above have narrowed both hands
 * enough to decide by arithmetic: is there a fit, and are there the points
 * for game or slam opposite the least partner can hold?
 */
function place(c: Ctx): Rule[] {
  const out: Rule[] = [];
  const pd = c.know[c.pd].hcp;
  const me = c.know[c.me].hcp;
  const last = c.last;
  if (!last) return [{ call: PASS, says: 'Pass' }];
  const oursLast = sideOf(last.seat) === sideOf(c.me);
  const pdLast = c.by(c.pd).at(-1);
  const pdTag = pdLast ? c.tagOf(pdLast.i) : '';
  const myLastAct = c.acts(c.me).at(-1);
  const myTag = myLastAct ? c.tagOf(myLastAct.i) : '';
  const fitOf = (v: View): Suit | null => findFit(c, v);
  /* What the hand is worth: shortness counts once a fit is known. */
  const worth = (v: View): number => { const f = fitOf(v); return f && v.len[f] >= 3 ? Math.max(v.lp, v.hcp + v.short(f)) : v.lp; };
  const total = (v: View): number => worth(v) + pd[0];
  const gameIn = (s: Strain): number => (s === 'N' ? 3 : isMajor(s) ? 4 : 5);
  const atGame = oursLast && last.level >= gameIn(last.strain);
  /* A game force is on: nobody passes short of game, whatever the count says. */
  const gf = c.gf && !atGame;
  const strainFor = (v: View): Strain => {
    const f = fitOf(v);
    if (f && isMajor(f)) return f;
    if (f && !v.semi && v.short(f) >= 3) return f;
    return 'N';
  };
  const slack = 2;
  /* Choosing a suit as trumps says something: enough cards in it to make eight with what partner has shown. */
  const fitLen = (s: Suit): Partial<Record<Suit, Range>> => ({ [s]: [Math.max(0, 8 - c.know[c.pd].len[s][0]), 13] });

  /* ---- the opponents hold the contract ---- */
  if (!oursLast) {
    const stillOurs = (v: View): boolean => total(v) >= 25;
    for (const s of ['S', 'H', 'N', 'D', 'C'] as Strain[]) {
      const g = gameIn(s);
      if (c.legal(B(g, s)) && c.cheapest(s) <= g) out.push({ call: B(g, s), says: toPlay(g, s), hcp: R(25 - pd[0] - slack, 37), when: (v) => stillOurs(v) && strainFor(v) === s && (s !== 'N' || c.theirs.every((t) => v.stop(t))) });
    }
    if (last.level >= 3) out.push({ call: DBL, says: 'Penalty: we hold the balance of the points', hcp: R(25 - pd[0], 37), when: (v) => v.hcp + pd[0] >= 25 && c.theirs.includes(last.strain as Suit) ? v.len[last.strain as Suit] >= 2 : v.hcp + pd[0] >= 26, tag: 'penalty' });
    /* Competing for the part-score: as high as the trumps are long. Never in
       a suit of theirs — that bid is the raise below, not a place to play. */
    for (const s of (['S', 'H', 'D', 'C'] as Suit[]).filter((x) => !c.theirs.includes(x))) {
      const l = c.cheapest(s);
      if (!l || l > 3) continue;
      out.push({ call: B(l, s), says: `Competing in ${NAME[s]}`, hcp: R(0, 24 - pd[0]), when: (v) => fitOf(v) === s && v.len[s] + c.know[c.pd].len[s][0] - 6 >= l && worth(v) + mid(pd) >= 17 + l });
    }
    /* Their suit, later in the auction, is still the good raise of ours. */
    const ours = c.acts(c.pd).map((x) => x.e.call).filter((x) => x.type === 'bid' && isSuit(x.strain)).at(-1);
    /* Only with the values for game: the ask is not a way to compete. */
    if (ours?.type === 'bid' && isSuit(ours.strain) && !c.theirs.includes(ours.strain)) out.push(...cueAsks(c, ours.strain, 11, 3, 0, undefined, (v) => total(v) >= 25));
    out.push({ call: PASS, says: 'Pass' });
    return out;
  }

  /* ---- slam ---- */
  const askedAlready = c.acts(c.me).some((x) => c.tagOf(x.i) === 'blackwood') || c.acts(c.pd).some((x) => c.tagOf(x.i) === 'blackwood');
  if (last.level < 6) {
    if (!askedAlready && c.legal(B(4, 'N')) && last.strain !== 'N') {
      out.push({ call: B(4, 'N'), says: 'Blackwood: how many aces?', hcp: R(33 - pd[0] - slack, 37), when: (v) => total(v) >= 33 && !!fitOf(v) && v.hcp + pd[0] >= 29, forcing: true, tag: 'blackwood', alert: true });
    }
    out.push({ call: B(6, 'N'), says: toPlay(6, 'N'), hcp: R(33 - pd[0], 37), when: (v) => v.hcp + pd[0] >= 33 && strainFor(v) === 'N', tag: 'final' });
  }

  /* ---- a suit is agreed: new suits are game tries or controls, never to play ---- */
  const agreed = agreedSuit(c);
  if (agreed) {
    const A = agreed;
    const cued = c.acts(c.me).some((x) => c.tagOf(x.i) === 'control');
    out.push(...afterFit(c, A, () => false, (v, s) => isMajor(A) && !cued && !askedAlready && last.level < 6
      && total(v) >= 31 && total(v) < 33 && fitOf(v) === A && control(v, s) && bidValue(c.cheapest(s), s) < bidValue(5, A)));
  }

  /* ---- an invitation was made: accept with the better half of what I showed ---- */
  if (pdTag === 'invite' || pdTag === 'invite-choice' || pdTag === 'choice') {
    const accept = (v: View): boolean => pdTag === 'choice' || total(v) >= 25 || (worth(v) > mid(me) && worth(v) + mid(pd) >= 24.5);
    const pdSuit = pdTag.endsWith('choice') ? (MAJORS.find((m) => c.know[c.pd].len[m][0] >= 5) ?? null) : null;
    for (const s of ['S', 'H'] as Suit[]) {
      if (c.legal(B(4, s))) out.push({ call: B(4, s), says: `${pdTag === 'choice' ? 'Chooses' : 'Accepts the invitation: enough for'} game in ${NAME[s]}, with a fit`, when: (v) => accept(v) && (pdSuit ? pdSuit === s && v.len[s] >= 3 : strainFor(v) === s) });
    }
    if (c.legal(B(3, 'N')) && last.level <= 3) out.push({ call: B(3, 'N'), says: `Accepts the invitation: enough for game, with ${pdSuit ? `fewer than three ${NAME[pdSuit]}` : 'no eight-card major fit'}, so nine tricks in no-trump`, when: (v) => accept(v) && pdTag !== 'choice' && (!pdSuit || v.len[pdSuit] < 3) });
    for (const s of ['D', 'C'] as Suit[]) if (c.legal(B(5, s))) out.push({ call: B(5, s), says: `Accepts the invitation: enough for game, ${c.legal(B(3, 'N')) ? `but eleven tricks required in ${NAME[s]} vs. just nine in no-trump` : `with ${NAME[s]} as trumps`}`, when: (v) => accept(v) && strainFor(v) === s });
    if (pdSuit && c.cheapest(pdSuit) === 3) out.push({ call: B(3, pdSuit), says: `Declines the invitation, with three-card support for ${NAME[pdSuit]}`, len: { [pdSuit]: [3, 13] } });
    out.push({ call: PASS, says: pdTag === 'choice' ? 'No fit: plays in no-trump' : 'Declines the invitation' });
    return out;
  }

  /* ---- game ---- */
  if (!atGame) {
    for (const s of ['S', 'H'] as Suit[]) {
      if (c.legal(B(4, s))) out.push({ call: B(4, s), says: toPlay(4, s), hcp: R(25 - pd[0] - slack, 32 - pd[0]), len: fitLen(s), when: (v) => (gf || total(v) >= 25) && strainFor(v) === s });
    }
    for (const s of ['S', 'H'] as Suit[]) {
      if (c.legal(B(4, s))) out.push({ call: B(4, s), says: `To play: six or more ${NAME[s]}`, hcp: R(26 - pd[0] - slack, 32 - pd[0]), len: { [s]: [6, 13] }, when: (v) => total(v) >= 26 && !fitOf(v) });
    }
    if (c.legal(B(3, 'N'))) out.push({ call: B(3, 'N'), says: toPlay(3, 'N'), hcp: R(25 - pd[0], 32 - pd[0]), when: (v) => (gf || v.hcp + pd[0] >= 25) && strainFor(v) === 'N' });
    for (const s of ['D', 'C'] as Suit[]) {
      if (c.legal(B(5, s))) out.push({ call: B(5, s), says: toPlay(5, s), hcp: R(27 - pd[0] - slack, 32 - pd[0]), when: (v) => total(v) >= 28 && fitOf(v) === s });
    }
    /* Past three no-trump with the points for game: the best spot left. */
    for (const s of ['S', 'H'] as Suit[]) {
      if (c.legal(B(4, s))) out.push({ call: B(4, s), says: toPlay(4, s), hcp: R(25 - pd[0], 32 - pd[0]), when: (v) => (gf || v.hcp + pd[0] >= 25) && !c.legal(B(3, 'N')) && v.len[s] + c.know[c.pd].len[s][0] >= 7 });
    }
    if (gf) for (const s of ['D', 'C'] as Suit[]) {
      if (c.legal(B(5, s)) && !c.legal(B(3, 'N'))) out.push({ call: B(5, s), says: toPlay(5, s), when: (v) => fitOf(v) === s });
    }

    /* ---- worth a try ---- */
    if (myTag !== 'invite') {
      /* Close to game opposite a minimum — or opposite an average hand, where
         partner's range is still wide. Anything stronger has bid game above. */
      const pdMid = pd[0] + Math.min(pd[1] - pd[0], 8) / 2;
      const near = (v: View): boolean => total(v) >= 23 || worth(v) + pdMid >= 25.5;
      for (const s of ['S', 'H'] as Suit[]) {
        if (c.legal(B(3, s)) && c.cheapest(s) <= 3 && !(last.strain === s && last.level === 3)) out.push({ call: B(3, s), says: `Invites game in ${NAME[s]}`, hcp: R(23 - pd[0] - slack, 24 - pd[0]), len: fitLen(s), when: (v) => near(v) && strainFor(v) === s, tag: 'invite' });
      }
      for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
        if (c.legal(B(3, s)) && c.cheapest(s) <= 3 && !(last.strain === s && last.level === 3) && c.acts(c.me).some((x) => x.e.call.type === 'bid' && x.e.call.strain === s)) {
          out.push({ call: B(3, s), says: `Invites game: six or more ${NAME[s]}`, hcp: R(23 - pd[0] - slack, 24 - pd[0]), len: { [s]: [6, 13] }, when: (v) => near(v), tag: 'invite' });
        }
      }
      if (c.cheapest('N') === 2) out.push({ call: B(2, 'N'), says: 'Invites game in no-trump', hcp: R(23 - pd[0], 24 - pd[0]), when: (v) => near(v) && strainFor(v) === 'N' && v.hcp + pd[0] >= 23, tag: 'invite' });
    }
  }

  /* ---- nothing more to look for: find somewhere to stop ---- */
  const pdBid = pdLast?.e.call.type === 'bid' ? pdLast.e.call : null;
  const canPass = !c.forced && !gf;
  const pdFirst = c.acts(c.pd).find((x) => x.e.call.type === 'bid' && isSuit((x.e.call as { strain: Strain }).strain) && c.know[c.pd].len[(x.e.call as { strain: Suit }).strain][0] >= 3)?.e.call as (Call & { type: 'bid' }) | undefined;
  const playable = (v: View): boolean => !pdBid || last.seat !== c.pd || pdBid.strain === 'N'
    || v.len[pdBid.strain as Suit] + c.know[c.pd].len[pdBid.strain as Suit][0] >= 7;
  if (canPass) out.push({ call: PASS, says: 'Content to play here', hcp: R(0, 22 - pd[0] + slack), when: (v) => atGame || playable(v) });
  for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
    const l = c.cheapest(s);
    if (l && l <= 3) out.push({ call: B(l, s), says: `Prefers ${NAME[s]}`, hcp: R(0, 22 - pd[0] + slack), len: fitLen(s), when: (v) => fitOf(v) === s });
  }
  if (pdFirst && isSuit(pdFirst.strain)) {
    const s = pdFirst.strain;
    const l = c.cheapest(s);
    if (l && l <= 3) out.push({ call: B(l, s), says: `Gives preference to ${NAME[s]}`, hcp: R(0, 22 - pd[0] + slack), when: (v) => v.len[s] >= 3 || (v.len[s] >= 2 && c.know[c.pd].len[s][0] >= 5) });
  }
  const own = c.acts(c.me).find((x) => x.e.call.type === 'bid' && isSuit((x.e.call as { strain: Strain }).strain))?.e.call as (Call & { type: 'bid' }) | undefined;
  if (own && isSuit(own.strain)) {
    const s = own.strain;
    const l = c.cheapest(s);
    if (l && l <= 3) out.push({ call: B(l, s), says: `Six or more ${NAME[s]}, nothing more to show`, len: { [s]: [6, 13] }, when: (v) => v.len[s] >= 6 });
  }
  /* A long suit of one's own that has not been mentioned: to play, when the alternatives are worse. */
  for (const s of ['S', 'H', 'D', 'C'] as Suit[]) {
    if (c.cheapest(s) === 2 && !c.theirs.includes(s) && !c.acts(c.me).some((x) => x.e.call.type === 'bid' && x.e.call.strain === s)) {
      out.push({ call: B(2, s), says: `To play: six or more ${NAME[s]}`, hcp: R(0, 22 - pd[0] + slack), len: { [s]: [6, 13] }, when: (v) => !fitOf(v) && c.know[c.pd].len[s][0] === 0 });
    }
  }
  const n = c.cheapest('N');
  if (n === 1) out.push({ call: B(1, 'N'), says: 'No fit: 6–10 points', hcp: R(6, 10), when: (v) => !playable(v) });
  if (canPass) out.push({ call: PASS, says: 'Pass' });
  /* Forced, with nothing above to say: the cheapest honest thing. */
  const rest: Rule[] = [];
  if (n && n <= 3) rest.push({ call: B(n, 'N'), says: 'Nothing more to show', when: (v) => v.semi || !pdFirst || !isSuit(pdFirst.strain) || v.len[pdFirst.strain] < 2 });
  if (own && isSuit(own.strain) && c.cheapest(own.strain)) rest.push({ call: B(c.cheapest(own.strain), own.strain), says: `Back to ${NAME[own.strain]}, nothing more to show`, when: (v) => v.len[own.strain as Suit] >= 5 });
  if (pdFirst && isSuit(pdFirst.strain) && c.cheapest(pdFirst.strain)) rest.push({ call: B(c.cheapest(pdFirst.strain), pdFirst.strain), says: `Back to ${NAME[pdFirst.strain]}, nothing more to show` });
  if (n) rest.push({ call: B(n, 'N'), says: 'Nothing more to show' });
  out.push(...lastResort(rest));
  return out;
}

/** A bid by `c.me`'s side of a suit the opponents have bid naturally. */
function cuesTheirs(c: Ctx, call: Call): call is Call & { type: 'bid' } {
  return call.type === 'bid' && isSuit(call.strain) && c.theirNatural.includes(call.strain);
}

/* ================================================================ dispatch */

function rulesFor(c: Ctx): Rule[] {
  if (!c.last) return opening(c);
  const mine = c.acts(c.me).length;
  const pds = c.acts(c.pd);
  if (mine > 0) return rebid(c);
  if (pds.length === 0) return defensive(c);
  if (pds.length > 1) return place(c);

  const first = pds[0] as { e: AuctionEntry; i: number };
  const call = first.e.call;
  const tag = c.tagOf(first.i);
  const quiet = !c.rhoCall || c.rhoCall.type === 'pass';
  if (call.type === 'double') {
    if (tag === 'takeout') return advanceDouble(c);
    return [{ call: PASS, says: 'Leaves the double in' }];
  }
  if (call.type !== 'bid') return [{ call: PASS, says: 'Pass' }];

  if (c.opener === c.pd) {
    if (call.strain === 'N') {
      if (!quiet) return ntInterfered(c);
      if (call.level === 1) return ntResponses(c, 1, 15, 17);
      if (call.level === 2) return ntResponses(c, 2, 20, 21);
      return [{ call: PASS, says: 'Pass' }];
    }
    if (tag === '2c') return quiet ? respondTo2C() : [{ call: PASS, says: 'Pass', hcp: R(0, 7) }, ...lastResort(place(c))];
    if (call.level === 1) return respondToOne(c, call.strain);
    return quiet ? respondToPreempt(c, call.level, call.strain) : [{ call: PASS, says: 'Pass' }];
  }
  /* Partner came in over their opening. */
  if (tag === 'nt-overcall') return quiet ? ntResponses(c, call.level, 15, 18) : ntInterfered(c);
  if (tag === 'michaels') return advanceTwoSuiter(c, ['H', 'S']);
  if (tag.startsWith('michaels:')) return advanceMajorMichaels(c, tag.slice(9) as Suit);
  if (tag.startsWith('unusual:')) return advanceTwoSuiter(c, [tag[8] as Suit, tag[9] as Suit]);
  if (isSuit(call.strain)) return advanceOvercall(c, call.strain, call.level);
  return [{ call: PASS, says: 'Pass' }];
}

/* ========================================================= reading and bidding */

const fits = (r: Rule, v: View): boolean => {
  if (r.hcp && (v.hcp < r.hcp[0] || v.hcp > r.hcp[1])) return false;
  if (r.len) for (const s of SUITS) { const x = r.len[s]; if (x && (v.len[s] < x[0] || v.len[s] > x[1])) return false; }
  return !r.when || r.when(v);
};

/** Everything a list of rules for the same call allows, taken together. */
function hull(rules: Rule[]): Shape {
  const out = anyShape();
  out.hcp = [Math.min(...rules.map((r) => (r.read ?? r.hcp)?.[0] ?? 0)), Math.max(...rules.map((r) => (r.read ?? r.hcp)?.[1] ?? 37))];
  for (const s of SUITS) out.len[s] = [Math.min(...rules.map((r) => r.len?.[s]?.[0] ?? 0)), Math.max(...rules.map((r) => r.len?.[s]?.[1] ?? 13))];
  return out;
}

function narrow(a: Shape, b: Shape): Shape {
  const cut = (x: Range, y: Range): Range => { const lo = Math.max(x[0], y[0]); const hi = Math.min(x[1], y[1]); return lo <= hi ? [lo, hi] : y; };
  return { hcp: cut(a.hcp, b.hcp), len: { C: cut(a.len.C, b.len.C), D: cut(a.len.D, b.len.D), H: cut(a.len.H, b.len.H), S: cut(a.len.S, b.len.S) } };
}

export interface Reading {
  /** What each seat's calls have shown. */
  know: Record<Seat, Shape>;
  /** One entry per call made: what it meant, in words, or '' if the system has no reading of it. */
  says: string[];
  told: Told[];
}

/** Read an auction: what every call showed, as this system understands it. */
export function readAuction(a: AuctionState, sys: System = 'sayc'): Reading {
  const know: Record<Seat, Shape> = { N: anyShape(), E: anyShape(), S: anyShape(), W: anyShape() };
  const told: Told[] = [];
  const says: string[] = [];
  for (let i = 0; i < a.calls.length; i++) {
    const e = a.calls[i] as AuctionEntry;
    const prefix: AuctionState = { dealer: a.dealer, calls: a.calls.slice(0, i) };
    const c = makeCtx(prefix, e.seat, know, told, sys);
    const all = rulesFor(c).filter((r) => same(r.call, e.call));
    const proper = all.filter((r) => !r.fb);
    const pool = proper.length ? proper : all;
    /* The first rule for a call is what it most likely means. Later rules of
       the same kind widen it; rules of another kind are a different message. */
    const match = pool.filter((r) => (r.tag ?? '') === (pool[0]?.tag ?? ''));
    if (match.length > 0) {
      know[e.seat] = narrow(know[e.seat], hull(match));
      const first = match[0] as Rule;
      told.push({ tag: first.tag ?? '', forcing: !!first.forcing });
      says.push(first.says);
    } else {
      /* Off the system. Two calls are worth a guess even so. */
      let tag = '';
      if (e.call.type === 'bid' && e.call.level === 4 && e.call.strain === 'N') {
        const pdPrev = c.by(c.pd).at(-1)?.e.call;
        tag = pdPrev?.type === 'bid' && pdPrev.strain === 'N' ? 'quant' : 'blackwood';
      } else if (e.call.type === 'double') {
        tag = c.last && c.last.level <= 2 && c.acts(c.pd).length === 0 ? 'takeout' : 'penalty';
      } else if (cuesTheirs(c, e.call)) {
        /* A bid of their suit is never a place to play: up to three spades
           it asks for a stopper, higher it is a control. Either way, forcing. */
        tag = bidValue(e.call.level, e.call.strain) <= bidValue(3, 'S') ? 'western' : 'cuebid';
      }
      told.push({ tag, forcing: tag === 'blackwood' || tag === 'takeout' || tag === 'western' || tag === 'cuebid' });
      says.push('');
    }
  }
  return { know, says, told };
}

export interface Chosen { call: Call; says: string; alert: boolean }

/** The system's call for this hand, with what it shows. */
export function chooseSayc(hand: readonly Card[], a: AuctionState, seat: Seat, sys: System = 'sayc'): Chosen {
  const read = readAuction(a, sys);
  const c = makeCtx(a, seat, read.know, read.told, sys);
  const v = viewOf(hand);
  /* Partner has bid their suit and the next hand passed: that is never
     where we play, so a robot does not pass it. */
  const pdLast = c.by(c.pd).at(-1)?.e.call;
  const noPass = !!pdLast && cuesTheirs(c, pdLast) && (!c.rhoCall || c.rhoCall.type === 'pass');
  const rules = rulesFor(c).filter((r) => !noPass || r.call.type !== 'pass');
  for (const r of rules) {
    if (!c.legal(r.call) || !fits(r, v)) continue;
    /* A last resort must not borrow a call that partner would read as one of
       the system's proper meanings — a meaning this hand has just failed. */
    if (r.fb && rules.some((o) => !o.fb && same(o.call, r.call))) continue;
    return { call: r.call, says: r.says, alert: !!r.alert };
  }
  /* Nothing fits. Pass, unless partner's call was forcing: then the cheapest bid in partner's suit or no-trump. */
  if (c.forced || noPass) {
    for (const r of rules) if (r.fb && c.legal(r.call) && r.call.type === 'bid') return { call: r.call, says: r.says, alert: false };
  }
  if (noPass) {
    /* Nothing listed at all: the cheapest no-trump, or the cheapest bid there is. */
    for (const s of ['N', 'C', 'D', 'H', 'S'] as Strain[]) { const l = c.cheapest(s); if (l) { const call = B(l, s); if (s === 'N' || SUITS.every((x) => c.cheapest(x) === 0 || bidValue(c.cheapest(x), x) >= bidValue(l, s))) return { call, says: s === 'N' ? 'Nothing more to show' : 'Nothing more to show: the cheapest bid', alert: false }; } }
  }
  return { call: PASS, says: 'Pass', alert: false };
}

/**
 * Whether another call was close to being the system's: it fits the hand too,
 * lower down the list, or it would with a point more or less.
 */
export function nearlyChosen(hand: readonly Card[], a: AuctionState, seat: Seat, call: Call, sys: System = 'sayc'): boolean {
  const read = readAuction(a, sys);
  const c = makeCtx(a, seat, read.know, read.told, sys);
  const v = viewOf(hand);
  const mine = rulesFor(c).filter((r) => !r.fb && same(r.call, call));
  return [0, 1, -1].some((d) => mine.some((r) => fits(r, { ...v, hcp: v.hcp + d, lp: v.lp + d })));
}

/** Drop-in for the robot: just the call. */
export function chooseCall(hand: readonly Card[], a: AuctionState, seat: Seat): Call {
  return chooseSayc(hand, a, seat).call;
}

/* Not all that needs saying is an alert by the book: these, too, are more than what the bid looks like. */
const TELLING = /^Blackwood|^(Game f|F)orcing|may be only|topper in|^My minor|^Weak jump/;

/**
 * Whether an explanation says only what the call looks like, as "Raise: three
 * or more hearts" does of two hearts, and "Transfer" does not of two diamonds.
 * Two clubs, Stayman, counts as obvious too: every player knows it.
 * Undefined where the words are not the system's: somebody typed them.
 */
export function isObvious(before: AuctionState, seat: Seat, call: Call, says: string, sys: System = 'sayc'): boolean | undefined {
  const read = readAuction(before, sys);
  const found = rulesFor(makeCtx(before, seat, read.know, read.told, sys)).filter((r) => same(r.call, call) && r.says === says);
  if (found.length === 0) return undefined;
  if (call.type === 'bid' && call.level === 2 && call.strain === 'C' && found.every((r) => r.tag === 'stayman')) return true;
  return !found.some((r) => r.alert) && !TELLING.test(says);
}
