import { SEATS, STRAINS, SUIT_SYMBOLS, cardSuit, legalPlays, nextSeat, partnerOf, rankChar, sideOf, sortForDisplay, type Card, type Seat, type Strain, type Suit } from '../engine/cards';
import { legalCalls, type AuctionState, type Call, type Contract } from '../engine/bidding';
import { isVulnerable } from '../engine/deal';
import { isDummyVisible, type TrickCard } from '../engine/play';
import { contractToString, resultToString } from '../engine/scoring';
import { SentenceList, fold, type Sentence } from './sentences';
import { ALERT_MAX, claimBlocked, claimParties, claimWaitingOn, tricksLeft, turnAt, type TableState } from '../tournament/state';
import { h } from './dom';

const SEAT_NAMES: Record<Seat, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
const isRed = (suit: string): boolean => suit === 'H' || suit === 'D';

/* Hands read most easily when neighbouring suits differ in colour, so a card
   is never mistaken for the one beside it. Spades, hearts, clubs, diamonds by
   default; once a contract exists the trump suit leads and the rest follow,
   still alternating black and red. */
export function suitOrder(trump?: Strain): Suit[] {
  const base: Suit[] = ['S', 'H', 'C', 'D'];
  if (!trump || trump === 'N') return base;
  const rest = base.filter((s) => s !== trump);
  const out: Suit[] = [trump];
  let prev: Suit = trump;
  while (rest.length > 0) {
    const i = Math.max(0, rest.findIndex((s) => isRed(s) !== isRed(prev)));
    prev = rest[i];
    out.push(prev);
    rest.splice(i, 1);
  }
  return out;
}

/* ---- BBO-style card rendering: large rank with suit beside it ---- */

export function cardFace(card: Card, onPlay?: () => void, extraClass = ''): HTMLElement {
  const suit = cardSuit(card);
  const rank = rankChar(card) === 'T' ? '10' : rankChar(card);
  const colorCls = isRed(suit) ? '.red' : '.black';
  const cls = `pc${colorCls}${extraClass}`;
  const label = `${rank} of ${{ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' }[suit]}`;
  /* Ten is the only two-character rank, and the default gap between the
     figures makes it read as two things rather than one. */
  const inner = [h(`span.rank${rank === '10' ? '.ten' : ''}`, rank), h('span.suit', SUIT_SYMBOLS[suit])];
  return onPlay
    ? h(`button.${cls}`, { onclick: onPlay, title: `Play ${label}`, 'aria-label': `Play ${label}` }, inner)
    : h(`div.${cls}`, { 'aria-label': label }, inner);
}

/* ---- Two taps to play on a touch screen ----
   A fingertip on a phone lands on the card beside the one it meant as often
   as not, and a card played is played. So where the screen is touched rather
   than pointed at, the first tap only picks a card up — it grows and stands
   out of the hand — and a second tap on the same card plays it. Tapping
   another card picks that one up instead; tapping anywhere else puts it back.
   The table is redrawn for anything at all, so the card picked up is kept
   here, tied to the one point in the hand it was picked up at.
   Once the hand has thinned out and the cards are drawn at a size a
   fingertip cannot miss, one tap plays, as a click does. That is measured on
   the card itself rather than counted, since how wide a card is drawn
   depends on the screen as much as on how many are left. */
const ONE_TAP_WIDTH = 48;
/* A tap this soon after playing a card is the second half of a double tap
   meant for that card, not a play of its own. It matters most when the last
   card of a trick wins it: the lead is then the same player's straight away,
   and a "confirming" tap would lead whatever card was under the finger. */
const TAP_GUARD_MS = 500;
let lastPlayAt = 0;
/* Whether the tap came from a finger is read off the tap itself. Asking the
   screen what it can do — no hover, a coarse pointer — is not to be trusted:
   some Android phones (a Moto G6 Play among them) say they can hover, and on
   those every card went with one tap. A pen counts as a finger here. */
let lastPointer = '';
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType; }, true);
}
const touchPlay = (): boolean => lastPointer === 'touch' || lastPointer === 'pen' || (lastPointer === ''
  && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
let armed: { key: string; card: Card } | null = null;
let disarmOnTapAway = false;

function disarm(): void {
  armed = null;
  for (const el of document.querySelectorAll('button.pc.armed')) el.classList.remove('armed');
}

function playTap(key: string, card: Card, btn: () => HTMLElement, play: () => void): () => void {
  return () => {
    const touch = touchPlay();
    if (touch && performance.now() - lastPlayAt < TAP_GUARD_MS) return;
    if (!touch || btn().offsetWidth >= ONE_TAP_WIDTH || (armed && armed.key === key && armed.card === card)) {
      armed = null;
      lastPlayAt = performance.now();
      play();
      return;
    }
    disarm();
    armed = { key, card };
    btn().classList.add('armed');
    if (!disarmOnTapAway) {
      disarmOnTapAway = true;
      document.addEventListener('pointerdown', (e) => {
        if (armed && !(e.target instanceof Element && e.target.closest('button.pc'))) disarm();
      }, true);
    }
  };
}

/* ---- Card back (opponent's hidden cards) ---- */

function cardBack(): HTMLElement {
  return h('div.pc.card-back');
}

/* ---- BBO-style bidding box: Pass/Dbl, then levels, then strains ---- */

/* The whole table is re-rendered whenever anything at all changes — a robot
   acting at another table, a peer joining, the clock ticking. That would wipe
   out a half-finished bid, so what the player has started is remembered here
   and restored on the next render. The key ties the draft to one point in one
   auction, so it is dropped as soon as any call is actually made. */
interface BidDraft {
  key: string; level: number | null; alert: string;
  /** The match picked out with the arrow keys, -1 for none. */
  pick: number;
  /** The text for which the matches were waved away (Escape, or one accepted). */
  shut: string | null;
}
let draft: BidDraft | null = null;

const draftFor = (key: string): BidDraft => {
  if (!draft || draft.key !== key) draft = { key, level: null, alert: '', pick: -1, shut: null };
  return draft;
};

/* The player's alert sentences, offered as they type. */
const sentences = new SentenceList((() => { try { return localStorage; } catch { return null; } })());
export const alertSentences = (): SentenceList => sentences;

/** The sentence with the typed part in bold, found the way the matching finds it. */
function withTypedBold(text: string, typed: string): (string | HTMLElement)[] {
  const q = fold(typed);
  let folded = '';
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch === '\uFE0F') continue;
    folded += ch.toLowerCase();
    from.push(i);
  }
  const at = q ? folded.indexOf(q) : -1;
  if (at < 0) return [text];
  const start = from[at] as number;
  let end = (from[at + q.length - 1] as number) + 1;
  if (text[end] === '\uFE0F') end++;
  return [text.slice(0, start), h('b', text.slice(start, end)), text.slice(end)];
}

export function renderBidBox(key: string, auction: AuctionState, onCall: (call: Call, alert: string) => void, alerts = true): HTMLElement {
  const legal = legalCalls(auction);
  const bids = legal.filter((c): c is Extract<Call, { type: 'bid' }> => c.type === 'bid');
  const levels = [...new Set(bids.map((c) => c.level))].sort((x, y) => x - y);
  const d = draftFor(key);

  /* The old table is still mounted while this runs, so the live DOM tells us
     whether the player is mid-sentence in the alert box and where the caret is. */
  const active = document.activeElement;
  const typing = active instanceof HTMLInputElement && active.classList.contains('alert-text');
  const caret = typing ? active.selectionStart : null;

  const suitRow = h('div.suitrow');
  const levelButtons = new Map<number, HTMLButtonElement>();

  const makeCall = (call: Call): void => {
    const alert = d.alert;
    draft = null;
    /* What is sent is remembered, to be offered next time. */
    if (alert.trim()) sentences.use(alert);
    onCall(call, alert);
  };

  const pickLevel = (level: number): void => {
    d.level = level;
    for (const [lv, btn] of levelButtons) btn.classList.toggle('selected', lv === level);
    const strains = bids.filter((c) => c.level === level).map((c) => c.strain);
    suitRow.replaceChildren(...STRAINS.filter((s) => strains.includes(s)).map((s) =>
      h(`button.suit${isRed(s) ? '.red' : ''}`, { onclick: () => makeCall({ type: 'bid', level, strain: s }), 'aria-label': `Bid ${level} ${s === 'N' ? 'no trump' : s}` }, SUIT_SYMBOLS[s])));
  };

  /* Pass/Dbl on one line, the seven levels on the next, and the strains
     appearing underneath once a level is chosen. Nothing ever wraps. */
  const callRow = h('div.bidrow.calls',
    h('button.pass', { onclick: () => makeCall({ type: 'pass' }) }, 'Pass'),
    legal.some((c) => c.type === 'double') ? h('button.dbl', { onclick: () => makeCall({ type: 'double' }) }, 'Dbl') : null,
    legal.some((c) => c.type === 'redouble') ? h('button.dbl.rdbl', { onclick: () => makeCall({ type: 'redouble' }) }, 'Rdbl') : null);

  const levelRow = h('div.bidrow.levels', levels.map((level) => {
    const btn = h('button.lvl', { onclick: () => pickLevel(level) }, String(level)) as HTMLButtonElement;
    levelButtons.set(level, btn);
    return btn;
  }));

  /* An explanation for the opponents, attached to whatever call is made next. */
  const alertInput = h('input.alert-text', {
    type: 'text', value: d.alert, maxLength: ALERT_MAX, autocomplete: 'off', spellcheck: false,
    placeholder: 'Explain a non-standard call',
    'aria-label': 'Explanation of your next call, shown to the other players',
  }) as HTMLInputElement;
  alertInput.id = 'alert-text';
  const alertRow = h('div.alertrow', h('label.alert-label', { for: 'alert-text' }, 'Alert:'), alertInput);

  /*
   * The sentences that contain what has been typed, in a list over the box.
   * Arrows pick one out; Tab takes the one picked out (or the first), Space or
   * Enter the one picked out; a tap or click takes any; the cross forgets one.
   * Escape puts the list away until the text changes.
   */
  let shown: Sentence[] = [];
  let list: HTMLElement | null = null;
  const accept = (text: string): void => {
    alertInput.value = text;
    d.alert = text;
    d.pick = -1;
    d.shut = text;
    alertInput.focus();
    alertInput.setSelectionRange(text.length, text.length);
    showMatches();
  };
  const showMatches = (): void => {
    list?.remove();
    list = null;
    const typed = d.alert;
    shown = document.activeElement === alertInput || typing ? sentences.matches(typed) : [];
    if (!typed.trim() || d.shut === typed || !shown.length) { shown = []; d.pick = -1; return; }
    if (d.pick >= shown.length) d.pick = shown.length - 1;
    list = h('div.ac-list', { role: 'listbox', 'aria-label': 'Alerts used before' },
      shown.map((s, i) => h(`div.ac-row${i === d.pick ? '.picked' : ''}`, {
        role: 'option', 'aria-selected': String(i === d.pick),
        /* Pressing must not take the focus from the box. */
        onmousedown: (e: Event) => e.preventDefault(),
        onclick: () => accept(s.t),
      },
      h('span.ac-text', withTypedBold(s.t, typed)),
      h('button.ac-x', {
        type: 'button', title: 'Forget this sentence', 'aria-label': `Forget: ${s.t}`, tabindex: -1,
        onmousedown: (e: Event) => e.preventDefault(),
        onclick: (e: Event) => { e.stopPropagation(); sentences.remove(s.t); d.pick = -1; showMatches(); },
      }, '\u00d7'))));
    alertRow.append(list);
    list.querySelector('.picked')?.scrollIntoView({ block: 'nearest' });
  };
  alertInput.oninput = () => { d.alert = alertInput.value; d.pick = -1; if (d.shut !== d.alert) d.shut = null; showMatches(); };
  alertInput.onblur = () => { list?.remove(); list = null; shown = []; };
  alertInput.onfocus = () => showMatches();
  alertInput.onkeydown = (e: KeyboardEvent) => {
    if (!shown.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = shown.length;
      d.pick = e.key === 'ArrowDown' ? (d.pick + 1) % n : (d.pick <= 0 ? n - 1 : d.pick - 1);
      showMatches();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      accept((shown[d.pick >= 0 ? d.pick : 0] as Sentence).t);
    } else if ((e.key === ' ' || e.key === 'Enter') && d.pick >= 0) {
      e.preventDefault();
      accept((shown[d.pick] as Sentence).t);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      d.shut = d.alert;
      d.pick = -1;
      showMatches();
    }
  };
  /* Drawn again on every render while the player is typing. */
  if (typing) showMatches();

  /* Restore a level chosen before the last re-render. */
  if (d.level !== null && levels.includes(d.level)) pickLevel(d.level);

  /* A microtask, not an animation frame: it runs once this render's DOM swap
     has finished but still inside the same task, so no keystroke can land in
     the discarded input in between. */
  if (typing) {
    queueMicrotask(() => {
      alertInput.focus();
      if (caret !== null) alertInput.setSelectionRange(caret, caret);
    });
  }

  return h('div.bidbox', callRow, levelRow, suitRow, alerts ? alertRow : null);
}


/* ---- Contract and declarer ---- */

const DOUBLING = ['', 'X', 'XX'] as const;

function contractBox(c: Contract): HTMLElement {
  const strain = SUIT_SYMBOLS[c.strain];
  return h('div.contract-box', { title: `Contract ${contractToString(c)}` },
    h(`b.ct${isRed(c.strain) ? '.r' : ''}`, `${c.level}${strain}${DOUBLING[c.doubled]}`),
    h('span.decl', SEAT_NAMES[c.declarer]));
}

/* ---- Trick counters. The tick and the cross are what say which is which;
   the colour agrees with them rather than being the only thing carrying it,
   which is what makes the pair readable to a colour-blind eye. ---- */

/* ---- The last trick, looked back at ----
   Pointing at either count shows the trick just completed, as on BBO; a
   finger has nothing to point with, so there a tap opens it and a tap on it,
   or anywhere else, puts it away. The table is redrawn for anything at all,
   which replaces the count under the pointer without the pointer having
   moved, so whether it is open is kept here rather than read off the element.
   It is drawn from the play each time: a trick that ends while it is open is
   the one it goes on to show. */
let peekHover = false;
/** The table and board it was opened at by a tap or a key; it does not outlast them. */
let peekPinned: string | null = null;

function showPeek(): void {
  for (const el of document.querySelectorAll<HTMLElement>('.last-trick')) {
    el.hidden = !peekHover && peekPinned !== el.dataset.key;
  }
}

if (typeof document !== 'undefined') {
  const within = (e: Event, sel: string): boolean => e.target instanceof Element && !!e.target.closest(sel);
  const hover = (on: boolean): void => { if (peekHover !== on) { peekHover = on; showPeek(); } };
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') hover(within(e, '.tcount'));
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => hover(false));
  window.addEventListener('blur', () => hover(false));
  /* A press on the trick itself waits for the click: taken away sooner, the
     rest of the tap would land on whatever card lies underneath. */
  document.addEventListener('pointerdown', (e) => {
    if (peekPinned !== null && !within(e, '.tcount, .last-trick')) { peekPinned = null; showPeek(); }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && peekPinned !== null) { peekPinned = null; showPeek(); }
  });
}

function lastTrickBox(key: string, trick: readonly TrickCard[], winner: Seat, pos: Record<Seat, string>): HTMLElement {
  return h('div.last-trick', {
    role: 'group', 'aria-label': 'Last trick', 'data-key': key,
    hidden: !peekHover && peekPinned !== key,
    onclick: () => { peekPinned = null; peekHover = false; showPeek(); },
  },
  trick.map((tc) => h(`div.lt-card.lt-${pos[tc.seat]}${tc.seat === winner ? '.won' : ''}`,
    h('span.lt-seat', { 'aria-label': SEAT_NAMES[tc.seat] }, tc.seat), cardFace(tc.card))),
  h('div.lt-foot', `Last Trick: ${(trick[0] as TrickCard).seat} led, ${winner} won`));
}

function trickCounts(won: number, lost: number, last: { key: string; box: HTMLElement } | null): HTMLElement {
  const count = (cls: 'won' | 'lost', n: number, mark: string): HTMLElement => {
    const label = `${n} trick${n === 1 ? '' : 's'} ${cls}`;
    const inner = [h('i.mark', { 'aria-hidden': 'true' }, mark), h('span', String(n))];
    /* Nothing to look back at until a trick is complete. */
    if (!last) return h(`div.tcount.${cls}`, { title: label }, inner);
    const toggle = (): void => { peekPinned = peekPinned === last.key ? null : last.key; showPeek(); };
    return h(`div.tcount.${cls}.peek`, {
      role: 'button', tabindex: 0, 'aria-label': `${label}. Show the last trick`,
      /* A mouse is already showing it by being here. */
      onclick: () => { if (!peekHover) toggle(); },
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } },
    }, inner);
  };
  return h('div.tricks', count('won', won, '\u2713'), count('lost', lost, '\u2717'), last?.box);
}

/* ---- Auction cell (bid display in the history table) ---- */

function callCell(call: Call, alert?: string): HTMLElement {
  /* An alerted call is tinted and carries its explanation as a tooltip. */
  const a = alert ? '.alerted' : '';
  /* Drawn by the page, not the browser, so it stays up while the table redraws. */
  const attrs = alert ? { 'data-tip': alert, 'aria-label': alert } : {};
  if (call.type === 'pass') return h(`td.call-pass${a}`, attrs, 'Pass');
  if (call.type === 'double') return h(`td.call-dbl${a}`, attrs, 'X');
  if (call.type === 'redouble') return h(`td.call-rdbl${a}`, attrs, 'XX');
  const strain = call.strain;
  return h(`td.call-bid${isRed(strain) ? '.r' : ''}${a}`, attrs, `${call.level}`, h('span', SUIT_SYMBOLS[strain]));
}

export interface TableViewOptions {
  /** The turn clock to show in the status line, if a person's turn is on the clock. */
  clock?: HTMLElement | null;
  /**
   * A board that has been played, shown as it ended. Nothing is waiting on
   * anybody, so the line that says who the table is waiting for is left off.
   */
  frozen?: boolean;
  /** What a frozen table is waiting for, if it is worth saying. */
  holding?: string;
  /**
   * Where the auction goes once play has begun: a panel beside the table
   * rather than the foot of the rail on it, so the cards have the width and
   * the calls can be read at a comfortable size. Left out, it stays where it
   * was. The trick count stays on the table either way — under the auction's
   * seat letters it read as though it belonged to a seat.
   */
  panel?: HTMLElement;
  table: TableState;
  mySeat: Seat | null;
  /**
   * The seat whose cards are on show, for somebody who is not playing them: a
   * player who has stood down and left a robot in their chair. Without it,
   * nothing is on show but the dummy, so that watching a table is never a way
   * of seeing hands that are still being played.
   */
  viewSeat?: Seat | null;
  /** Every hand, for a board that is over and done with. */
  revealAll?: boolean;
  onCall(call: Call, alert?: string): void;
  onPlay(seat: Seat, card: Card): void;
  /** Open the claim picker, for declarer or a defender. */
  onClaim?(): void;
  onAnswerClaim?(accept: boolean): void;
  onWithdrawClaim?(): void;
  isPresent(playerId: string): boolean;
  /** Level and description of each player, by id. */
  playerInfo?: Map<string, { note?: string; skill?: string; systems?: string; pairSystem?: string; pairVsNt?: string; pairNote?: string; pairCard?: boolean }>;
  /** Show a player's details in full. */
  onPlayerInfo?(p: { name: string; robot: boolean; skill?: string; systems?: string; pairSystem?: string; pairVsNt?: string; pairNote?: string; pairCard?: boolean; note?: string }): void;
  /** The system this tournament's robots bid. */
  robots?: 'sayc' | '2/1';
}

export function renderTable(o: TableViewOptions): HTMLElement {
  const { table, mySeat } = o;
  const view = mySeat ?? o.viewSeat ?? null;
  const bottom: Seat = view ?? 'S';
  const pos: Record<Seat, string> = { N: '', E: '', S: '', W: '' };
  pos[bottom] = 'bottom';
  pos[nextSeat(bottom)] = 'left';
  pos[partnerOf(bottom)] = 'top';
  pos[nextSeat(partnerOf(bottom))] = 'right';

  const turn = turnAt(table);
  const play = table.play;
  const iControl = !!turn && mySeat !== null && turn.controller === mySeat;

  const seatEl = (seat: Seat): HTMLElement => {
    const player = table.seats[seat];
    const vul = isVulnerable(table.vul, sideOf(seat));
    const cards = play ? play.hands[seat] : table.deal?.[seat] ?? [];
    const isDummy = !!play && play.dummy === seat;
    /* Dummy has nothing to play — declarer plays their cards for them — so
       they are shown declarer's hand and can follow along. They learn nothing
       they could use: the board is in declarer's hands either way. */
    const dummyWatching = !!play && view !== null && play.dummy === view && seat === play.contract.declarer && isDummyVisible(play);
    /* A player who claims lays their cards face up, as at a real table, so
       the others can see the claim is good before agreeing to it. */
    const visible = !!o.revealAll || seat === view || (isDummy && !!play && isDummyVisible(play)) || table.claim?.seat === seat || dummyWatching;
    const canPlayHere = iControl && turn?.phase === 'play' && turn.seat === seat;
    const legal = canPlayHere && play ? new Set(legalPlays(play.hands[seat], play.trick)) : new Set<Card>();
    const away = !player.bot && !o.isPresent(player.id);

    let hand: HTMLElement;
    if (visible) {
      const groups: HTMLElement[] = [];
      for (const suit of suitOrder(play?.contract.strain)) {
        const inSuit = sortForDisplay(cards.filter((c) => cardSuit(c) === suit));
        if (inSuit.length === 0) continue;
        groups.push(h('div.suit-group', inSuit.map((c) => {
          if (!canPlayHere || !play) return cardFace(c);
          const key = `${table.index}:${table.boardNo}:${play.cardsPlayed}:${seat}`;
          let btn: HTMLButtonElement;
          btn = cardFace(c, playTap(key, c, () => btn, () => o.onPlay(seat, c))) as HTMLButtonElement;
          btn.disabled = !legal.has(c);
          if (armed && armed.key === key && armed.card === c && legal.has(c)) btn.classList.add('armed');
          return btn;
        })));
      }
      /* Only fade a hand while cards are in play and it is not the one to act. */
      /* How many cards are left: a phone sizes the cards to fill the row with
         them. Below five they stop growing — past that size a card is no
         easier to hit, and the last few sat across the row like playing mats. */
      hand = h(`div.hand${!play || canPlayHere || !iControl ? '' : '.dim'}`, { style: `--n:${Math.max(cards.length, 5)}` }, groups);
    } else {
      /* BBO-style card backs */
      hand = h('div.hand.backs', Array.from({ length: cards.length }, () => cardBack()));
    }
    const tags = [isDummy ? 'dummy' : '', play && play.contract.declarer === seat ? 'declarer' : '', away ? 'away' : ''].filter(Boolean).join(', ');
    const info = o.playerInfo?.get(player.id);
    /* The tooltip says it all in brief; a click opens it with room to read. */
    /*
     * A player who has filled in a pair card has said it twice: what they bid
     * and what the pair bids are the same answer, and the two descriptions sat
     * one under the other with nothing to say which was which. Where there is
     * a card, it speaks for the partnership and the player's own two lines go;
     * the level stays, because a pair card does not carry it.
     */
    const hasPair = !!info?.pairCard;
    const named = info?.skill ? `${player.name} [${info.skill}]` : player.name;
    const tip = player.bot ? `${player.name}\nBids ${o.robots === '2/1' ? 'Two-over-One (2/1)' : 'Standard American (SAYC)'} and explains each bid.\nClick for details.`
      : [named,
        /* Under a name, a system and a sentence need no words in front of
           them to say which is which. */
        ...(hasPair ? [] : [info?.systems, info?.note].filter(Boolean) as string[])].join('\n');
    /* Kept apart from the player's own lines, and shown apart from them. */
    const tipPair = hasPair
      ? [[info?.pairSystem, info?.pairVsNt].filter(Boolean).join(', '),
        ...(info?.pairNote ? [info.pairNote] : [])].filter(Boolean).join('\n')
      : '';
    const details = { name: player.name, robot: !!player.bot, ...(info?.skill ? { skill: info.skill } : {}),
      ...(info?.systems ? { systems: info.systems } : {}), ...(info?.pairSystem ? { pairSystem: info.pairSystem } : {}),
      ...(info?.pairVsNt ? { pairVsNt: info.pairVsNt } : {}),
      ...(info?.pairNote ? { pairNote: info.pairNote } : {}), ...(info?.pairCard ? { pairCard: true } : {}),
      ...(info?.note ? { note: info.note } : {}) };
    const label = h(`div.who${vul ? '.vul' : ''}${turn?.seat === seat && !o.frozen ? '.active' : ''}${player.bot ? '.bot' : ''}${seat === mySeat ? '.me' : ''}`,
      { 'data-tip': tip, ...(tipPair ? { 'data-tip-pair': tipPair } : {}),
        'aria-label': tipPair ? `${tip}\nPair card\n${tipPair}` : tip },
      h('b.seat-letter', seat),
      /* Vulnerability belongs on the players it applies to rather than in a
         diagram of its own off to one side. The word is there as well as the
         colour: red against dark red is a thin difference for a colour-blind
         eye, and this is the one number at the table that costs real points. */
      vul ? h('b.vultag', { title: `${SEAT_NAMES[seat]} is vulnerable` }, 'VUL') : null,
      h('span.pname', {
        role: 'button', tabindex: 0,
        onclick: (e: MouseEvent) => { e.stopPropagation(); o.onPlayerInfo?.(details); },
        onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onPlayerInfo?.(details); } },
      },
      /* A robot has a robot face before its name, so it is never taken for a
         person. On a phone its name and system go too (they are in
         the tooltip), leaving the face and what it is doing this board. */
      player.bot
        ? [h('span.boticon', { role: 'img', 'aria-label': 'Robot' }, '\u{1F916}'), h('span.nm', ` ${player.name}`)]
        : h('span.nm', player.name),
      seat === mySeat ? ' (you)' : '',
      info?.pairSystem ? h('span.sys', ` · ${info.pairSystem}`) : null,
      !player.bot && info?.skill ? ` · ${info.skill}` : '',
      tags ? h('span.tags', tags) : null));
    return h(`div.seat.${pos[seat]}`, label, hand);
  };

  /* Centre: during the auction it holds the bidding history + box (BBO-style);
     during play it holds the trick in progress, or the trick just completed. */
  const showingLast = !!play && play.trick.length === 0 && !!play.lastTrick;
  const trick = play ? (showingLast ? play.lastTrick ?? [] : play.trick) : [];
  const center = h(`div.center${showingLast ? '.last' : ''}${play ? '' : '.bidding'}`, trick.map((tc) => cardFace(tc.card, undefined, `.t-${pos[tc.seat]}`)));
  if (play && showingLast && play.lastWinner) center.append(h('div.msg', `${SEAT_NAMES[play.lastWinner]} won the trick`));
  else if (play && play.cardsPlayed === 0) center.append(h('div.msg', `${SEAT_NAMES[play.turn]} to make the opening lead`));

  if (play && table.claim) center.append(claimBox(table, mySeat, o));

  /* Auction grid, centred in the play area. The columns run clockwise, as
     the bidding does, but they are turned so that the seat the table is
     being watched from is the right-hand one. Your own calls are then always
     in the same column whichever seat you draw, which is how BBO does it:
     one less thing to work out every time you look. */
  const clockwise: Seat[] = ['W', 'N', 'E', 'S'];
  const last = clockwise.indexOf(bottom);
  const order: Seat[] = [...clockwise.slice(last + 1), ...clockwise.slice(0, last + 1)];
  const cells: HTMLElement[] = [];
  if (table.auction) {
    for (let i = 0; i < order.indexOf(table.auction.dealer); i++) cells.push(h('td', ''));
    for (const e of table.auction.calls) cells.push(callCell(e.call, e.alert));
    if (!play && !o.frozen) cells.push(h('td.pending', '?'));
  }
  const rows: HTMLElement[] = [];
  for (let i = 0; i < cells.length; i += 4) rows.push(h('tr', cells.slice(i, i + 4)));
  const auction = h('div.auction', h('table',
    h('thead', h('tr', order.map((s) => h(`th${isVulnerable(table.vul, sideOf(s)) ? '.vul' : ''}`, s)))),
    h('tbody', rows)));

  /* Tricks are counted from the viewer's own side, as they would be at a real
     table. A spectator has no side of their own, so they watch declarer's. */
  const mySide = view ? sideOf(view) : play ? sideOf(play.contract.declarer) : 'NS';
  const declaring = play ? mySide === sideOf(play.contract.declarer) : false;
  const won = play ? (declaring ? play.declarerTricks : play.defenderTricks) : 0;
  const lost = play ? (declaring ? play.defenderTricks : play.declarerTricks) : 0;

  const peekKey = `${table.index}:${table.boardNo}`;
  const lastTrick = play?.lastTrick && play.lastWinner
    ? { key: peekKey, box: lastTrickBox(peekKey, play.lastTrick, play.lastWinner, pos) } : null;

  /*
   * What is left in the corner of the table is what belongs to the table
   * itself: which table it is, which board, who dealt it, and what is being
   * played. The auction and the tricks go to the panel beside the table,
   * where they can be read without taking width from the cards, and who is
   * vulnerable is said on the players rather than in a diagram of its own.
   */
  const info = h('div.info',
    h('div.tablename', `Table ${table.index + 1}`),
    h('div.boardline',
      h('span', `Board ${table.boardNo ?? '\u2013'}`),
      h('span', `${SEAT_NAMES[table.dealer]} deals`)),
    play ? contractBox(play.contract) : h('div.contract-box.pending', h('span.decl', 'Bidding')),
    play ? trickCounts(won, lost, lastTrick) : null,
    play && !o.panel ? auction : null,
  );
  if (play && o.panel) o.panel.append(auction);

  let status = '';
  const ended = table.claimEnd;
  if (play && ended) {
    const robot = ended.by !== undefined && table.seats[ended.by].bot;
    status = ended.why === 'refused' ? `${SEAT_NAMES[ended.by ?? ended.seat]}${robot ? ' (robot)' : ''} did not accept the claim. Play on. `
      : ended.why === 'withdrawn' ? `${SEAT_NAMES[ended.seat]} withdrew the claim. Play on. `
      : 'The claim was not answered in time. Play on. ';
  }
  let phoneStatus: string | null = null;
  /* A board being looked back at waits for nobody. */
  if (o.holding) status = o.holding;
  if (turn && !o.frozen) {
    const actor = table.seats[turn.controller];
    if (iControl) {
      /* A phone says only that it is your turn: the cards you may play are
         lit, and the words it saves go to the timeout bar beside them. */
      if (turn.phase === 'play') phoneStatus = `${status}Your turn`;
      status += turn.phase === 'auction' ? 'Your call.' : turn.seat === mySeat ? 'Your turn — play a card.' : 'Your turn — play a card from dummy.';
    } else {
      /* A phone says a robot as its face and its seat, as its label does. */
      if (actor.bot) phoneStatus = `${status}Waiting for \u{1F916} ${SEAT_NAMES[turn.controller]}…`;
      status += `Waiting for ${actor.name} (${SEAT_NAMES[turn.controller]})…`;
    }
  }
  /* The line as words, or as the two forms where a phone says it shorter. */
  const said = (): string | HTMLElement[] => phoneStatus === null ? status
    : [h('span.not-phone', status), h('span.phone-only', phoneStatus)];

  /* During the auction the history and the bidding box sit together in the
     centre of the table, the way Bridge Base Online lays them out. */
  if (!play) {
    center.append(auction);
    if (iControl && turn?.phase === 'auction' && table.auction && mySeat) {
      const key = `${table.boardNo}:${table.auction.calls.length}`;
      center.append(renderBidBox(key, table.auction, (c, alert) => o.onCall(c, alert)));
    } else if (status) {
      center.append(h('div.bidwait', said()));
    }
  }

  const felt = h('div.felt', info, SEATS.map(seatEl), center);
  const out = h('div', felt);
  /* Declarer and either defender may claim, and to claim some tricks is to
     concede the rest; dummy has nothing to say. */
  let claimBtn: HTMLElement | null = null;
  if (play && mySeat && o.onClaim && !table.claim && claimParties(play).includes(mySeat) && play.cardsPlayed > 0) {
    const why = claimBlocked(table, mySeat);
    const btn = h('button.claim-btn', { onclick: () => o.onClaim?.(), disabled: !!why }, 'Claim');
    /* Kept in sight even when it cannot be used, with the reason on hover:
       a control that disappears leaves a player wondering where it went. The
       tip hangs on the wrapper, since a disabled button answers no hover. */
    claimBtn = h('span.tip', why ? { 'data-tip': why, 'aria-label': why } : { 'data-tip': 'Claim / Concede' }, btn);
  }
  out.append(h('div.status-line', { role: 'status' }, h('span', iControl ? h('b', said()) : said(), o.frozen ? null : o.clock ?? null), claimBtn));
  return out;
}

/** "N of the remaining M tricks", from the claimer's point of view. */
export function claimWords(table: TableState): string {
  const c = table.claim!;
  const p = table.play!;
  const left = tricksLeft(p);
  const declaring = c.seat === p.contract.declarer;
  const all = `the remaining ${left} trick${left === 1 ? '' : 's'}`;
  if (declaring) return `${SEAT_NAMES[c.seat]} (declarer) claims ${c.toDeclarer} of ${all}.`;
  /* A defender speaks for the defence, and what it does not claim it concedes. */
  const ours = left - c.toDeclarer;
  return ours === 0 ? `${SEAT_NAMES[c.seat]} (defender) concedes ${all} to declarer.`
    : c.toDeclarer === 0 ? `${SEAT_NAMES[c.seat]} (defender) claims ${all}.`
    : `${SEAT_NAMES[c.seat]} (defender) claims ${ours} of ${all}, conceding ${c.toDeclarer} to declarer.`;
}

function claimBox(table: TableState, mySeat: Seat | null, o: TableViewOptions): HTMLElement {
  const c = table.claim!;
  const p = table.play!;
  const waiting = claimWaitingOn(table);
  const outcome = resultToString(p.contract, p.declarerTricks + c.toDeclarer);
  /* A robot weighs the claim itself: say so, so nobody waits on a person who is not there. */
  const names = waiting.map((s) => table.seats[s].bot ? `${SEAT_NAMES[s]} (robot, considering)` : SEAT_NAMES[s]).join(' and ');
  let foot: HTMLElement;
  if (mySeat && waiting.includes(mySeat)) {
    foot = h('div.claim-actions',
      h('button.primary', { onclick: () => o.onAnswerClaim?.(true) }, 'Accept'),
      h('button', { onclick: () => o.onAnswerClaim?.(false) }, 'Reject'));
  } else if (mySeat === c.seat) {
    foot = h('div.claim-actions', h('span', `Waiting for ${names}…`),
      h('button', { onclick: () => o.onWithdrawClaim?.() }, 'Withdraw'));
  } else {
    foot = h('div.claim-actions', h('span', `Waiting for ${names}…`));
  }
  return h('div.claimbox', { role: 'alertdialog', 'aria-label': 'Claim' },
    h('b', claimWords(table)),
    h('div.claim-result', `If accepted, declarer ends with ${p.declarerTricks + c.toDeclarer} trick${p.declarerTricks + c.toDeclarer === 1 ? '' : 's'}: ${outcome}`),
    foot);
}
