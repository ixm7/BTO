/**
 * Looking back over the boards, in the two views a scorecard has: every board
 * you played at your own table, or every table's result on one board. Both
 * read in the same columns — what we scored, what they scored, and our
 * percentage — so switching between them does not change how the
 * numbers are read. The deal sits underneath, with the bidding that produced
 * whichever line is selected.
 */
import { STRAINS, SUIT_SYMBOLS, cardSuit, rankChar, sideOf, sortForDisplay, type Card, type Seat } from '../engine/cards';
import { dealerForBoard, isVulnerable, type Vulnerability } from '../engine/deal';
import { callToString, type Call } from '../engine/bidding';
import { boardComplete, cardImps, cardTotal, impText, pairAt, reviewBoard, scorecard, type TravellerRow } from '../tournament/review';
import { boardFor, pairName, standings, type BoardResult, type TState } from '../tournament/state';
import { ddPercents, overTarget, parOf, readResult, type DdRecord } from '../tournament/doubleDummy';
import { ddFailed, ddRetry, ddTricks } from './ddClient';
import { contractButton, lineMiddle, lineOn, linePanel, lineSuit, squareButton, type Line } from './lineView';
import { checkBidding, lessonFor, type BiddingCheck } from '../tournament/bidCheck';
import { SYSTEM_NAME, type System } from '../engine/sayc';
import { h } from './dom';

const SEAT_NAMES: Record<Seat, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
const isRed = (s: string): boolean => s === 'H' || s === 'D';
const SUIT_ORDER = ['S', 'H', 'D', 'C'] as const;

export type RecordsMode = 'mine' | 'others';

export interface RecordsView {
  /** The board whose deal is shown, and whose tables are listed. */
  board: number | null;
  /** Which table's bidding is shown with the deal. */
  table: number | null;
  mode: RecordsMode;
  /** The reader's own place in their pair, for the check of their bidding; null if it is not known. */
  me?: 0 | 1 | null;
  /** What to check it against, and whether that is open. */
  system?: System;
  checking?: boolean;
}

export interface RecordsHandlers {
  pickBoard(board: number): void;
  pickTable(table: number): void;
  setMode(mode: RecordsMode): void;
  /** Open or close the check of one's own bidding, or change the system. */
  check?(open: boolean, system: System): void;
  /** Go to a lesson; absent where the page cannot be left. */
  openLesson?(id: string): void;
  /** The picture of a line of play, for a reader who has not tried one. */
  showLineExample(): void;
}

/** One hand written the way a hand record prints it: a line per suit. */
function handBlock(cards: readonly Card[], seat: Seat, highlight: boolean, vul: boolean, line?: Line | null): HTMLElement {
  const label = SEAT_NAMES[seat];
  const lines = SUIT_ORDER.map((suit) => {
    if (line) return h(`div.hl${isRed(suit) ? '.r' : ''}`, h('span.hs', SUIT_SYMBOLS[suit]), lineSuit(cards, seat, suit, line));
    const inSuit = sortForDisplay(cards.filter((c) => cardSuit(c) === suit));
    const ranks = inSuit.map((c) => (rankChar(c) === 'T' ? '10' : rankChar(c))).join('');
    return h(`div.hl${isRed(suit) ? '.r' : ''}`, h('span.hs', SUIT_SYMBOLS[suit]), h('span.hr', ranks || '—'));
  });
  return h(`div.handblock${highlight ? '.me' : ''}${line && line.play.cardsPlayed < 52 && line.play.turn === seat ? '.turn' : ''}`,
    h(`div.hname${vul ? '.vul' : ''}`, { title: vul ? `${label} is vulnerable` : '' }, label), ...lines);
}

/**
 * The auction as it was bid, in seat columns. Vulnerable sides wear the red
 * over their column, as at the table and as a hand record prints it: without
 * it the bidding cannot be read for what it risked.
 */
export function auctionTable(calls: readonly { seat: Seat; call: Call; alert?: string }[],
  vul: Vulnerability, noted: number | null = null): HTMLElement {
  const order: Seat[] = ['W', 'N', 'E', 'S'];
  const cells: HTMLElement[] = [];
  if (calls.length > 0) {
    for (let i = 0; i < order.indexOf(calls[0]!.seat); i++) cells.push(h('td', ''));
    for (const [i, e] of calls.entries()) {
      const c = e.call;
      const red = c.type === 'bid' && isRed(c.strain);
      const text = c.type === 'bid' ? `${c.level}${SUIT_SYMBOLS[c.strain]}` : callToString(c);
      const kind = c.type === 'bid' ? '.call-bid' : '.call-pass';
      cells.push(h(`td${kind}${red ? '.r' : ''}${e.alert ? '.alerted' : ''}${i === noted ? '.noted' : ''}`, e.alert ? { 'data-tip': e.alert, 'aria-label': e.alert } : {}, text));
    }
  }
  const rows: HTMLElement[] = [];
  for (let i = 0; i < cells.length; i += 4) rows.push(h('tr', cells.slice(i, i + 4)));
  const red = (s: Seat): boolean => isVulnerable(vul, s === 'N' || s === 'S' ? 'NS' : 'EW');
  return h('div.auction.review-auction', h('table',
    h('thead', h('tr', order.map((s) => h(`th${red(s) ? '.vul' : ''}`,
      { title: red(s) ? `${SEAT_NAMES[s]} is vulnerable` : '' }, s)))),
    h('tbody', rows.length ? rows : [h('tr', h('td', { colSpan: 4 }, 'No bidding recorded'))])));
}

/** A score read from the viewer's own direction, as a scorecard keeps it. */
function fromOurSide(result: BoardResult, weAreNS: boolean, nsMp: number, top: number) {
  const ourScore = weAreNS ? result.nsScore : -result.nsScore;
  const ourMp = weAreNS ? nsMp : top - nsMp;
  const pct = top === 0 ? 50 : Math.round((ourMp / top) * 1000) / 10;
  return {
    we: ourScore > 0 ? String(ourScore) : '',
    they: ourScore < 0 ? String(-ourScore) : '',
    wePct: `${pct}%`,
  };
}

/** "2nd", "3rd": a rank as it is read aloud. */
const ordinal = (n: number): string => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th'
    : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
};

/**
 * The four hands as a hand record prints them, with the board between them.
 * Used by the records, and by the table at the end of a board, where it is
 * the one look everybody gets at what the other three were holding.
 */
export function dealDiagram(o: {
  hands: Record<Seat, readonly Card[]>; board: number; dealer: Seat; vul: Vulnerability;
  /** "NS", "EW" or "": the hands this reader held, marked with a halo. */
  ourSeats: string;
  /** Anything to add under the board's own particulars, such as the result. */
  foot?: (HTMLElement | null)[] | null;
  /** Set while a line of play is being walked through: the hands are then the cards to play. */
  line?: Line | null;
}): HTMLElement {
  const red = (seat: Seat): boolean => isVulnerable(o.vul, seat === 'N' || seat === 'S' ? 'NS' : 'EW');
  return h(`div.deal${o.line ? '.lining' : ''}`,
    h('div.d-top', handBlock(o.hands.N, 'N', o.ourSeats.includes('N'), red('N'), o.line)),
    h('div.d-left', handBlock(o.hands.W, 'W', o.ourSeats.includes('W'), red('W'), o.line)),
    h('div.d-mid',
      h('div', h('b', `Board ${o.board}`)),
      h('div.muted', `Dealer ${SEAT_NAMES[o.dealer]}`),
      h('div.muted', `Vul ${o.vul}`),
      ...(o.foot ?? [])),
    h('div.d-right', handBlock(o.hands.E, 'E', o.ourSeats.includes('E'), red('E'), o.line)),
    h('div.d-bottom', handBlock(o.hands.S, 'S', o.ourSeats.includes('S'), red('S'), o.line)));
}

const SOLVER_TIP = [
  'Double Dummy Solver Box',
  'The table: each number is the tricks that player would take as declarer (N, S, E or W) with that suit as trumps. '
    + 'For example, 10 in the E row under \u2660 means East makes 4\u2660 exactly.',
  'Par: the result when both sides also bid perfectly, so that neither could do better by bidding on. '
    + 'It takes in the vulnerability, who dealt, and sacrifices: going down doubled when that costs less than the other side\u2019s contract.',
  'Par Score: plus is good for North-South, minus is good for East-West.',
  'Par contract: who plays it and what. \u201cEW\u201d means either of them can; \u201cx\u201d is doubled; +1 or -1 is tricks over or under.',
  'Lines of play: click any blue number (seven tricks or more) to play that contract through, card by card, with the tricks each card leads to.',
].join('\n\n');

/**
 * What each hand could make in each strain with every card on view, and the
 * par that comes of it: the box a printed hand record has in its corner.
 */
function solverBox(hands: Record<Seat, readonly Card[]>, dealer: Seat, vul: Vulnerability, line: Line | null, result: string | null, showExample: () => void): HTMLElement {
  const bid = result === null ? null : readResult(result);
  const tricks = ddTricks(hands);
  const par = tricks && parOf(tricks, dealer, vul);
  const rows: Seat[] = ['N', 'S', 'E', 'W'];
  return h('div.ddblock', { 'data-tip': SOLVER_TIP, 'data-tip-tap': '', 'data-tip-terms': '' },
    ddFailed() ? null : h('div.linehint', 'Click a blue number ',
      bid && result ? ['or ', contractButton(hands, bid.square, result.split(' ')[0] as string), ' '] : null, 'to ', h('a', {
      href: new URL('./solver-line-of-play.png', document.baseURI).href,
      onclick: (e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); showExample(); },
    }, 'play with solver hints'), '.'),
    h('div.ddtable-wrap', h('table.ddtable', { 'aria-label': 'Double dummy tricks by declarer and strain' },
      h('thead', h('tr', h('td', ''), STRAINS.map((s) => h(`th${isRed(s) ? '.r' : ''}`, { scope: 'col' }, SUIT_SYMBOLS[s])))),
      h('tbody', rows.map((d) => h('tr', h('th', { scope: 'row', 'aria-label': SEAT_NAMES[d] }, d),
        STRAINS.map((s) => h('td', tricks ? squareButton(hands, `${d}${s}`, tricks[`${d}${s}`] as number, line) : ddFailed() ? '\u2014' : '\u00b7')))))),
      tricks || ddFailed() ? null : h('span.ddspin', { 'aria-hidden': 'true' })),
    par
      ? [h('div.par', `Par Score: ${par.score}`),
         h('div.par', 'Par: ', par.contracts.length ? par.contracts.map((c, i) => [i ? ', ' : '', h('span', c.replace(/ /g, '\u00a0'))]) : 'Passed out')]
      : h('div.muted', ddFailed() ? ['The solver stopped. ', h('button.link', { type: 'button', onclick: ddRetry }, 'Try Again')] : 'Solving\u2026'));
}

const DD_OF = 'of Double Dummy result for the contract played';

/** The heading of a column that measures results against the solver. */
export function ddHead(): HTMLElement {
  const tip = `Exceeded | Met | Fell Short\n${DD_OF}`;
  return h('th.dd', h('span', { 'data-tip': tip, 'data-tip-keys': 'dd-over dd-met dd-short', 'aria-description': tip }, 'Solver'));
}

const ddSolving = (): HTMLElement =>
  h('td.dd', h('div.ddbar.solving', { role: 'img', 'data-tip': 'The solver is working through the boards.', 'aria-label': 'Solving' }));
const ddNothing = (): HTMLElement =>
  h('td.dd', h('span.muted', { 'data-tip': 'No contract here to compare with the double dummy result.' }, '\u2014'));

/** One pair's boards as a bar: past the target, on it, and short of it. Null while they are worked out. */
export function ddCell(r: DdRecord | null | undefined): HTMLElement {
  if (r === null) return ddSolving();
  const pct = r && ddPercents(r);
  if (!r || !pct) return ddNothing();
  const tip = `${pct[0]}% Exceeded | ${pct[1]}% Met | ${pct[2]}% Fell Short\n${DD_OF}`;
  const part = (cls: string, n: number): HTMLElement | null => (n ? h(`i.${cls}`, { style: `flex-grow:${n}` }) : null);
  return h('td.dd', h('div.ddbar', { role: 'img', 'data-tip': tip, 'data-tip-keys': 'dd-over dd-met dd-short', 'aria-label': tip },
    part('dd-over', r.exceeded), part('dd-met', r.met), part('dd-short', r.short)));
}

/** One result against the solver, in tricks for one side: null while it is worked out, undefined with nothing to say. */
function ddOver(state: TState, r: BoardResult, side: 'NS' | 'EW'): number | null | undefined {
  const got = readResult(r.text);
  if (!got) return undefined;
  const target = ddTricks(boardFor(state.config, r.board), [got.square])?.[got.square];
  if (target === undefined) return ddFailed() ? undefined : null;
  return overTarget(r.text, side, target) ?? undefined;
}

/** That, as a number in the colour the bars give it. */
function ddBoardCell(state: TState, r: BoardResult, side: 'NS' | 'EW', we: boolean): HTMLElement {
  const n = ddOver(state, r, side);
  if (n === null) return ddSolving();
  if (n === undefined) return ddNothing();
  const got = readResult(r.text)!;
  const target = got.took - (sideOf(got.square[0] as Seat) === side ? n : -n);
  const who = we ? 'Your side' : side === 'NS' ? 'North-South' : 'East-West';
  const by = `${Math.abs(n)} trick${Math.abs(n) === 1 ? '' : 's'}`;
  const tip = `${n === 0 ? `${who} met the double dummy result.` : `${who} did ${by} ${n > 0 ? 'better' : 'worse'} than double dummy.`}\n`
    + `Declarer took ${got.took}; double dummy is ${target}.`;
  return h('td.dd', h(`span.ddn.${n > 0 ? 'dd-over' : n < 0 ? 'dd-short' : 'dd-met'}`, { 'data-tip': tip, 'aria-label': tip },
    n === 0 ? '=' : n > 0 ? `+${n}` : `\u2212${-n}`));
}

const COLUMNS = ['Board', 'Result', 'We', 'They', 'We %'];
const IMP_COLUMNS = ['Board', 'Result', 'We', 'They', 'IMPs'];

const ORDER_WORDS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const callWords = (c: Call): HTMLElement => {
  const text = c.type === 'bid' ? `${c.level}${SUIT_SYMBOLS[c.strain]}` : c.type === 'pass' ? 'Pass' : c.type === 'double' ? 'Double' : 'Redouble';
  return h(`b${c.type === 'bid' && isRed(c.strain) ? '.r' : ''}`, text);
};
const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) && !/^(Jacoby|Michaels|Blackwood|Stayman|Ingberman)/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/* Same, close or different: signs that compare, where a tick and a warning
   triangle would sound like right and wrong. */
const MARKS = {
  same: ['\u2713', 'same bidding'],
  close: ['\u2248', 'a close decision'],
  different: ['\u2260', 'different bidding'],
} as const;

/** Beside a board's number while bidding is being checked. Nothing where there was no call to compare. */
function checkMark(c: BiddingCheck | null): HTMLElement | null {
  if (!c || (!c.differs && c.calls === 0)) return null;
  const kind = !c.differs ? 'same' : c.differs.close ? 'close' : 'different';
  const [sign, words] = MARKS[kind];
  return h(`span.mark.${kind}`, { role: 'img', 'aria-label': words, title: words[0]!.toUpperCase() + words.slice(1) }, sign);
}

/**
 * The reader's own calls beside the system's. It never says that a call was
 * wrong: it says what the system would have done and why, and which calls
 * were a close thing. Only the first difference on a board is shown, because
 * after it the auction is no longer the system's.
 */
function biddingPanel(open: boolean, system: System, board: number, now: BiddingCheck | null,
  all: { board: number; check: BiddingCheck | null }[], on: RecordsHandlers): HTMLElement {
  if (!open) {
    return h('div.bidcheck', h('button.open.inline', { onclick: () => on.check?.(true, system), title: 'Compare your own calls with the system\u2019s. Only you see this.' }, 'Check My Bidding'));
  }
  const name = SYSTEM_NAME[system];
  const d = now?.differs ?? null;
  const lesson = d && on.openLesson ? lessonFor(d.says) ?? lessonFor(d.shows) : null;
  /* Every board with a call the robots would not make, close decisions too: opening one says which it was. */
  const unlike = all.filter((x) => x.check?.differs).map((x) => x.board);
  const meaning = (c: Call, says: string): string => (c.type === 'pass' && (!says || says === 'Pass') ? 'you have nothing more to show.' : says ? `${lower(says)}.` : `${name} has no meaning for this here.`);
  const list = unlike.map((b, i) => h('span.one', h(`button.bnum${b === board ? '.sel' : ''}`, { onclick: () => on.pickBoard(b), title: `Board ${b}` }, String(b)), i < unlike.length - 1 ? ',' : null));
  return h('div.bidcheck.open',
    h('div.row', h('h4', 'Check My Bidding'),
      h('div.sysrow', { role: 'group', 'aria-label': 'System to compare with' }, (['sayc', '2/1'] as const).map((s) =>
        h('button', { 'aria-pressed': String(s === system), onclick: () => on.check?.(true, s) }, SYSTEM_NAME[s]))),
      h('span.spacer'), h('button', { onclick: () => on.check?.(false, system) }, 'Close')),
    !now ? h('p', `The bidding on board ${board} was not saved.`)
      : d ? [
          h('p', h('b', d.close ? 'A close decision. ' : ''), `On your ${ORDER_WORDS[d.turn] ?? 'next'} call you chose `, callWords(d.call), `. ${name} would choose `, callWords(d.system), '.'),
          h('ul',
            h('li', callWords(d.system), ` \u2013 ${meaning(d.system, d.says)}`),
            h('li', callWords(d.call), d.passedForcing ? ' \u2013 partner\u2019s last call was forcing, so it asked you to bid again.' : ` \u2013 ${meaning(d.call, d.shows)}`)),
          d.close ? h('p', 'Your call fits this hand too, or would with a point more or less.') : null,
          lesson ? h('p', h('button.link', { type: 'button', title: 'Opens in a new tab', onclick: () => on.openLesson?.(lesson.id) }, `Lesson: ${lesson.name}`)) : null]
      : now.calls === 0 ? h('p', now.lost ? `Partner made a call that ${name} has no meaning for, so there is nothing to compare on this board.` : 'You had no call to make on this board.')
      : h('p', `\u2713 ${now.calls === 1 ? 'Your call' : `Your ${now.calls} calls`} on board ${board} ${now.calls === 1 ? 'is what' : 'are what'} ${name} would choose${now.lost ? `, up to a call by partner that ${name} has no meaning for` : ''}.`),
    unlike.length ? h('p.checklist', `Your bidding on Board${unlike.length > 1 ? 's' : ''} `, list, ` doesn\u2019t match the ${name} robots\u2019 bidding.`) : null,
    h('p.markkey', Object.entries(MARKS).map(([k, [sign]]) => h('span', h(`span.mark.${k}`, { 'aria-hidden': 'true' }, sign), ` ${k}`))),
    h('p.muted', `This compares your bids with the robots\u2019 ${name} version. Just a benchmark.`));
}

export function renderRecords(state: TState, myPair: number | null, view: RecordsView, on: RecordsHandlers): HTMLElement {
  const boards = [...new Set(state.results.map((r) => r.board))].sort((a, b) => a - b);
  if (boards.length === 0) {
    return h('div.panel', h('h3', 'Hands & Solver'),
      h('p.muted', 'Nothing finished yet. Boards appear here as they are played.'));
  }

  const card = scorecard(state, myPair);
  /* Somebody reading a tournament they did not play has no card of their own,
     so there is nothing to show but what the tables did — which is most of
     what the records are. */
  const played = myPair !== null && card.length > 0;
  const board = view.board ?? card[card.length - 1]?.board ?? (boards[boards.length - 1] as number);
  const review = reviewBoard(state, board, myPair);
  /* Which way round we sat on this board decides which column is "we". */
  const weAreNS = review.own ? review.own.result.nsPair === myPair : true;
  const others = view.mode === 'others' || !played;
  const byImps = state.config.scoring === 'imps';
  /* Until the field has finished a board, the only line on it that is yours
     to read is your own. */
  const complete = boardComplete(state, board);
  const traveller = complete ? review.traveller : review.traveller.filter((t) => t.mine);

  /*
   * Where the card adds up to. A scorecard without its total is a list of
   * boards: the one number a player wants from it is the one at the bottom,
   * and the one after that is where it puts them in the field. The traveller
   * has no such line — it is one board, and the field's own standings are
   * not what that table did.
   */
  const total = cardTotal(card);
  const mySeat = myPair === null ? undefined : standings(state).find((x) => x.pair.id === myPair);
  /* The whole card against the solver, once every board on it is worked out. */
  const sideOn = (r: BoardResult): 'NS' | 'EW' => (r.nsPair === myPair ? 'NS' : 'EW');
  const overs = played && !others ? card.map((r) => ddOver(state, r.result, sideOn(r.result))) : [];
  const count = (is: (n: number) => boolean): number => overs.filter((n) => typeof n === 'number' && is(n)).length;
  const against: DdRecord | null = overs.includes(null) ? null
    : { exceeded: count((n) => n > 0), met: count((n) => n === 0), short: count((n) => n < 0), none: count(() => false) };
  const footer = played && !others
    ? h('tfoot', h('tr.total',
        h('td', { colSpan: 2 }, mySeat && mySeat.boardsPlayed > 0
          ? `Overall \u2014 ${ordinal(mySeat.rank)} of ${standings(state).length}`
          : 'Overall'),
        h('td.num', ''), h('td.num', ''),
        ...(byImps
          ? [h('td.num', impText(cardImps(card)))]
          : [h('td.num', `${total.we}%`)]),
        ddCell(against)))
    : null;

  /* Your own calls against the system, for your own eyes: only on your own card. */
  const system = view.system ?? 'sayc';
  const seatIn = (r: BoardResult): Seat => (r.nsPair === myPair ? (view.me === 0 ? 'N' : 'S') : view.me === 0 ? 'E' : 'W');
  const canCheck = played && !others && on.check && (view.me === 0 || view.me === 1) && card.some((r) => r.result.auction?.length);
  const checkOf = (b: number, r: BoardResult): BiddingCheck | null => {
    if (!r.auction?.length) return null;
    return checkBidding(boardFor(state.config, b), dealerForBoard(b), r.auction, seatIn(r), system);
  };
  const checks = canCheck && view.checking ? card.map((r) => ({ board: r.board, check: checkOf(r.board, r.result) })) : [];

  const rows = others
    ? traveller.map((t: TravellerRow) => {
        const s = fromOurSide(t.result, weAreNS, t.nsMatchpoints, t.top);
        const names = [pairAt(state, t.result.nsPair), pairAt(state, t.result.ewPair)]
          .map((p) => (p ? pairName(p) : '—')).join(' v ');
        return h(`tr.pick${t.mine ? '.me' : ''}${t.result.table === view.table ? '.sel' : ''}`,
          { onclick: () => on.pickTable(t.result.table), title: `Table ${t.result.table + 1}: ${names}` },
          h('td', String(t.result.board)), h('td', t.result.text),
          h('td.num', s.we), h('td.num', s.they),
          ...(byImps ? [h('td.num', impText(weAreNS ? t.nsImps : -t.nsImps))] : [h('td.num', s.wePct)]),
          ddBoardCell(state, t.result, weAreNS ? 'NS' : 'EW', played && t.mine));
      })
    : card.map((r) => h(`tr.pick${r.board === board ? '.sel' : ''}`, { onclick: () => on.pickBoard(r.board) },
        checks.length ? h('td.checked', h('span.bno', String(r.board)), checkMark(checks.find((x) => x.board === r.board)?.check ?? null)) : h('td', String(r.board)),
        h('td', r.result.text),
        h('td.num', r.weScore === null ? '' : String(r.weScore)),
        h('td.num', r.theyScore === null ? '' : String(r.theyScore)),
        ...(byImps ? [h('td.num', impText(r.weImps))] : [h('td.num', `${r.wePercent}%`)]),
        ddBoardCell(state, r.result, sideOn(r.result), true)));

  /* Whichever line is selected supplies the bidding. A reader who was not in
     the field has no line of their own, so the first is shown until they
     choose another — better than a deal with no auction under it. */
  const shown = others && view.table !== null
    ? traveller.find((t) => t.result.table === view.table) ?? review.own
    : review.own ?? (played ? null : traveller[0] ?? null);
  const { N, E, S, W } = review.hands;
  const ourSeats = review.own ? (review.own.result.nsPair === myPair ? 'NS' : 'EW') : '';

  const checked = checks.find((x) => x.board === board)?.check ?? null;
  const checkPanel = !canCheck ? null
    : biddingPanel(!!view.checking, system, board, checked,
        checks, on);

  const line = lineOn(review.hands);
  const diagram = dealDiagram({
    line,
    hands: review.hands, board, dealer: review.dealer, vul: review.vul, ourSeats,
    foot: line ? lineMiddle(line, ddTricks(review.hands)?.[line.square]) : shown ? [h('div.muted', { style: 'margin-top:6px' }, `Table ${shown.result.table + 1}`), h('div', h('b', shown.result.text))] : null,
  });

  /*
   * The boards, always on screen. In "other tables" the list below is that
   * one board's traveller, so without this the only way to the next board was
   * out to "my table", down the card and back again — three clicks to read
   * the board after the one you were reading.
   */
  const mine = played ? card.map((r) => r.board) : boards;
  const at = mine.indexOf(board);
  const step = (by: number): (() => void) | undefined => {
    const to = mine[at + by];
    return at < 0 || to === undefined ? undefined : () => on.pickBoard(to);
  };
  const hop = (by: number, label: string, what: string): HTMLElement => {
    const go = step(by);
    return h('button.bstep', { disabled: !go, title: go ? what : `No ${by < 0 ? 'earlier' : 'later'} board`, onclick: go }, label);
  };
  const strip = h('div.boardstrip',
    hop(-1, '\u2039', 'The board before this one'),
    h('div.bnums', mine.map((b) => h(`button.bnum${b === board ? '.sel' : ''}`, {
      title: `Board ${b}`, onclick: () => on.pickBoard(b),
    }, String(b)))),
    hop(1, '\u203a', 'The board after this one'));

  return h('div.panel',
    h('div.row', h('h3', others
        ? complete ? `Board ${board} at every table` : `Board ${board}, so far`
        : 'Your Boards'),
      /* The way between the two halves of the records, and the thing most
         people come here to press. It was over on the far edge, away from
         the boards it works with, and in the quietest style on the page:
         somebody opening the records for the first time had no reason to
         think it was there. It sits by the heading now, in the colour the
         site uses for going somewhere. */
      played
        ? h('button.open.swap', {
            onclick: () => on.setMode(others ? 'mine' : 'others'),
            title: others
              ? 'Go back to every board you played at your own table'
              : 'See what every other table did with this same board',
          }, others ? 'My Table' : 'Other Tables')
        : null),
    strip,
    /* A line of explanation above your own card told you what a scorecard is;
       anybody reading one knows. The two states that are not obvious — no
       card of your own, or a board the field has not finished — still say so. */
    !played
      ? h('p.muted', 'You did not play in this tournament, so there is no card of your own here \u2014 these are the tables that did.')
      : others && !complete
        ? h('p.muted', 'Some of the field is still playing this board, so only your own line is here. '
          + 'The rest appear once everyone has finished it.')
        : null,
    h('div.cardwrap', h('div.table-scroll', h('table.list.gridded.scorecard',
      /* "We" and "they" belong to somebody who was there; to a reader who
         was not, the two sides are just the two sides. */
      h('thead', h('tr', (byImps ? IMP_COLUMNS : COLUMNS)
        .map((t) => (played ? t : t.replace(/^We/, 'N-S').replace(/^They/, 'E-W')))
        .map((t, i) => h(i >= 2 ? 'th.num' : 'th', t === 'Board' ? [h('span.not-phone', 'Board'), h('span.phone-only', { 'aria-label': 'Board' }, 'Bd')] : t)), ddHead())),
      h('tbody', rows),
      footer)),
    checkPanel),
    /*
     * The deal is three columns with the top hand in the middle, so the
     * corner beside it is empty: wide enough and the bidding sits there,
     * level with the hands, instead of below the whole diagram where it was
     * a scroll away. Too narrow for both and it drops back underneath.
     */
    h(`div.deal-wrap${line ? '.playing' : ''}`,
      shown?.result.auction
        ? h('div.bidblock', h('h4', !played || (others && view.table !== null)
              ? `Table ${shown.result.table + 1} Auction`
              : 'My Table Auction'),
            auctionTable(shown.result.auction, review.vul, view.checking && shown === review.own ? checked?.differs?.index ?? null : null))
        : null,
      diagram,
      /* What goes with the play stands apart from the box, which says what
         could be made whether or not anybody is playing it out. The two are
         placed separately where there is room for columns. */
      h('div.ddside',
        line ? linePanel(review.hands, line) : null,
        solverBox(review.hands, review.dealer, review.vul, line, shown?.result.text ?? null, on.showLineExample))));
}
