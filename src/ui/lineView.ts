/**
 * Playing a finished deal through against the solver. A number picked in the
 * solver box sets the contract; from there every card that may be played
 * carries the tricks its side ends up with, and a click plays it.
 */
import { SEATS, SUIT_SYMBOLS, cardSuit, rankChar, sideOf, sortForDisplay, type Card, type Seat, type Strain } from '../engine/cards';
import { isPlayOver, type PlayState } from '../engine/play';
import type { Square } from '../tournament/doubleDummy';
import { bestCard, lineAt, lineTotals, lineTricks, tricksOf } from '../tournament/playLine';
import { ddFailed, ddPosition, ddRetry, keyOf, redraw } from './ddClient';
import { h } from './dom';

type Deal = Record<Seat, readonly Card[]>;
const SEAT_NAMES: Record<Seat, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
const SIDE_NAMES = { NS: 'N-S', EW: 'E-W' } as const;
const isRed = (s: string): boolean => s === 'H' || s === 'D';
const tricksText = (n: number): string => `${n} trick${n === 1 ? '' : 's'}`;
const rankText = (c: Card): string => (rankChar(c) === 'T' ? '10' : rankChar(c));

/** The line being looked at. It belongs to one deal, and is dropped with it. */
let at: { deal: string; square: Square; played: Card[]; contract?: string } | null = null;

export interface Line {
  square: Square;
  /** The contract as it was bid at the table, "3NT", where that is what is being played. */
  contract?: string;
  play: PlayState;
  /** The number on each card that may be played; null while it is worked out. */
  totals: Map<Card, number> | null;
}

/** The line on this deal, if one has been opened. */
export function lineOn(hands: Deal): Line | null {
  if (!at) return null;
  if (at.deal !== keyOf(hands)) { at = null; return null; }
  const play = lineAt(hands as Record<Seat, Card[]>, at.square, at.played);
  if (isPlayOver(play)) return { square: at.square, contract: at.contract, play, totals: null };
  const solved = ddPosition(play);
  return { square: at.square, contract: at.contract, play, totals: solved && lineTotals(play, solved) };
}

/* The page is drawn afresh after each step, and again when the solver has
   answered, and somebody working from the keyboard would be put back at the
   top of it: their place is found again, once the numbers are there. */
let place: string | null = null;
function go(e: Event, next: typeof at): void {
  place = (e as MouseEvent).detail === 0 ? (e.currentTarget as HTMLElement).dataset.place ?? null : null;
  /* The box a line is opened from is below the hands on a small screen, and
     goes when it opens: the hands to play from are brought into view. */
  const opening = next !== null && next.played.length === 0 && next.square !== at?.square;
  at = next;
  redraw();
  if (opening) setTimeout(() => document.querySelector('.deal-wrap.playing > .deal')?.scrollIntoView({ block: 'nearest' }), 20);
}
function backToPlace(settled: boolean): void {
  const want = place;
  if (!want) return;
  setTimeout(() => {
    const find = (p: string): HTMLButtonElement | undefined =>
      [...document.querySelectorAll<HTMLButtonElement>(`.deal-wrap button[data-place="${p}"]:not(:disabled)`)].find((b) => b.offsetParent !== null);
    (find(want) ?? (settled ? find('card') ?? find('undo') : null))?.focus({ preventScroll: true });
    if (settled && place === want) place = null;
  }, 0);
}

/**
 * A number in the solver box: opens its line, or closes the one that is open.
 * Under seven tricks there is no contract to play, so it is only a number;
 * it is still marked when the table's own contract, which went down, is the
 * one being played.
 */
export function squareButton(hands: Deal, square: Square, tricks: number, line: Line | null): HTMLElement {
  const on = line?.square === square;
  if (tricks < 7) return h(`span.sq.low${on ? '.on' : ''}`, String(tricks));
  return h(`button.sq${on ? '.on' : ''}`, {
    'data-place': `sq-${square}`, 'aria-pressed': on ? 'true' : 'false',
    'aria-label': `${tricksText(tricks)} for ${SEAT_NAMES[square[0] as Seat]} in ${square[1] === 'N' ? 'no trumps' : SUIT_SYMBOLS[square[1] as Strain]}. ${on ? 'Close the line of play' : 'Play it through'}`,
    onclick: (e: Event) => go(e, on ? null : { deal: keyOf(hands), square, played: [] }),
  }, String(tricks));
}

/** The contract a table was in, as a button that plays that one through. */
export function contractButton(hands: Deal, square: Square, contract: string): HTMLElement {
  const what = `Play ${contract} by ${SEAT_NAMES[square[0] as Seat]}, the contract at the table`;
  return h('button.bid', {
    type: 'button', 'data-place': 'contract', 'aria-label': what,
    onclick: (e: Event) => go(e, { deal: keyOf(hands), square, played: [], contract }),
  }, contract);
}

/** One suit of a hand in a line of play: cards gone are faded, cards that may be played are buttons. */
export function lineSuit(cards: readonly Card[], seat: Seat, suit: string, line: Line): HTMLElement {
  const { play, totals } = line;
  const best = totals ? Math.max(...totals.values()) : 0;
  const mine = play.turn === seat && !isPlayOver(play);
  const out = sortForDisplay(cards.filter((c) => cardSuit(c) === suit)).map((c) => {
    const n = mine ? totals?.get(c) : undefined;
    if (n !== undefined) {
      return h(`button.lc${n === best ? '.keeps' : '.costs'}`, {
        'data-place': 'card',
        'aria-label': `${rankText(c)}${SUIT_SYMBOLS[cardSuit(c)]}: ${tricksText(n)} for ${SIDE_NAMES[sideOf(seat)]}`,
        onclick: (e: Event) => { if (at) go(e, { ...at, played: [...at.played, c] }); },
      }, rankText(c), h('sub', String(n)));
    }
    if (play.trick.some((t) => t.card === c)) return h('span.lc.table', rankText(c));
    return h(`span.lc${play.hands[seat].includes(c) ? '' : '.gone'}`, rankText(c));
  });
  return h('span.hr.lcs', out.length ? out : '\u2014');
}

/** What the middle of the diagram says of the line: the contract, the tricks, and the trick in progress. */
export function lineMiddle(line: Line, tricks: number | undefined): HTMLElement[] {
  const { play, square } = line;
  const strain = square[1] as Strain;
  /* The table's own contract is what it was. For a number out of the box, what
     it makes is the contract; short of seven tricks there is none to name. */
  const level = tricks !== undefined && tricks >= 7 ? String(tricks - 6) : '';
  return [
    h('div', h('b', `${line.contract ?? `${level}${SUIT_SYMBOLS[strain]}`} by ${SEAT_NAMES[square[0] as Seat]}`)),
    h('div', `N-S ${tricksOf(play, 'NS')} \u00b7 E-W ${tricksOf(play, 'EW')}`),
    h('div.on-table', play.trick.length
      ? play.trick.map((t) => h(`span${isRed(cardSuit(t.card)) ? '.r' : ''}`, h('small', t.seat), `${SUIT_SYMBOLS[cardSuit(t.card)]}${rankText(t.card)}`))
      : '\u00a0'),
  ];
}

/** Beside the hands, over the solver box: whose card it is, what the colours mean, the controls, and the tricks so far. */
export function linePanel(hands: Deal, line: Line): HTMLElement {
  const { play, totals, square } = line;
  const over = isPlayOver(play);
  const played = at?.played ?? [];
  const side = SIDE_NAMES[sideOf(play.turn)];
  const best = totals && bestCard(totals);
  const control = (place: string, label: string, what: string, off: boolean, next: () => typeof at): HTMLElement =>
    h('button.small', { 'data-place': place, 'data-tip': what, disabled: off, onclick: (e: Event) => go(e, next()) }, label);
  backToPlace(totals !== null || over || ddFailed());
  const tricks = lineTricks(hands as Record<Seat, Card[]>, square, played);
  return h('div.linepanel',
    h('div.linesay', { 'aria-live': 'polite' }, over ? 'All thirteen tricks are played.'
      : totals ? [h('b', `${SEAT_NAMES[play.turn]} to play.`), ` Best for ${side}: ${tricksText(Math.max(...totals.values()))}.`]
      : ddFailed() ? ['The solver stopped. ', h('button.link', { type: 'button', onclick: ddRetry }, 'Try Again')] : [h('b', `${SEAT_NAMES[play.turn]} to play.`), ' Solving\u2026']),
    h('div.linekey', h('i.keeps'), 'Best ', h('i.costs'), 'Costs tricks'),
    h('div.linectl',
      control('undo', '\u2039 Undo', 'Take back the last card', played.length === 0, () => at && { ...at, played: played.slice(0, -1) }),
      control('best', 'Best Card', 'Let the solver play the next card', best === null, () => (at && best !== null ? { ...at, played: [...played, best] } : at)),
      control('again', 'Restart', 'Back to the opening lead', played.length === 0, () => at && { ...at, played: [] }),
      control('close', 'Close', 'Back to the hands as they were dealt', false, () => null)),
    tricks.length ? h('table.linelog', { 'aria-label': 'Tricks so far' },
      h('thead', h('tr', h('th', ''), SEATS.map((s) => h('th', s)))),
      h('tbody', tricks.map((t, i) => h('tr', h('th', String(i + 1)), SEATS.map((s) => {
        const c = t.cards.find((x) => x.seat === s)?.card;
        const cls = `${c !== undefined && isRed(cardSuit(c)) ? '.r' : ''}${t.winner === s ? '.won' : ''}${t.cards[0]?.seat === s ? '.led' : ''}`;
        return h(`td${cls}`, c === undefined ? '' : `${SUIT_SYMBOLS[cardSuit(c)]}${rankText(c)}`);
      }))))) : null);
}
