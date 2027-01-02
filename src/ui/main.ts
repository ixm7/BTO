import { SECTIONS, isReady } from '../learn/sections';
import { lessonSearch } from './learnSearch';
import { BoardError, readBoards } from '../engine/boards';
import { repeatMark, repeatPill } from './repeatIcon';
import { EVERY, allowed, firstStart, nextTime, onAllowedDay, readRepeat, repeatText, type Repeat } from '../directory/repeat';
import { CHAT_MAX, PAIR_NOTE_MAX, pairKey, systemBetween, type ChatMessage, type PairCard, BOARD_MINUTES, BETWEEN_ROUNDS_MINUTES, expectedLength, clashing, SYSTEM_PREFS, systemPref, systemToken, type SystemPref, NEW_IDLE_SEC, WEEKDAYS, randomSeed, MAX_NAME, MIN_PLAYERS, MIN_TABLES, impsText, scoringName, Directory, EntrantsError, type Status, GitHubError, isRelayed, playerTag, MAX_IDLE_SEC, MIN_IDLE_SEC, SKILLS, idleSecOf, inviteCode, levelPhrase, levelText, levelMissing, pinnedRoster, makeMeta, toSkill, SETTLE_MS, welcomes, byLevelThenSystem, byStart, type KeptIssue, type Invitation, type Listing, type Registration, type Skill, type TournamentResults } from '../directory/github';
import { ago, allTimeZones, countdown, countdownWords, startsSoon, formatInZone, formatLocal, localTimeZone } from '../directory/time';
import { MemoryHub, localTransport, type Transport } from '../net/transport';
import { TournamentSession, type SessionMemory } from './session';
import { planConfig, unmannedTables } from '../tournament/plan';
import { cardImps, cardTotal, impText, pairOf, placeOf, scorecard } from '../tournament/review';
import { collect, describe, pack, unpack } from './backup';
import { qrSvg } from './qr';
import { auctionTable, ddCell, ddHead, dealDiagram, renderRecords, type RecordsMode } from './review';
import { ddFailed, ddTricks, onDdReady } from './ddClient';
import { ddRecords, pairsOfRanking, squaresPlayed, type DdRecord } from '../tournament/doubleDummy';
import { dealerForBoard, vulnerabilityForBoard } from '../engine/deal';
import { benchSystem, type Bidder } from '../tournament/benchSystem';
import { pairOfName, recordsOf, stateOfRecords, type HandRecords } from '../tournament/records';
import { BOARD_REVIEW_MS, REVIEW_TRICK_MS, ROBOT_DELAY_MS, TURN_TIME_FACTORS, TournamentNode, deviceScore, idleMoments, turnFactor, turnKey, turnLimitMs } from '../tournament/node';
import { NOTE_MAX, ROBOT_NAME, boardFor, firstBoardOfRound, originalSeatId, ownerOf, pairName, standings, tricksLeft, claimParties, turnAt, type TableState, type TEvent, type TournamentConfig, type TState } from '../tournament/state';
import { SEATS } from '../engine/cards';
import { installHoverTips, retip } from './hoverTip';
import { every, wakeIn } from './ticker';
import { LIMIT, online, watchOnline } from './presence';
import { arrivals, canNotify, mayNotify, notifyArrival, notifying, setNotifying } from './arrivals';
import { makeRobot } from './robot';
import { alertSaid, nameSaid, shortSaid, VOICE_ALERTS, VOICE_WORDS, voiceAlertsOf, voicePlan } from './spoken';
import { isObvious } from '../engine/sayc';
import { announce, armSound, cardSwoosh, dropAnnouncements, say, watchVoice, setSound, startFanfare, turnChime } from './sound';
import { TEST_USERS, h, loadSettings, markBusy, saveSettings, testMode, testUser, type Settings } from './dom';
import { alertSentences, renderTable } from './tableView';
import { resultToString } from '../engine/scoring';
import { BUILD, newerBuild } from './version';

const DEFAULT_REPO = (import.meta.env.VITE_DIRECTORY_REPO as string | undefined) ?? '';
const root = document.getElementById('app') as HTMLElement;
const settings: Settings = loadSettings(DEFAULT_REPO);

/** The preference as the form gives it back, or none if it is not one of ours. */
const systemsOf = (v: string): SystemPref => (SYSTEM_PREFS.includes(v as SystemPref) ? (v as SystemPref) : '');

/* Players without a token of their own act through the relay, when one is
   set up for this site's tournament list. Its comments are believed only
   when posted from the account it posts as. */
const RELAY_URL = ((import.meta.env.VITE_RELAY_URL as string | undefined) ?? '').trim();
const RELAY_LOGIN = ((import.meta.env.VITE_RELAY_LOGIN as string | undefined) ?? '').trim()
  || (DEFAULT_REPO.split('/')[0] ?? '');

/** The tag this browser's key signs as, once worked out (it takes a moment). */
let myTag = '';

/**
 * Whether the relay answered when the page loaded. Without it the site works
 * exactly as it did before there was one: the list is read directly, and a
 * player without a token registers on the tournament's own page. So the
 * relay can be switched on, or fall over, without taking anything else down.
 */
let relayUp = false;
/** Whether the relay can create tournaments. Taken to until it has answered, since Settings opens at once on a first visit; one from before it could does not say so. */
let relayCreates = !!RELAY_URL;
/** Whether it knows of repeating every few hours: a copy from before that would take it for every half hour. */
let relayHours = false;

/**
 * True once this repository has refused the saved token (see `directory()`).
 * A refused token writes nothing, so the player's own entries are posted by
 * the relay and signed with their key — which is to say they are somebody
 * else on the page than their GitHub login. `myId` has to agree, or the page
 * looks for an entry that will never be there.
 */
let tokenRefused = false;

/*
 * Remembered across visits, for this list and this token. A token that may
 * read but not post is only found out when it posts, and a page that forgot
 * it on the next visit would take the player for their GitHub login again —
 * and not recognise their own entry, posted under their key.
 */
const REFUSED_KEY = 'bridge-p2p:token-refused';
const refusalStamp = (): string => `${settings.repo.trim().toLowerCase()}|${settings.token.trim().slice(-8)}`;
try { tokenRefused = !!settings.token && localStorage.getItem(REFUSED_KEY) === refusalStamp(); } catch { /* no storage */ }

async function probeRelay(): Promise<void> {
  if (!RELAY_URL) return;
  try {
    const res = await fetch(`${RELAY_URL.replace(/\/+$/, '')}/`, { cache: 'no-store', signal: AbortSignal.timeout(2500) });
    const said = (await res.json()) as { ok?: unknown; creators?: unknown; hours?: unknown };
    relayUp = res.ok && said.ok === true;
    relayCreates = relayUp && said.creators === true;
    relayHours = relayUp && said.hours === true;
  } catch { relayUp = false; }
  if (relayCreates) void checkCreator();
}

/*
 * Whether this player's Creator Code is on the list.
 * Remembered, so that the button works at once on the next visit, and asked
 * again each time the site is opened: somebody who has just been added finds
 * it working without doing anything, and the relay has the last word anyway.
 */
const CREATOR_KEY = 'bridge-p2p:creator';
let creatorOk = false;
try { creatorOk = !!settings.creatorCode && localStorage.getItem(CREATOR_KEY) === settings.creatorCode; } catch { /* no storage */ }
async function checkCreator(): Promise<boolean> {
  const code = settings.creatorCode;
  let yes = false;
  if (code) {
    const d = directory();
    try { yes = !!d && await d.isCreator(code); } catch (e) {
      if (unreachable(e)) return creatorOk;
    }
  }
  if (code !== settings.creatorCode) return creatorOk;
  const news = yes !== creatorOk;
  creatorOk = yes;
  try { if (yes) localStorage.setItem(CREATOR_KEY, code); else localStorage.removeItem(CREATOR_KEY); } catch { /* no storage */ }
  if (news) render();
  return yes;
}
/** Whether this player may create tournaments: with a token that works, or a Creator Code. */
const canCreate = (d: Directory | null): boolean => !!d && (d.canWrite || (relayCreates && creatorOk));
void playerTag(settings.playerKey).then((t) => { myTag = t; render(); }).catch(() => { /* no Web Crypto: no relay */ });

/**
 * Who this player is on a tournament's page: their GitHub login when they
 * have a token of their own, and otherwise the tag their private key signs.
 */
function myId(): string {
  const login = settings.githubLogin.trim().toLowerCase();
  /* Whichever way this player's actions are posted is who they are, and
     where the relay serves this list it posts every player's, token or no. */
  const viaRelay = relayUp && settings.repo.trim().toLowerCase() === DEFAULT_REPO.toLowerCase();
  if (login && !viaRelay) return login;
  return myTag ? `~${myTag}` : login;
}

/** A player as other players see them: by the name they gave, or their GitHub login. */
function who(l: Listing, id: string): string {
  if (isRelayed(id)) return l.names?.[id] ?? l.registrations?.find((r) => r.login === id)?.name ?? 'a player';
  return `@${id}`;
}

interface RoomInfo {
  id: string;
  name: string;
  boardsPerRound: number;
  rounds?: number;
  capacity?: number;
  minTables?: number;
  listing: Listing | null;
  demo: boolean;
}

let listings: Listing[] | null = null;
/*
 * Only ever drawn, never acted on: `listings` stays what the directory said.
 * `remembered` is the list of the last visit, shown until this one's arrives;
 * `promised` is the coming ones of series that have to be put up first.
 */
let remembered: Listing[] | null = null;
let promised: Listing[] = [];
/** How many were in each at last sight, said until they have been counted again. */
let lastCounts: Record<number, number> = {};
let counting = true;
/** A promised one somebody has pressed: opened as soon as it is there. */
let awaited: { series: number; startUtc: string; name: string } | null = null;
let loading = false;
let errorMsg: string | null = null;
let notice: string | null = null;
let detail: Listing | null = null;
/** The tournament an address names, or null when it names none. */
const addressed = (): number | null => {
  const m = /^#t=(\d+)$/.exec(location.hash);
  return m ? Number(m[1]) : null;
};
/**
 * The tournament on its way to the screen, while there is nothing of it to
 * show yet. Set from the address before the first draw, so that a reload of
 * a tournament's page does not show the list on the way to it.
 */
let opening: number | null = addressed();
/** Set when that one could not be reached, for the next refresh that gets through. */
let openAgain = false;
let node: TournamentNode | null = null;
let room: RoomInfo | null = null;
let watchTable = 0;
/** When set, the room shows hand records instead of the table. */
let reviewing = false;
let recBoard: number | null = null;
let recTable: number | null = null;
let recMode: RecordsMode = 'mine';
/*
 * The end of a board, held long enough to be seen.
 *
 * The last card of a hand never appeared at all: the state moves to the next
 * board the moment it is played, so the card that ended the hand and the
 * trick it belonged to went by in the same frame as the new deal. The table
 * keeps the play that finished, and this holds the page on it — two seconds
 * on the final trick, five on the four hands as they were dealt — before
 * letting the page go on to whatever comes next.
 *
 * The whole table takes the same pause: the host holds the next board for as
 * long (BOARD_REVIEW_MS), so no robot calls and no clock runs while the four
 * players look. A board passed out has no last trick, so its hands are up
 * for the whole time.
 */
const REVEAL_TRICK_MS = REVIEW_TRICK_MS;
const REVEAL_HANDS_MS = BOARD_REVIEW_MS - REVIEW_TRICK_MS;
let reveal: { board: number; phase: 'trick' | 'hands' } | null = null;
/*
 * What the reveal is drawn from, taken when it starts rather than read again
 * while it runs. A listed tournament plays a round in a room of its own and
 * pulls it down at the end of it, so the board that ended a round outlives
 * the node that knows about it by some seconds — exactly the seconds the
 * reveal is on the screen.
 */
let revealCtx: { n: TournamentNode; state: TState; table: TableState } | null = null;
let revealTimer: ReturnType<typeof setTimeout> | null = null;
/** Boards whose end has already been shown, so it is shown once. */
const revealed = new Set<string>();
/** False until the first look at a room's state, which is never an ending. */
let revealPrimed = false;

/** A room of its own, each time: nothing carries over from the last one. */
function forgetReveals(): void {
  if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
  reveal = null;
  revealCtx = null;
  revealed.clear();
  revealPrimed = false;
}

function endReveal(): void {
  if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
  reveal = null;
  revealCtx = null;
  render();
}

function stepReveal(): void {
  if (!reveal) return;
  if (reveal.phase === 'trick') {
    reveal = { ...reveal, phase: 'hands' };
    revealTimer = setTimeout(stepReveal, REVEAL_HANDS_MS);
    render();
    return;
  }
  endReveal();
}

/** Start the pause, unless this board's end has been seen already. */
function startReveal(board: number, hasPlay: boolean): boolean {
  const key = String(board);
  if (revealed.has(key)) return false;
  revealed.add(key);
  if (revealTimer) clearTimeout(revealTimer);
  reveal = { board, phase: hasPlay ? 'trick' : 'hands' };
  revealTimer = setTimeout(stepReveal, hasPlay ? REVEAL_TRICK_MS : BOARD_REVIEW_MS);
  return true;
}
/*
 * The hands of a tournament that is over, read back from its page. The log
 * they were played from is gone with the browsers that held it, so this is
 * the copy the page kept — fetched when somebody asks, because it is the
 * largest thing a tournament carries and most of the time nobody looks.
 */
const pastRecords = new Map<number, { data?: HandRecords; error?: string }>();
/** The tournament the board, table and side being read were picked in. */
let recFor = '';
/** Hands are read from the start at each tournament, not from where the last one was left. */
function readingOf(at: string): void {
  if (recFor === at) return;
  recFor = at; recBoard = null; recTable = null; recMode = 'mine';
}

/** Read a finished tournament's hands, once: the results are measured against them too. */
function fetchPastRecords(l: Listing): void {
  const d = directory();
  if (!d || pastRecords.has(l.number)) return;
  const got: { data?: HandRecords; error?: string } = {};
  pastRecords.set(l.number, got);
  void (async () => {
    try {
      const data = await d.records(l.number);
      if (!data) throw new Error('This tournament did not write its hands down.');
      /* What the pair agreed decides what their bidding is compared with. */
      await loadPairCards();
      got.data = data;
    } catch (e) { got.error = (e as Error).message; }
    render();
  })();
}

/** The name this player is in a tournament under: the one they entered it with. */
function myNameIn(l: Listing): string {
  const me = myId();
  return (me && l.registrations?.find((r) => r.login.toLowerCase() === me)?.name) || settings.name;
}

/* One's own bidding is compared with what the pair were playing, as near as
   can be told, until the player presses the other system. That choice is for
   the tournament it was made in: the next one may have another partner. */
let checkChosen: { at: string; system: 'sayc' | '2/1' } | null = null;
function checkView(at: string, me: Bidder, partner: Bidder | null, robots?: string): { system: 'sayc' | '2/1' } {
  if (checkChosen?.at === at) return { system: checkChosen.system };
  return { system: benchSystem(me, partner, partner ? pairCards.get(pairKey(me.id, partner.id)) : undefined, robots) };
}
const setCheck = (at: string) => (system: 'sayc' | '2/1'): void => { checkChosen = { at, system }; render(); };

/** The partner in a finished tournament, whose hands name players only as they were called. */
function pastPartner(l: Listing, name: string | undefined): Bidder | null {
  if (!name) return null;
  if (name === ROBOT_NAME) return { id: 'bot', bot: true };
  const found = (l.registrations ?? []).filter((r) => r.login.toLowerCase() !== myId() && r.name.trim().toLowerCase() === name.trim().toLowerCase());
  return found.length === 1 ? { id: found[0]!.login, systems: found[0]!.systems } : null;
}

/** The partner at a tournament this browser is still in. */
function livePartner(n: TournamentNode, state: TState): Bidder | null {
  const pair = pairOf(state, n.me.playerId);
  const p = pair === null ? undefined : state.config.pairs[pair]?.players.find((x) => x.id !== n.me.playerId);
  if (!p) return null;
  if (p.bot) return { id: p.id, bot: true };
  const systems = n.playerInfo().get(p.id)?.systems ?? room?.listing?.registrations?.find((r) => r.login === p.id)?.systems;
  return { id: p.id, systems: systemsOf(systems ?? '') };
}

/** The records panel for a tournament nobody is playing any more. */
function pastRecordsPanel(l: Listing): HTMLElement | null {
  if (!l.records) return null;
  fetchPastRecords(l);
  readingOf(String(l.number));
  const { data, error } = pastRecords.get(l.number) ?? {};
  if (error) {
    return h('div.panel', h('div.error', error), h('div.row', { style: 'margin-top:10px' },
      h('button', { onclick: () => { pastRecords.delete(l.number); render(); } }, 'Try Again')));
  }
  if (!data) return h('div.panel', h('p.muted', 'Reading the hands\u2026'));
  const state = stateOfRecords(data, l.meta.name);
  const pair = pairOfName(data, myNameIn(l));
  const named = pair === null ? -1 : (data.pairs[pair] ?? []).findIndex((p) => p.trim().toLowerCase() === myNameIn(l).trim().toLowerCase());
  return renderRecords(state, pair, { board: recBoard, table: recTable, mode: recMode, me: named === 0 || named === 1 ? named : null,
    ...checkView(String(l.number), { id: myId() ?? '', systems: settings.systems },
      named === 0 || named === 1 ? pastPartner(l, data.pairs[pair!]?.[1 - named]) : null, l.meta.robots) }, {
    check: setCheck(String(l.number)), openLesson: openLearn,
    pickBoard: (b) => { recBoard = b; recTable = null; render(); },
    pickTable: (t) => { recTable = t; render(); },
    showLineExample: openLineExample,
    setMode: (m) => { recMode = m; recTable = null; render(); },
  });
}
let published = false;
/** Set once this browser has reported a tournament as given up on. */
let markedAbandoned = false;
/** Set while this browser is putting the result up, so it only tries once. */
let publishing = false;
/** Why the result could not be put up, if it could not. */
let publishFailed: string | null = null;
/** While a tournament detail page is open, poll it so a partner's invite/accept/unregister
 * elsewhere shows up here without the person having to hit Refresh themselves. */
let pollTimer: (() => void) | null = null;
/** Lets an open "Partners list" dialog be pushed a fresher Listing from outside itself
 * (a refresh() or another action), so it reflects more than just what the dialog did. */
let partnersSync: ((l: Listing) => void) | null = null;

/*
 * The tournaments this browser has entered, kept here because the list reads
 * who has entered only the tournaments of the next two days: beyond that it
 * would be a request per tournament, every minute, for every player. Where
 * the list has read the entries, they are the truth and this note follows
 * them; where it has not, the note is what there is. An entry made on
 * another device shows once the tournament is near enough to be read.
 */
const ENTERED_KEY = 'bridgebreak-entered-v1';
const entered = ((): Set<number> => {
  try { return new Set((JSON.parse(localStorage.getItem(ENTERED_KEY) ?? '[]') as unknown[]).filter((x): x is number => typeof x === 'number')); }
  catch { return new Set(); }
})();
function noteEntry(number: number, yes: boolean): void {
  if (entered.has(number) === yes) return;
  if (yes) entered.add(number); else entered.delete(number);
  try { localStorage.setItem(ENTERED_KEY, JSON.stringify([...entered])); } catch { /* a note, no more */ }
}

/** Whether this player has entered the tournament, as far as this page knows. */
function amEntered(l: Listing): boolean {
  const me = myId();
  if (l.registrations && me) {
    const yes = l.registrations.some((r) => r.login.toLowerCase() === me);
    noteEntry(l.number, yes);
    return yes;
  }
  return entered.has(l.number);
}

const directory = (): Directory | null => {
  if (!settings.repo.trim()) return null;
  /* The relay serves this site's own list and nothing else. */
  const relay = relayUp && settings.repo.trim().toLowerCase() === DEFAULT_REPO.toLowerCase()
    ? { url: RELAY_URL, login: RELAY_LOGIN, key: settings.playerKey, name: settings.name.trim(), code: settings.creatorCode }
    : null;
  try {
    const d = new Directory(settings.repo, settings.token || null, undefined, relay);
    /* A fresh reader each time, but what the repository has already said about
       this token is worth carrying over: otherwise every poll offers a token
       GitHub has refused and pays for the refusal before reading as a
       stranger. Cleared when the token or the list changes, in Settings. */
    d.tokenRefused = tokenRefused;
    /* A refusal found by any reader, for any action, is news for the page:
       it changes who this player is (see myId). */
    d.onTokenRefused = () => { noteRefusal(d); render(); };
    d.onEntry = noteEntry;
    return d;
  } catch { return null; }
};

/** One brain for every robot this device plays for. */
const robot = makeRobot();
/**
 * The brain for a table of robots this browser is keeping going for the field.
 * It thinks in short order: nobody is watching that table, and the person's
 * own robots ask the same worker.
 */
const spareRobot = makeRobot({ budgetMs: 600, maxSamples: 10 });

const fail = (e: unknown): void => { errorMsg = e instanceof Error ? e.message : String(e); render(); };

/*
 * A request that never reached anybody: the browser says only "Failed to
 * fetch" (Chrome), "NetworkError…" (Firefox) or "Load failed" (Safari). It is
 * what a tab gets for asking the moment it is looked at again, after the
 * computer slept or the phone dropped its connection, before the network is
 * back. Not worth a red line: tried again shortly, and said only if it lasts.
 */
const unreachable = (e: unknown): boolean => e instanceof TypeError
  || /failed to fetch|networkerror|load failed|network request failed/i.test(e instanceof Error ? e.message : String(e));
/** When the list was first out of reach in the present run of failures, or 0. */
let unreachableSince = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const OUT_OF_REACH_SAY_AFTER_MS = 45_000;

function retrySoon(): void {
  if (retryTimer) return;
  const out = Date.now() - unreachableSince;
  /* Soon at first, then less often: a waking network is usually back in seconds. */
  const wait = out < 10_000 ? 3_000 : out < 60_000 ? 10_000 : 30_000;
  retryTimer = setTimeout(() => { retryTimer = null; if (!node) void refresh(); }, wait);
}

/** A tournament that GitHub no longer has: deleted, or never was. */
const isGone = (e: unknown): boolean => e instanceof GitHubError && (e.status === 404 || e.status === 410);

/** Leave the page of a tournament that has gone, for the list, saying why. */
function leaveGone(): void {
  if (node) return;
  detail = null;
  opening = null;
  notice = 'That tournament is no longer available: it has been deleted.';
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  render();
}

/* ------------------------------------------------------------ directory */

/** Keep `detail` and `listings` in sync with a Listing fetched elsewhere (e.g. from
 * inside the Partners dialog), and push it to that dialog too, if one is open for it. */
/*
 * What I have just done to an entry list, until a read of the directory
 * shows it. A comment posted now is not in the next read of the issue —
 * GitHub serves that from a cache, and the relay keeps one of its own — so
 * for some seconds every read still says I am not registered. Without this
 * the button that just said Registering goes back to saying Register, and
 * only a reload tells the truth. The first read that agrees throws it away.
 */
let justDid: { number: number; login: string; joined: boolean; mine?: Registration; at: number } | null = null;

/** Long enough for any read to catch up; after it, the directory is right. */
const PENDING_MS = 90_000;

function applyPending(l: Listing): Listing {
  const p = justDid;
  if (!p || p.number !== l.number || !l.registrations) return l;
  if (Date.now() - p.at > PENDING_MS) { justDid = null; return l; }
  const there = l.registrations.some((r) => r.login.toLowerCase() === p.login);
  if (there === p.joined) { justDid = null; return l; }
  return p.joined && p.mine
    ? { ...l, registrations: [...l.registrations, p.mine] }
    : { ...l, registrations: l.registrations.filter((r) => r.login.toLowerCase() !== p.login) };
}

/** My own entry, as the directory will read it once it catches up. */
function iJustJoined(l: Listing, login: string): void {
  if (!login) return;
  justDid = {
    number: l.number, login, joined: true, at: Date.now(),
    mine: {
      login, name: settings.name.trim(), at: new Date().toISOString(),
      ...(settings.pairCode ? { pairCode: settings.pairCode } : {}),
      ...(settings.skill ? { skill: settings.skill } : {}),
      ...(settings.systems ? { systems: settings.systems } : {}),
    },
  };
  syncListing(l);
}

function iJustLeft(l: Listing, login: string): void {
  if (!login) return;
  justDid = { number: l.number, login, joined: false, at: Date.now() };
  syncListing(l);
}

function syncListing(incoming: Listing): void {
  const l = applyPending(incoming);
  /* Never back to a skimmed one: the page being looked at has read its
     comments, and the next poll of the list has not. */
  if (detail && detail.number === l.number && !(l.skimmed && !detail.skimmed)) detail = l;
  if (listings) {
    const i = listings.findIndex((x) => x.number === l.number);
    /* Same for the list itself, so going back and in again does not have to
       read it a second time. */
    if (i >= 0 && !(l.skimmed && !listings[i]?.skimmed)) listings[i] = l;
  }
  partnersSync?.(l);
  notePartnershipChanges();
  render();
}

/**
 * If I have an invitation that's been accepted for this tournament, make sure I'm registered
 * under the matching partner code — so accepting an invite is enough on its own, with no
 * separate Register click needed. Each side's own browser does this for itself; there is no
 * server to do it centrally, so the other side only picks it up once their own browser next
 * refreshes (on a timer, or by opening the Partners dialog).
 */
async function applyAutoRegister(d: Directory, l: Listing): Promise<Listing> {
  if (!d.canAct || !settings.name.trim()) return l;
  const open = l.status === 'upcoming' || l.status === 'starting' || l.status === 'in progress';
  const myLogin = myId();
  if (!open || !myLogin || !l.partners) return l;
  if (!welcomes(l.meta, settings.skill)) return l; // not a tournament for us
  const accepted = l.partners.invitations.find((i) =>
    i.status === 'accepted' && (i.from.toLowerCase() === myLogin || i.to.toLowerCase() === myLogin));
  if (!accepted) return l;
  const code = inviteCode(l.number, accepted.from, accepted.to);
  if (settings.pairCode !== code) { settings.pairCode = code; saveSettings(settings); }
  const mine = l.registrations?.find((r) => r.login.toLowerCase() === myLogin);
  if (mine && mine.pairCode?.trim().toLowerCase() === code) return l; // already registered together
  try {
    await d.register(l.number, settings.name, code, settings.skill, settings.systems, rememberedPassword(l.number), settings.partnerNote);
    return await d.get(l.number);
  } catch { return l; } // offline, rate-limited, etc. — try again on the next refresh
}

/**
 * How often to ask the tournament list for news.
 *
 * Without a token every visitor on a network shares one small allowance of
 * requests an hour, so a page left open must ask sparingly or spend it for
 * everybody. A token of one's own has an allowance hundreds of times larger,
 * and can afford to keep up.
 */
/*
 * How often the tournament list is read. A token of one's own buys a large
 * allowance; the relay answers from a shared 15-second cache, so asking it
 * often costs GitHub nothing. Without either, the allowance is 60 an hour for
 * everyone on the network, so the page asks sparingly.
 */
const pollEvery = (): number => (settings.token ? 15000 : relayUp ? 30000 : 120000);

/** Set while the list has told us to stop asking, until it will answer again. */
let quietUntil = 0;

/** When the list was last asked for. */
let lastRefresh = 0;

/**
 * When this player last walked out of a tournament's room. Leaving one that
 * is under way means "do not haul me back in"; leaving the waiting room
 * before the tournament starts means nothing of the sort, so only a departure
 * after the start keeps them out.
 */
const leftAt = new Map<number, number>();

/**
 * Around the start of a tournament this player is in, the list is read
 * often enough to seat them promptly, even from a tab they are not looking
 * at. Only where reading is cheap: with a token of their own, or through the
 * relay's shared cache.
 */
function myStartIsNear(now = Date.now()): boolean {
  if (!(settings.token || relayUp) || !listings) return false;
  const me = myId();
  return listings.some((l) => {
    const start = Date.parse(l.meta.startUtc);
    return now >= start - 2 * 60000 && now <= start + 20 * 60000
      && (l.status === 'upcoming' || l.status === 'starting' || l.status === 'in progress')
      && !!me && !!l.registrations?.some((r) => r.login.toLowerCase() === me);
  });
}

function stopPolling(): void { if (pollTimer) { pollTimer(); pollTimer = null; } }
function startPolling(): void {
  stopPolling();
  /* On the worker's clock: a tab out of sight has its own timers cut to one
     wake a minute, and this is what finds a player's table for them. */
  pollTimer = every(() => {
    if (node || room || Date.now() < quietUntil) return;
    const near = myStartIsNear();
    /* A page nobody is looking at has no news to miss, and asking anyway is
       what empties the allowance before the player comes back to it — unless
       their tournament is about to start, when the news is their seat. */
    if (document.hidden && !near) return;
    if (near || Date.now() - lastRefresh >= pollEvery()) void refresh();
  }, 15000);
}

/**
 * Tell the player their tournament has begun, loudly enough to bring them
 * back from another tab: a fanfare and a spoken line, and the tab's title
 * flags it until they look.
 */
function announceStart(l: Listing): void {
  const name = l.meta.name;
  startFanfare(name);
  if (!document.hidden) return;
  const plain = document.title;
  document.title = '\u{1F514} Your table is ready';
  const back = (): void => {
    if (document.hidden) return;
    document.title = plain;
    document.removeEventListener('visibilitychange', back);
  };
  document.addEventListener('visibilitychange', back);
}

/* ------------------------------------------------- invitations to partner */

/**
 * Break up a partnership, leaving both players in the tournament. The pair
 * code goes with it, so whoever stays registered is paired by the draw like
 * anyone else, and either of them is free to arrange somebody new.
 */
async function endPartnership(l: Listing, partner: string): Promise<void> {
  const d = directory();
  if (!d) return;
  try {
    await d.unpair(l.number, partner);
    if (settings.pairCode) { settings.pairCode = ''; saveSettings(settings); }
    const me = myId();
    const mine = l.registrations?.find((r) => r.login.toLowerCase() === me);
    /* Still in the tournament, but no longer half of a pair. */
    if (mine?.pairCode && settings.name.trim()) {
      await d.register(l.number, settings.name, '', settings.skill, settings.systems, rememberedPassword(l.number), settings.partnerNote);
    }
    await refresh();
  } catch (e) { fail(e); }
}

/** Partnerships as they stood when the list was last read, to notice a change. */
const pairWas = new Map<string, string>();
let pairsSeeded = false;

/**
 * Either player can end a partnership, and the other finds out here: their
 * page is told the moment their browser next reads the list, whatever they
 * happen to be looking at.
 */
function notePartnershipChanges(): void {
  const me = myId();
  if (!listings || !me) return;
  const now = new Map<string, string>();
  const ended: { l: Listing; other: string }[] = [];
  for (const l of listings) {
    for (const i of l.partners?.invitations ?? []) {
      const mine = i.from.toLowerCase() === me || i.to.toLowerCase() === me;
      if (!mine) continue;
      const key = `${l.number}:${i.from.toLowerCase()}->${i.to.toLowerCase()}`;
      now.set(key, i.status);
      if (pairsSeeded && pairWas.get(key) === 'accepted' && i.status === 'unpaired') {
        ended.push({ l, other: i.from.toLowerCase() === me ? i.to : i.from });
      }
    }
  }
  pairWas.clear();
  for (const [k, v] of now) pairWas.set(k, v);
  pairsSeeded = true;
  if (!ended.length) return;
  const { l, other } = ended[0] as { l: Listing; other: string };
  notice = `Your partnership with ${who(l, other)} for “${l.meta.name}” has been cancelled at one player's request.`
    + ' Both of you are still registered, and either can find somebody else from the Partners List.';
  if (settings.pairCode) { settings.pairCode = ''; saveSettings(settings); }
  turnChime();
  /* The other player cleared their own half; this browser clears ours, so
     neither is left registered under a partner code that means nothing. */
  const d = directory();
  const mine = l.registrations?.find((r) => r.login.toLowerCase() === me);
  if (d?.canAct && mine?.pairCode && settings.name.trim()) {
    void d.register(l.number, settings.name, '', settings.skill, settings.systems, rememberedPassword(l.number), settings.partnerNote)
      .then(() => refresh()).catch(() => { /* next refresh */ });
  }
}

/** Invitations waiting for an answer from this player, wherever they are. */
function invitesForMe(): { l: Listing; i: Invitation }[] {
  const me = myId();
  if (!me || !listings) return [];
  const out: { l: Listing; i: Invitation }[] = [];
  for (const l of listings) {
    if (l.status !== 'upcoming' && l.status !== 'starting') continue;
    for (const i of l.partners?.invitations ?? []) {
      if (i.status === 'pending' && i.to.toLowerCase() === me) out.push({ l, i });
    }
  }
  return out;
}

/** The action this page is waiting on, so its button keeps saying so. */
let working: { key: string; label?: string } | null = null;

/** Invitations this player has already been told about, so each is announced once. */
const toldOf = new Set<string>();

/**
 * An invitation can arrive while the player is anywhere in the app, so it is
 * shown as a banner rather than inside the partners dialog, and announced the
 * way the start of a tournament is.
 */
/** One invitation, one answer, one key \u2014 whichever button is pressed. */
const answerKey = (number: number, from: string, yes: boolean): string =>
  `${yes ? 'accept' : 'decline'}:${number}:${from.toLowerCase()}`;

function inviteBanner(): HTMLElement | null {
  const waiting = invitesForMe();
  const fresh = waiting.filter(({ l, i }) => !toldOf.has(`${l.number}:${i.from}`));
  if (fresh.length) {
    for (const { l, i } of fresh) toldOf.add(`${l.number}:${i.from}`);
    const { l, i } = fresh[0] as { l: Listing; i: Invitation };
    announceInvite(who(l, i.from), l.meta.name);
  }
  if (!waiting.length) return null;
  const d = directory();
  /*
   * Answering goes to the page and back, which is a second or two. The button
   * says so from the click rather than at the end of it, and the key survives
   * the redraws in between, so a banner rebuilt while the answer is in flight
   * comes back still waiting rather than looking untouched.
   */
  const answer = (number: number, from: string, yes: boolean, e?: Event): void => {
    if (!d) return;
    const key = answerKey(number, from, yes);
    if (working?.key === key) return;
    working = { key, label: yes ? 'Accepting\u2026' : 'Declining\u2026' };
    const btn = e?.currentTarget;
    if (btn instanceof HTMLButtonElement) markBusy(btn, working.label);
    /* The same answer has a button in the players list as well, and it is the
       answer that is waiting rather than the button that was pressed. */
    render();
    void (async () => {
      try {
        await d.respondToInvite(number, from, yes);
        await refresh();
      } catch (e2) { fail(e2); } finally {
        if (working?.key === key) { working = null; render(); }
      }
    })();
  };
  /** The same look, put back on a button whose answer has not come yet. */
  const stillWaiting = (key: string, btn: HTMLElement): HTMLElement => {
    if (working?.key === key && btn instanceof HTMLButtonElement) markBusy(btn, working.label);
    return btn;
  };
  return h('div.invites', waiting.map(({ l, i }) => h('div.invite',
    h('div.invite-what',
      h('b', who(l, i.from)), ' wants to play with you in ', h('b', l.meta.name), ' ', untilTag(l.meta.startUtc) ?? '', '.',
      i.note ? h('div.muted', i.note) : null),
    h('div.row',
      stillWaiting(answerKey(l.number, i.from, true),
        h('button.primary', { onclick: (e: Event) => answer(l.number, i.from, true, e) }, 'Accept')),
      stillWaiting(answerKey(l.number, i.from, false),
        h('button.danger', { onclick: (e: Event) => answer(l.number, i.from, false, e) }, 'Decline')),
      h('button.link', { onclick: () => openPartners(l) }, 'Partners List')))));
}

/*
 * An invitation is worth hearing about, but several arriving together are
 * not worth hearing about several times over: one is spoken, and nothing
 * else is for the next ten seconds. The moment is kept in this browser, so
 * the quiet holds across tabs and across a reload.
 */
const INVITE_VOICE_GAP_MS = 10_000;
const INVITE_VOICE_KEY = 'bridge-p2p:invite-said';

function sayInvite(from: string, tournament: string): void {
  let last = 0;
  try { last = Number(localStorage.getItem(INVITE_VOICE_KEY)) || 0; } catch { /* no storage */ }
  const now = Date.now();
  if (now - last < INVITE_VOICE_GAP_MS) return;
  try { localStorage.setItem(INVITE_VOICE_KEY, String(now)); } catch { /* no storage */ }
  say(`${from} has invited you to play as partners in ${nameSaid(tournament)}.`);
}

/** A chime, a word, and a flag in the tab's title for a player looking elsewhere. */
function announceInvite(from: string, tournament: string): void {
  turnChime();
  sayInvite(from, tournament);
  if (!document.hidden) return;
  const plain = document.title;
  document.title = `\u{1F91D} ${from} invited you`;
  const back = (): void => {
    if (document.hidden) return;
    document.title = plain;
    document.removeEventListener('visibilitychange', back);
  };
  document.addEventListener('visibilitychange', back);
}

/** "4 online", in the header: people with the site open right now. */
function onlineTag(): HTMLElement | null {
  if (settings.transport === 'local') return null;
  const n = online();
  const shown = n > LIMIT ? `${LIMIT}+` : String(n);
  return h('span.online', {
    'data-tip': n === 1
      ? 'You are the only one here right now. The number counts everyone with Bridge Break open.'
      : `${shown} people have Bridge Break open right now, you included.`,
    'aria-label': `${shown} online`,
  }, h('span.dot'), `${shown} online`);
}

/** How to enter a listed tournament's room. */
const roomInfoOf = (l: Listing): RoomInfo => ({
  id: l.roomId, name: l.meta.name, boardsPerRound: l.meta.boardsPerRound, rounds: l.meta.rounds, capacity: l.meta.capacity, listing: l, demo: false,
});

/**
 * A registered player with the site open anywhere is taken to their table
 * when their tournament starts, without having to click anything.
 */
function autoSeat(): void {
  if (room || node || session || !listings) return;
  const me = myId();
  if (!me) return;
  for (const l of listings) {
    if (l.status !== 'in progress' || !l.pinned) continue;
    const gone = leftAt.get(l.number);
    if (gone !== undefined && gone >= Date.parse(l.pinned.at)) continue;
    /* Long under way: they can still go in themselves, but are not pulled in. */
    if (Date.now() - Date.parse(l.pinned.at) > 30 * 60000) continue;
    if (!pinnedRoster(l).some((r) => r.login.toLowerCase() === me)) continue;
    notice = `${l.meta.name} has started \u2014 you have been taken to your table.`;
    announceStart(l);
    void enterRoom(roomInfoOf(l));
    return;
  }
}

/**
 * The same, for a player who is anywhere else on the site when it starts: a
 * look at the list on the second the field is settled, and one more a few
 * seconds on, rather than whenever the round of looks next comes by. Booked
 * once for each tournament, as soon as the list shows this player in it.
 */
const startLooks = new Map<number, string>();
function bookStartLooks(): void {
  const me = myId();
  if (!me) return;
  for (const l of listings ?? []) {
    if (l.status !== 'upcoming' && l.status !== 'starting') continue;
    if (startLooks.get(l.number) === l.meta.startUtc) continue;
    if (!l.registrations?.some((r) => r.login.toLowerCase() === me)) continue;
    startLooks.set(l.number, l.meta.startUtc);
    for (const after of [500, 4000]) {
      const due = Date.parse(l.meta.startUtc) + SETTLE_MS + after - Date.now();
      if (due > 0) wakeIn(() => { if (!room && !node && !session && Date.now() >= quietUntil) void refresh(); }, due);
    }
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/**
 * Remember that the repository has refused the token, the first time a read
 * finds out. It changes who this player is on a page — see `myId` — so
 * anything half-done under the old name is dropped rather than left to wait
 * for an entry that will never arrive.
 */
function noteRefusal(d: Directory): void {
  if (!d.tokenRefused || tokenRefused) return;
  tokenRefused = true;
  justDid = null;
  try { localStorage.setItem(REFUSED_KEY, refusalStamp()); } catch { /* no storage */ }
}

/**
 * Reload the tournament list. `expect` is the number of a tournament just
 * created: the list takes a moment to catch up with a brand new one, so
 * rather than showing a list without it, wait and ask again.
 */
async function refresh(expect?: number): Promise<void> {
  const d = directory();
  if (!d) { listings = null; render(); return; }
  loading = true; errorMsg = null; counting = true; render();
  /* Two of these can overlap: only the one that promised takes it back. */
  let promising = false;
  lastRefresh = Date.now();
  try {
    /* Drawn as soon as the tournaments themselves are known, then again as
       the entry lists come in behind them. */
    /* Repeating tournaments: once one has begun, the next goes up. Asked for
       as soon as the list shows it is due, without waiting for the entries:
       after a quiet night these are what the visitor came to see. */
    let next: Promise<number> | null = null;
    const goOn = (): Promise<number> => {
      d.due = d.due.filter((n) => Date.now() - (continued.get(d.timeOf(n)) ?? 0) > ASK_AGAIN_MS);
      for (const n of d.due) continued.set(d.timeOf(n), Date.now());
      return d.continueSeries();
    };
    const drawn = (partial: Listing[]): void => { listings = partial; remembered = null; loading = false; openAwaited(); render(); };
    listings = await d.list(Date.now(), (partial) => {
      if (!next) {
        /* Shown at once, while they are being put up; not one that was asked
           for a moment ago to no effect. */
        const coming = d.canAct ? d.promised.filter((l) => Date.now() - (continued.get(d.timeOf(Math.abs(l.number))) ?? 0) > ASK_AGAIN_MS) : [];
        if (coming.length) { promised = coming; promising = true; }
      }
      drawn(partial);
      next ??= goOn();
    });
    noteCounts();
    if (await (next ?? goOn())) {
      listings = await d.list(Date.now(), (partial) => { if (promising) promised = []; drawn(partial); });
      d.due = [];
    }
    if (promising) promised = [];
    remembered = null;
    openAwaited(true);
    remember(d);
    /* Before anything in this refresh asks who I am: a refusal found by that
       read changes the answer, and auto-registering is right below. */
    noteRefusal(d);
    for (let tries = 0; expect !== undefined && tries < 8; tries++) {
      if (listings.some((l) => l.number === expect)) break;
      await sleep(900);
      listings = await d.list();
    }
    unreachableSince = 0;
    /* The tournament this page shows is not on the list: ask for it by
       number, and leave the page for the list if GitHub no longer has it. */
    if (detail && !node && !listings.some((l) => l.number === detail?.number)) {
      try { await d.get(detail.number); } catch (e) { if (isGone(e)) leaveGone(); }
    }
    if (detail) {
      let updated = listings.find((l) => l.number === detail?.number) ?? detail;
      updated = await applyAutoRegister(d, updated);
      syncListing(updated);
    }
    await sweepAbandoned(d);
    void saturdayTidyUp(d);
  } catch (e) {
    if (unreachable(e)) {
      if (!unreachableSince) unreachableSince = Date.now();
      errorMsg = Date.now() - unreachableSince > OUT_OF_REACH_SAY_AFTER_MS
        ? 'The tournament list cannot be reached: check the connection. Trying again\u2026' : null;
      retrySoon();
      loading = false; render();
      return;
    }
    errorMsg = (e as Error).message;
    /* Asked too often: stop asking until it will answer again, and leave the
       list we already have on screen rather than replacing it with an error. */
    const until = e instanceof GitHubError ? e.resetAt : null;
    if (until) quietUntil = until.getTime() + 2000;
  }
  noteRefusal(d);
  if (promising) promised = [];
  counting = false;
  if (errorMsg) openAwaited(true);
  loading = false; render();
  notePartnershipChanges();
  bookStartLooks();
  autoSeat();
  /* The connection is back, and a page is still waiting on it. */
  if (openAgain && !node) void route();
}

const LIST_KEY = 'bridgebreak.list';
type KeptList = { repo: string; issues: KeptIssue[]; counts: Record<number, number> };

/** Remember how many are in each, to say while they are being counted again. */
function noteCounts(): void {
  const counts: Record<number, number> = {};
  for (const l of listings ?? []) {
    const n = l.results ? l.results.rankings.length * 2 : l.registrations?.length ?? lastCounts[l.number];
    if (n !== undefined) counts[l.number] = n;
  }
  lastCounts = counts;
}

/** Keep this list for the next visit, which then opens on it rather than on nothing. */
function remember(d: Directory): void {
  if (!listings) return;
  noteCounts();
  const kept: KeptList = { repo: settings.repo, issues: d.keepsake(new Set(listings.map((l) => l.number))), counts: lastCounts };
  try { localStorage.setItem(LIST_KEY, JSON.stringify(kept)); } catch { /* it will load as it always did */ }
}

/** Put the last visit's list on screen, if there is one and nothing newer has come. */
async function recallList(): Promise<void> {
  try {
    const kept = JSON.parse(localStorage.getItem(LIST_KEY) ?? 'null') as KeptList | null;
    const d = directory();
    if (!d || !kept || kept.repo !== settings.repo || !Array.isArray(kept.issues)) return;
    const was = await d.recall(kept.issues);
    if (listings || !was.length) return;
    lastCounts = kept.counts ?? {};
    remembered = was;
    render();
  } catch { /* nothing kept, or not readable: it loads as it always did */ }
}

const seriesKey = (l: Listing): number => l.meta.seriesId ?? l.number;

/** Open the one that was pressed before it was there. `last`: if it is not there now, it is not coming. */
function openAwaited(last = false): void {
  if (!awaited) return;
  const want = awaited;
  const is = (l: Listing): boolean => seriesKey(l) === want.series && l.meta.startUtc === want.startUtc;
  const l = listings?.find(is);
  if (!l && !last) return;
  awaited = null;
  if (l) openTournament(l.number);
  else notice = `${want.name} could not be opened. It may have been stopped or deleted.`;
}

/** What the list shows: what the directory said, and what is on its way. */
function listShown(): Listing[] | null {
  const from = listings ?? remembered;
  if (!from || !promised.length) return from;
  const have = new Set(from.map((l) => `${seriesKey(l)}@${l.meta.startUtc}`));
  const coming = promised.filter((l) => !have.has(`${seriesKey(l)}@${l.meta.startUtc}`));
  const moved = new Set(coming.map((l) => l.number));
  return [...from.filter((l) => !moved.has(l.number)), ...coming].sort(byStart);
}

/** Repeating tournaments this page has asked to continue, and when: it asks again only if nothing came of it. */
const continued = new Map<string, number>();
const ASK_AGAIN_MS = 2 * 60_000;

/*
 * The Saturday tidy-up. The first time the site's owner opens it on a
 * Saturday, it deletes from GitHub every tournament that started more than two
 * weeks ago, and every one called off, so old ones do not pile up there. It
 * runs quietly beside whatever they are doing. Closing the page part-way does
 * no harm: it simply carries on from where it is the next time they open it
 * that Saturday, or the Saturday after.
 */
const TIDY_KEY = 'bridgebreak.tidiedOn';
let tidying = false;
async function saturdayTidyUp(d: Directory): Promise<void> {
  const me = settings.githubLogin.trim().toLowerCase();
  const day = new Date();
  if (tidying || !d.canWrite || !me || settings.repo.split('/')[0]?.toLowerCase() !== me || day.getDay() !== 6) return;
  const stamp = day.toDateString();
  try { if (localStorage.getItem(TIDY_KEY) === stamp) return; } catch { return; }
  tidying = true;
  try {
    const r = await d.cleanUp(Date.now());
    if (r.deleted > 0) {
      console.info(`Bridge Break: Saturday tidy-up deleted ${r.deleted} old tournament(s) from GitHub.`);
      render();
    }
  } catch (e) {
    /* Once a Saturday, whatever happened: a refusal is not worth asking again every minute. */
    console.warn('Bridge Break: Saturday tidy-up stopped:', e);
  } finally {
    try { localStorage.setItem(TIDY_KEY, stamp); } catch { /* no storage */ }
    tidying = false;
  }
}

/** Tournaments a sweep has already dealt with, or tried and failed to. */
const sweptAlready = new Set<number>();

/**
 * Clear abandoned tournaments off GitHub, not merely out of the list. Only
 * someone holding a token can do this, and an issue is tried once per session
 * so that a failure does not turn every refresh into another attempt.
 */
async function sweepAbandoned(d: Directory): Promise<void> {
  if (!d.canWrite) return;
  /* A few at a time, so that GitHub does not take them for a flood: the next reading of the list takes the next few. */
  d.abandoned = d.abandoned.filter((l) => !sweptAlready.has(l.number)).slice(0, 20);
  if (d.abandoned.length === 0) return;
  for (const l of d.abandoned) sweptAlready.add(l.number);

  const done = await d.sweepAbandoned();
  const gone = done.filter((x) => x.outcome !== 'failed');
  if (gone.length === 0) return;
  /* Tidying up after tournaments nobody played is housekeeping, and a player
     opening the page has no use for a list of them. It is noted for whoever
     is looking at the console and nowhere else. */
  console.info(`Bridge Break: cleared ${gone.length} abandoned tournament(s): ${gone.map((x) => x.name).join(', ')}`);
  listings = await d.list();
}

/** The countdown as an element, for wherever a tournament is named. */
const untilTag = (startUtc: string, l?: Listing): HTMLElement | null => {
  const t = countdown(startUtc);
  if (!t) return null;
  const el = h(`span.until${startsSoon(startUtc) ? '.near' : ''}`, { 'data-tip-tap': '', 'data-tip': countdownWords(t), 'aria-label': countdownWords(t) }, t);
  /*
   * It keeps its own time, so the last minute can count in seconds. Only its
   * own text changes: nothing is asked of the tournament list and the page is
   * not redrawn, so it costs no requests and loses no clicks.
   */
  let shown = false, waited = 0;
  const tick = every(() => {
    /* Gone from the page, or built for a redraw that never showed it. */
    if (!el.isConnected) { if (shown || ++waited > 3) tick(); return; }
    shown = true;
    const now = countdown(startUtc);
    const said = el.dataset.tip ?? '';
    if (now === null) { tick(); el.hidden = true; retip(said, null); if (l) sayTimeouts(l); return; }
    if (el.textContent !== now) {
      const words = countdownWords(now);
      el.textContent = now;
      el.dataset.tip = words;
      el.setAttribute('aria-label', words);
      retip(said, words);
    }
    el.classList.toggle('near', startsSoon(startUtc));
  }, 1000);
  return el;
};

function when(l: Listing): HTMLElement {
  const d = new Date(l.meta.startUtc);
  const mine = localTimeZone();
  const soon = untilTag(l.meta.startUtc, l);
  /* Always this device's own time, so nobody has to work out what "6 PM EST"
     is where they are. The director's own clock is a hover away, where it
     reads differently. */
  const theirs = formatInZone(d, l.meta.timeZone);
  const differs = mine !== l.meta.timeZone && formatInZone(d, mine) !== theirs;
  /* The hour's AM/PM goes in a span of its own, which a phone sets smaller. */
  const split = (text: string): Node[] => {
    const m = /^(.*\d)(\s+(?:AM|PM)\b.*)$/.exec(text);
    return m ? [document.createTextNode(m[1] as string), h('span.ampm', m[2] as string)] : [document.createTextNode(text)];
  };
  return h('div', differs ? { title: `Director's time: ${theirs}` } : {}, split(formatLocal(d)), soon ? [' ', soon] : null);
}

/** The scoring, as a tag coloured by kind, so matchpoint and IMP games are told apart at a glance. */
/* On a phone's own line of tags, Matchpoints is MP and IMP Pairs is IMP:
   room for the robots' tag beside them. */
const scoringTag = (scoring: Listing['meta']['scoring'], short = false): HTMLElement => {
  const name = scoringName(scoring);
  const cls = scoring === 'imps' ? 'imps' : 'mp';
  return short
    ? h(`span.scoring.${cls}`, { title: name }, scoring === 'imps' ? 'IMP' : 'MP')
    : h(`span.scoring.${cls}`, name);
};

/* The system the robots bid, beside the type on the list: a player who
   partners a robot wants to know which before entering. */
const robotsTag = (meta: Listing['meta'], short = false): HTMLElement => {
  const sys = meta.robots === '2/1' ? '2/1' : 'SAYC';
  return h(`span.scoring.${sys === '2/1' ? 'robots-21' : 'robots-sayc'}`,
    { 'data-tip-tap': '', 'data-tip': `The robots use the ${sys} bidding system.` },
    /* On a phone's own line, the robot says it in one character. */
    short ? `${sys} \u{1F916}` : `${sys} Robots`);
};

const badge = (status: string): HTMLElement => h(`span.badge.${status.replace(' ', '-')}`, status);

/*
 * The steps a start goes through, in words a player reads at a glance, each
 * shown for a few seconds from the start time until the tournament is under
 * way. They mark time rather than report it: the point is that something is
 * visibly happening.
 */
const START_STEPS: [number, string][] = [[0, 'Setting Tables'], [7_000, 'Assigning Players'], [14_000, 'Dealing Boards']];

/** What the badge says: the list's word for it, except around the start. */
function shownStatus(l: Listing, now = Date.now()): { word: string; cls: string } {
  const start = Date.parse(l.meta.startUtc);
  /* The list is read every so often, not every second, so at the start time
     it can still say "upcoming". A tournament with anybody in it starts at
     its time; the clock says so before the next read does. */
  const begun = l.status === 'starting'
    || (l.status === 'upcoming' && now >= start && (l.registrations?.length ?? 0) > 0);
  if (!begun) return { word: l.status, cls: l.status.replace(' ', '-') };
  if (now < start) return { word: 'Starting', cls: 'starting' };
  let word = START_STEPS[0]![1];
  for (const [at, label] of START_STEPS) if (now - start >= at) word = label;
  return { word, cls: 'starting' };
}

/*
 * The time limits, said once as a tournament starts: the moment the countdown
 * ends and the start steps begin, while a player is waiting with nothing to
 * look at, not when the table appears and the cards need their attention.
 * Only to players in the field, once per tournament, and read from the same
 * numbers the table's host goes by.
 */
const timeoutsSaid = new Set<number>();
function sayTimeouts(l: Listing): void {
  if (timeoutsSaid.has(l.number)) return;
  const me = myId();
  if (!me || !(l.registrations ?? []).some((r) => r.login.toLowerCase() === me)) return;
  timeoutsSaid.add(l.number);
  const limit = idleSecOf(l.meta);
  if (limit > 0) say(`${limit} seconds timeouts. ${limit * TURN_TIME_FACTORS.openingLead} seconds for each player's first bid, the opening lead, and the next two cards.`);
}

/**
 * The note before the start ("always play"), taken away on the second the
 * start steps begin, without waiting for the page to be redrawn.
 */
function gone(el: HTMLElement, l: Listing): HTMLElement {
  if (l.status !== 'upcoming') return el;
  let shown = false, waited = 0;
  const tick = setInterval(() => {
    if (!el.isConnected) { if (shown || ++waited > 3) clearInterval(tick); return; }
    shown = true;
    if (shownStatus(l).cls === 'starting') { el.hidden = true; clearInterval(tick); }
  }, 1000);
  return el;
}

/**
 * The status badge, keeping its own time around the start: it turns from
 * upcoming to the start steps on the second, and moves through them, without
 * the page being redrawn or anything being asked of the tournament list.
 */
function statusBadge(l: Listing): HTMLElement {
  const first = shownStatus(l);
  const el = h(`span.badge.${first.cls}`, first.word);
  if (l.status !== 'upcoming' && l.status !== 'starting') return el;
  let shown = false, waited = 0;
  const tick = every(() => {
    if (!el.isConnected) { if (shown || ++waited > 3) tick(); return; }
    shown = true;
    const now = shownStatus(l);
    if (now.cls === 'starting' && Date.now() >= Date.parse(l.meta.startUtc)) sayTimeouts(l);
    if (el.textContent !== now.word) { el.textContent = now.word; el.className = `badge ${now.cls}`; }
  }, 1000);
  return el;
}
/*
 * How many are in it. While there is still room to join, the capacity is the
 * other half of the answer; once it is over, the number who played is the
 * whole of it — and that can be counted from the result even where the entry
 * list was never read.
 */
const playersCell = (l: Listing): string => {
  const done = l.status === 'finished' || l.status === 'abandoned' || l.status === 'cancelled';
  /* Once it is over, the result says who played it, which is the truer
     number: somebody may have entered and never sat down. */
  const played = l.results ? l.results.rankings.length * 2 : null;
  const entered = l.registrations ? l.registrations.length : counting ? lastCounts[l.number] ?? null : null;
  const n = done ? played ?? entered : entered;
  return done ? `${n ?? '?'}` : `${n ?? '?'}/${l.meta.capacity}`;
};
/** Why a list of hundreds shows a question mark instead of a number. */
const PLAYERS_LATER = 'The entry list is read closer to the start, and whenever you open the tournament. Open it to see who has entered.';

/** What becomes of you if you enter without a partner, shown wherever you enter. */
const PARTNERING_NOTE = 'Registered players without a partner will be assigned a player at random (or a robot if no partner is available).';

/**
 * The list is kept in four parts, so a player sees what is about to happen
 * without scrolling past what already has. Which parts are open is remembered
 * here, because the page redraws itself whenever the list is read again.
 */
const PANELS = [
  { key: 'pending', title: 'Pending', open: true, holds: (st: Status) => st === 'upcoming' || st === 'starting' },
  { key: 'running', title: 'Running', open: true, holds: (st: Status) => st === 'in progress' },
  { key: 'finished', title: 'Finished', open: false, holds: (st: Status) => st === 'finished' },
] as const;
const panelOpen: Record<string, boolean> = {};

/* Called off, or begun and never finished: nothing to enter and nothing to
   read, so not on the list. Each can still be opened from a link. */

/**
 * On a phone the list is a long scroll for little use: what is coming up
 * shows only as far as the next twelve hours. Tournaments being played, and
 * those just played, are shown as anywhere else. A line under them says how
 * many were left out, and shows them.
 */
const PHONE_AHEAD_MS = 12 * 3600 * 1000;
let phoneAll = false;
const onPhone = (): boolean => {
  try { return matchMedia('(hover: none) and (pointer: coarse)').matches || matchMedia('(max-width: 640px)').matches; }
  catch { return false; }
};
const soonEnough = (l: Listing, now: number): boolean =>
  !(l.status === 'upcoming' || l.status === 'starting') || Date.parse(l.meta.startUtc) - now <= PHONE_AHEAD_MS;

/* Neither the director nor the result is here: the result is on the
   tournament's own page, which is where somebody who wants it is going anyway,
   and the director is not named there either, for the line it takes on a phone. A column
   that is a dash on every tournament still to be played is a column of
   dashes, and who created one says nothing about whether to enter it. */
/* No status of its own: the list is grouped by it, and the one that changes
   while somebody is looking — a tournament going off — is shown on its name. */
const LIST_COLUMNS = ['Tournament', 'Start / Type', 'Players', 'Boards', 'Level'];

/** How many boards a tournament plays in all, and how they are divided up. */
const boardCount = (meta: { rounds: number; boardsPerRound: number }): number => meta.rounds * meta.boardsPerRound;

/** Tournaments this player has entered that this one would run into. */
function clashesWith(l: Listing): Listing[] {
  const me = myId();
  if (!me) return [];
  return clashing(l, listings ?? [], me);
}

/** How late a tournament is expected to run, in the reader's own time. */
const endsAt = (l: Listing): string =>
  formatLocal(new Date(Date.parse(l.meta.startUtc) + expectedLength(l.meta)));

/**
 * Ask before entering a tournament that runs into one already entered. The
 * length is an estimate, so this is a warning and not a refusal: a player who
 * knows better than the estimate may go ahead.
 */
function askAboutClash(l: Listing, go: () => void): void {
  const clash = clashesWith(l);
  if (!clash.length) { go(); return; }
  dialog('These overlap', (close) => h('div',
    h('p', `${l.meta.name} is expected to run until about ${endsAt(l)}.`),
    h('p', clash.length === 1 ? 'You are already entered for:' : 'You are already entered for:'),
    h('ul', clash.map((o) => h('li', `${o.meta.name} — starts ${formatLocal(new Date(o.meta.startUtc))}, expected to run until about ${endsAt(o)}`))),
    h('p.muted', `Reckoned at ${BOARD_MINUTES} minutes a board and ${BETWEEN_ROUNDS_MINUTES} between rounds, so it is an estimate rather than a promise.`),
    h('div.row', h('span.spacer'),
      h('button', { onclick: close }, 'Cancel'),
      h('button.primary', { onclick: () => { close(); go(); } }, 'Enter Anyway'))));
}
/**
 * The little a tournament has to know of a newcomer, asked when they press
 * Register rather than up front: the name to put on the list, and nothing
 * else unless the tournament is for certain levels only. Everything else in
 * Settings can wait, and this says where it is.
 */
function askWho(l: Listing | null, go: () => void, label = 'Continue'): void {
  const fits = (): boolean => !l || welcomes(l.meta, settings.skill);
  if (settings.name.trim() && fits()) { go(); return; }
  const limited = !!l && l.meta.levels.length < SKILLS.length;
  const box = h('input', { name: 'name', required: true, value: settings.name, maxLength: 30, autocomplete: 'name' }) as HTMLInputElement;
  dialog(settings.name.trim() ? 'Your Skill Level' : 'What Is Your Name?', (close) => h('form.grid', { onsubmit: (e: Event) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const name = val(f, 'name');
    if (!name) return;
    justNamed = !settings.name.trim();
    settings.name = name;
    if (limited) settings.skill = toSkill(val(f, 'skill')) ?? '';
    saveSettings(settings);
    close();
    render(); // where the level is not one this tournament takes, the page now says so
    if (fits()) go();
  } },
    field('Your Name', box, 'Other players see it at the table.'),
    limited ? field('Skill Level', h('select', { name: 'skill', required: true },
      h('option', { value: '', selected: settings.skill === '' }, 'Choose your level'),
      SKILLS.map((x) => h('option', { value: x, selected: settings.skill === x }, x))), `This tournament is for ${levelPhrase(l!.meta)}.`) : null,
    h('div.row', h('span.spacer'), h('button', { type: 'button', onclick: close }, 'Cancel'), h('button.primary', { type: 'submit' }, label))));
  if (!settings.name.trim()) box.focus();
}
/** Set when a name has just been given in passing: the one time to say that there is more to tell, if they like. */
let justNamed = false;
const REGISTERED = 'You are registered.';
const UNREGISTERED = 'You have unregistered.';
const REGISTERED_MORE = 'You are registered. If you like, add your ';
const registeredNote = (): string => `${REGISTERED_MORE}${settings.skill ? 'bidding system' : 'skill level and bidding system'}, so that partners know what to expect.`;

/* "3 rounds x 3 boards": the arithmetic of the number beside it, written the
   way a player would say it rather than as a sentence. */
const boardsText = (meta: { rounds: number; boardsPerRound: number }): string =>
  `${meta.rounds} round${meta.rounds === 1 ? '' : 's'} x ${meta.boardsPerRound} board${meta.boardsPerRound === 1 ? '' : 's'}`;

/**
 * The Registered tag on the list. While the player could still unregister
 * from the tournament's own page, it does the same from here, after asking:
 * the tag is small and sits in a row that is clicked for other things, and
 * unregistering can cost a partnership.
 */
function registeredTag(l: Listing): HTMLElement {
  const d = directory();
  const open = l.status === 'upcoming' || l.status === 'starting' || l.status === 'in progress';
  if (!d || !d.canAct || !open) return h('span.scoring.entered', { title: 'You are registered for this tournament.' }, 'Registered');
  return h('button.scoring.entered', {
    type: 'button',
    title: 'You are registered for this tournament. Click to unregister.',
    onclick: () => askUnregister(l),
  }, 'Registered');
}

function askUnregister(l: Listing): void {
  const d = directory();
  if (!d) return;
  dialog('Unregister?', (close) => h('div',
    h('p', `You will be taken off the entry list for ${l.meta.name}, starting ${formatLocal(new Date(l.meta.startUtc))}.`),
    h('p.muted', 'If you have a partner for it, the partnership ends too. You can register again while entries are open.'),
    h('div.row', h('span.spacer'),
      h('button', { onclick: close }, 'Stay Registered'),
      h('button.danger.solid', { onclick: async (e: Event) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true; b.textContent = 'Unregistering\u2026';
        const me = myId();
        try {
          /* The list may have only skimmed it, without the partnerships:
             the tournament is read in full so a partner is not left
             believing they are still paired. */
          const full = await d.get(l.number);
          await d.withdraw(l.number);
          const inv = full.partners?.invitations.find((i) =>
            i.status === 'accepted' && (i.from.toLowerCase() === me || i.to.toLowerCase() === me));
          if (inv) await d.unpair(l.number, inv.from.toLowerCase() === me ? inv.to : inv.from);
          iJustLeft(full, me);
          close();
          notice = 'You have unregistered.';
          await refresh();
        } catch (x) {
          close();
          fail(x);
        }
      } }, 'Unregister'))));
}

/**
 * Still on the list as coming, when its time has passed with nobody entered:
 * it was called off, or has moved on to its next time, and this list is old.
 * One that somebody had entered is being played, and opens as ever.
 */
const expired = (l: Listing): boolean => !l.promised && (l.status === 'upcoming' || l.status === 'starting')
  && Date.parse(l.meta.startUtc) <= Date.now() && !l.pinned && l.registrations?.length === 0;

/** Say so, and read the list again. */
function refreshStale(): void {
  toast('Refreshing Tournament List\u2026');
  if (!loading && Date.now() >= quietUntil) void refresh();
}

/** A few words over the page, gone by themselves: outside what is redrawn, and moving nothing. */
function toast(text: string): void {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', { role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), TOAST_MS);
}
const TOAST_MS = 2500;

const isAwaited = (l: Listing): boolean => !!awaited && awaited.series === seriesKey(l) && awaited.startUtc === l.meta.startUtc;

function listTable(rows: Listing[]): HTMLElement {
  return h('div.table-scroll', h('table.list.tournaments',
    /* On a phone the boards are told under the players, and their column goes. */
    h('thead', h('tr', LIST_COLUMNS.map((t) => (t === 'Boards' ? h('th.num.not-phone', { 'data-tip': 'Boards', 'aria-label': 'Boards' }, 'Bds')
      : h(t === 'Players' ? 'th.players' : 'th', t))))),
    /* Each in a body of its own, so that the name's cell, two rows deep, ends
       with it where the second row is not shown. */
    rows.map((l) => h('tbody', h('tr.has-tags',
      /* Entered: a steady gold ring, beating once it is under way. Not entered:
         it beats only while it is going off, as before. */
      /* Down beside the tags' line too, so on a phone they come straight
         under the date rather than below the button. */
      h('td', { rowspan: '2' }, h(`button.open${((mine) => mine
        ? (l.status === 'starting' || l.status === 'in progress' ? '.entered.starting' : '.entered')
        : l.status === 'starting' ? '.starting' : '')(amEntered(l))}${l.meta.lock ? '.locked' : ''}`, {
        title: `${l.status === 'starting' ? 'Starting now — go to this tournament' : 'Go to this tournament'}${l.meta.lock ? ' [Password-Protected]' : ''}`
          + (l.meta.repeat ? `. Repeats ${repeatText(l.meta)}.` : ''),
        disabled: isAwaited(l),
        onclick: () => {
          if (expired(l)) { refreshStale(); return; }
          if (!l.promised) { openTournament(l.number); return; }
          awaited = { series: seriesKey(l), startUtc: l.meta.startUtc, name: l.meta.name };
          render();
        },
      }, isAwaited(l) ? 'Opening\u2026' : null, isAwaited(l) ? null : [l.meta.lock ? '\u{1F512} ' : null, repeatMark(l.meta), l.meta.name])),
      /* Two lines in the width of one: the name button has made the row tall
         enough to hold them, and what a tournament is matters less than when
         it starts. */
      h('td.start', h('div', when(l)), h('div.not-phone.under', h('span.pair', scoringTag(l.meta.scoring), ' ', robotsTag(l.meta)),
        amEntered(l) ? [' ', registeredTag(l)] : null)),
      h('td.players', l.registrations ? {} : { 'data-tip': PLAYERS_LATER, 'aria-label': PLAYERS_LATER }, playersCell(l),
        h('div.muted.phone-only.bds', `${boardCount(l.meta)} Bds`)),
      h('td.num.not-phone', { 'data-tip': boardsText(l.meta), 'aria-label': `${boardCount(l.meta)} boards: ${boardsText(l.meta)}` },
        String(boardCount(l.meta))),
      /* On a phone some levels go by number, 1 for Beginner to 5 for World
         Class, so several of them still fit the narrow column. All of them
         is still "All levels". */
      h('td', l.meta.levels.length >= SKILLS.length ? levelText(l.meta) : [h('span.not-phone', levelText(l.meta)),
        h('span.phone-only.levelnums', { title: levelText(l.meta) },
          levelMissing(l.meta) ? `Not ${SKILLS.indexOf(levelMissing(l.meta)!) + 1}`
            : SKILLS.map((x, i) => (l.meta.levels.includes(x) ? String(i + 1) : null)).filter((x) => x).join(','))]),
    ),
    /* On a phone, or in a narrower window, the start column is too narrow for its tags, which stacked
       one above another: there the countdown and the tags take a line of
       their own under the date, across the columns beside the name. */
    h('tr.tags-row', h('td', { colspan: '3' }, h('div.tags',
      untilTag(l.meta.startUtc, l), h('span.phone-only', scoringTag(l.meta.scoring, true)), h('span.phone-only', robotsTag(l.meta, true)),
      h('span.not-phone', scoringTag(l.meta.scoring)), h('span.not-phone', robotsTag(l.meta)),
      amEntered(l) ? registeredTag(l) : null)), h('td.not-phone'))))));
}

function panel(key: string, title: string, fallback: boolean, body: Node, count: number, bare = false): HTMLElement {
  /* Bare: no heading of its own (it is said beside the page's), and never shut. */
  const open = bare || (panelOpen[key] ?? fallback);
  return h(`details.acc${bare ? '.bare' : ''}`, {
    open,
    ontoggle: (e: Event) => { panelOpen[key] = (e.target as HTMLDetailsElement).open; },
  }, h('summary', h('span.acc-title', title), h('span.acc-count', String(count))), body);
}

function directoryView(): HTMLElement {
  const d = directory();
  const body = h('div.panel');
  /* On a phone, the first panel's name and count go beside the page heading. */
  let pendingCount: number | null = null;
  const all = listShown();
  if (!d) {
    body.append(h('p', 'No tournament directory is configured. You can still try a demo table against robots.'));
  } else if (loading && !all) {
    body.append(h('p.muted', 'Loading tournaments\u2026'));
  } else if (all) {
    const phone = onPhone();
    const now = Date.now();
    const soon = all.filter((l) => soonEnough(l, now));
    const later = phone ? all.length - soon.length : 0;
    const shown = phone && !phoneAll ? soon : all;
    for (const p of PANELS) {
      const rows = shown.filter((l) => p.holds(l.status));
      /* Pending is always there, so the page never looks empty and the
         'nothing here yet' line has somewhere to live. */
      if (rows.length === 0 && p.key !== 'pending') continue;
      const inside: Node = rows.length
        ? listTable(rows)
        : h('p.muted', { style: 'margin:10px 2px' },
          all.length === 0 ? 'No tournaments yet. Be the first to create one.'
            : phone ? 'Nothing in the next 12 hours.' : 'Nothing coming up.');
      const bare = phone && p.key === 'pending';
      if (bare) pendingCount = rows.length;
      body.append(panel(p.key, p.title, p.open, !(bare && later) ? inside : h('div', inside,
        h('p.later', phoneAll ? null : `${later} more start${later === 1 ? 's' : ''} later. `,
          h('button.link', { onclick: () => { phoneAll = !phoneAll; render(); } }, phoneAll ? 'Show only the next 12 hours' : 'Show all'))), rows.length, bare));
    }
  }
  return h('div',
    h('div.row', { style: 'margin-bottom:10px' },
      h('h2', 'Tournaments'),
      pendingCount === null ? null
        : h('span.acc-inline', h('span.acc-title', 'Pending'), h('span.acc-count', String(pendingCount))),
      /* This is the last visit's list, until the one just asked for comes. */
      d && !listings && remembered ? h('span.muted', { role: 'status' }, 'Updating\u2026') : null,
      h('span.spacer'),
      /* On a phone these are in the menu by the title. */
      h('button.not-phone', { onclick: joinByCode, title: 'Play with specific people using a shared room code, instead of an open tournament from the list above — good for a private game with friends or a quick test with nothing to sign up for.' }, 'Join Private Room'),
      /* On a phone the short name, so that two buttons fit on a line. */
      h('button.not-phone', { onclick: startDemo, 'aria-label': 'Play a Demo vs Robots' },
        h('span.long', 'Play a Demo vs Robots'), h('span.short', 'Play vs Robots')),
      /* For everyone: without a token it says how to get one, so that every
         player learns tournaments can be made. On a phone it is in the menu. */
      d ? h('button.primary.not-phone', {
        onclick: () => (canCreate(d) ? openCreate() : howToCreate()),
        ...(canCreate(d) ? {} : { title: tokenRefused ? REFUSED_NOTE : relayCreates ? CREATOR_NOTE : DIRECTOR_NOTE }),
      }, 'New Tournament') : null),
    body);
}

/** In place of a tournament's page until there is something to put on it. */
function openingView(): HTMLElement {
  return h('div',
    h('div.row.backrow',
      h('button.open.inline', { onclick: toList }, '\u2190 Tournaments')),
    h('div.panel', { style: 'margin-top:10px' }, h('p.muted', 'Loading tournament\u2026')));
}

/** The hours of the day, as a person reads them. */
const HOURS: readonly { hour: number; name: string }[] = Array.from({ length: 24 }, (_, hour) => ({
  hour,
  name: `${hour === 0 || hour === 12 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`,
}));

const clock = (t: number): string => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

/** How the tournament gets going, said in terms of this one's numbers. */
function startNote(l: Listing): string | null {
  const plan = l.plan;
  /* Once the start steps are showing, "always play" is past: it is playing. */
  if (l.status === 'upcoming' && shownStatus(l).cls === 'starting') return null;
  if (l.status === 'upcoming') {
    /* The whole of the waiting rule used to be set out here, and it ran to
       four lines above a page whose point is the list of players. What a
       player needs to know before the start is that turning up is enough;
       the rest is said at the time, by the lines below, when it is the thing
       actually happening. */
    return 'Tournaments with at least 1 registration always play! '
      + `Robots provide at least ${MIN_TABLES} tables.`;
  }
  if (l.status === 'starting' && plan?.kind === 'wait') {
    const n = l.registrations?.length ?? 0;
    if (Date.now() >= plan.until) return 'Entries have closed. Settling the field and the deals…';
    if (n < MIN_PLAYERS) return `Looking for ${MIN_PLAYERS} players: ${n} so far. Entries stay open until ${clock(plan.until)}, then it starts with whoever is here and robots in the empty seats.`;
    const short = n % 4;
    return `Entries close at ${clock(plan.until)} — later if somebody else joins before then.`
      + (short ? ` ${short === 3 ? 'One more player' : `${4 - short} more players`} would fill the last table, and start it straight away.`
        : ' It starts as soon as the tables come out even.');
  }
  return null;
}

/**
 * The countdown, said aloud as it moves. A player waiting for a tournament to
 * fill has no reason to watch the page, so the number still wanted, each
 * extension of the deadline and the close of entries are spoken — once each,
 * and only for a tournament this player has entered.
 */
let saidNote = '';
function countdownCue(l: Listing | null | undefined, mine: boolean): void {
  if (!l || !mine || l.status !== 'starting') return;
  const note = startNote(l);
  if (!note || note === saidNote) return;
  saidNote = note;
  say(note);
}

/** Whether this player created it, by their GitHub login or by their own key. */
function directs(l: Listing): boolean {
  const by = l.initiatorLogin.toLowerCase(), login = settings.githubLogin.trim().toLowerCase();
  return (!!login && by === login) || (!!myTag && by === `~${myTag}`);
}

/** Whether this is the owner of the tournament list, by the token in Settings. */
const isOwner = (): boolean => {
  const me = settings.githubLogin.trim().toLowerCase();
  return !!settings.token && !!me && settings.repo.split('/')[0]?.trim().toLowerCase() === me;
};

/** Whether this browser created it with a Creator Code: the relay changes it for them. */
const isMine = (l: Listing): boolean => relayCreates && !directory()?.canWrite && !!myTag && l.initiatorLogin === `~${myTag}`;

/** Whoever can have it stop: its director, or the repository owner. */
function canStop(l: Listing): boolean {
  const d = directory();
  if (isMine(l)) return true;
  const me = settings.githubLogin.trim().toLowerCase();
  if (!d?.canWrite || !me) return false;
  return l.initiatorLogin.toLowerCase() === me || settings.repo.split('/')[0]?.toLowerCase() === me;
}

/** Whoever can delete it: the same, but where its page was made from the owner's account, only the owner. */
const canDelete = (l: Listing): boolean => canStop(l) && (!l.author || isOwner() || isMine(l));

/**
 * Boards of the director's own. A tournament deals itself from a seed every
 * browser shares, which is what makes it serverless; a director who wants
 * particular boards — a club's set, a lesson, a hand from a book — brings a
 * file instead, and it goes on the tournament's page for everybody to deal
 * from. Only before it starts: boards cannot change under a field playing
 * them.
 */
async function uploadBoards(l: Listing, file: File): Promise<void> {
  const d = directory();
  if (!d) return;
  const want = boardCount(l.meta);
  try {
    const deals = readBoards(await file.text());
    if (deals.length < want) {
      throw new BoardError(`This tournament plays ${want} boards and that file has ${deals.length}.`);
    }
    await d.setBoards(l.number, deals.slice(0, want));
    notice = deals.length > want
      ? `${want} boards set from ${file.name}; the rest of the file was left out.`
      : `${want} boards set from ${file.name}.`;
    await refresh(l.number);
  } catch (e) { fail(e); }
}

async function clearBoards(l: Listing): Promise<void> {
  const d = directory();
  if (!d) return;
  try {
    await d.setBoards(l.number, []);
    notice = 'This tournament will deal its own boards again.';
    await refresh(l.number);
  } catch (e) { fail(e); }
}

/** The director's own row of board controls, on a tournament not yet played. */
function boardControls(l: Listing): HTMLElement | null {
  /* Only while it is still to be played: boards cannot change under a field
     playing them, and a tournament that is over is a record. */
  if (!canStop(l) || l.pinned || l.results || (l.status !== 'upcoming' && l.status !== 'starting')) return null;
  const pick = h('input', {
    type: 'file', accept: '.pbn,.lin,text/plain', style: 'display:none',
    onchange: (e: Event) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = '';
      if (file) void uploadBoards(l, file);
    },
  }) as HTMLInputElement;
  /* Beside the boards they act on rather than under them: one short line of
     a fact does not need a line of its own underneath for its button. */
  return h('span.row.inline',
    pick,
    h('button', {
      /* Both states open the file picker, so both tooltips say so. Going back
         to dealt hands is the other control, and says that there. */
      title: l.boards
        ? 'Upload a different PBN/LIN file to play instead of the boards you uploaded'
        : 'Optional! Instead of defaulting to random hands, you may upload a PBN/LIN file',
      onclick: () => pick.click(),
    }, l.boards ? 'Replace the Boards' : 'Upload Boards'),
    l.boards ? h('button.link', {
      title: 'Revert the boards to randomly dealt hands',
      onclick: () => void clearBoards(l),
    }, 'Deal Them Instead') : null);
}

/*
 * Work done one step at a time, about a second apart so GitHub does not take
 * it for a flood — making or deleting a run of tournaments. It runs in this
 * page, so closing or reloading the page stops it part-way, with some done
 * and some not. While any is running the page says so, and the browser asks
 * before letting the page go.
 */
const KEEP_OPEN = 'Do not close or reload this page until it is done: that would stop it part-way, with some done and the rest not.';
let longJobs = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (longJobs > 0) { e.preventDefault(); e.returnValue = ''; }
  });
}
/** Hold the page for a long job; the function returned lets it go, once. */
function holdPage(): () => void {
  longJobs++;
  let held = true;
  return () => { if (held) { held = false; longJobs--; } };
}

/** Stop the series: this one and any later one already on the list stop repeating. */
async function stopSeries(l: Listing): Promise<void> {
  const d = directory();
  if (!d) return;
  const key = l.meta.seriesId ?? l.number;
  const these = (listings ?? [l]).filter((x) => (x.meta.seriesId ?? x.number) === key
    && !!x.meta.repeat && x.meta.startUtc >= l.meta.startUtc);
  if (!these.some((x) => x.number === l.number)) these.push(l);
  try {
    for (const x of these) await d.stopRepeating(x);
    notice = 'This tournament will not repeat after this one.';
    await refresh();
  } catch (e) { fail(e); }
}

/**
 * How a tournament's times are laid out, for saying what Delete takes with
 * it: every time still to come that the same filling-in of the form made,
 * hour by hour, day by day, and week by week.
 */
interface Schedule { count: number; first: string; last: string; weekly: boolean; days: string[]; hourly: boolean; from: string; to: string; perDay: number }

function scheduleOf(l: Listing): Schedule | null {
  const d = directory();
  const these = d ? d.upcomingOf(l) : [{ number: l.number, meta: l.meta, by: l.initiatorLogin }];
  const weekly = these.some((x) => x.meta.repeat === 'weekly');
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: localTimeZone() });
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: localTimeZone() });
  const days: string[] = [];
  const perDate = new Map<string, number>();
  for (const x of these) {
    const t = new Date(x.meta.startUtc);
    const name = day.format(t);
    if (!days.includes(name)) days.push(name);
    const k = date.format(t);
    perDate.set(k, (perDate.get(k) ?? 0) + 1);
  }
  const perDay = Math.max(0, ...perDate.values());
  const hourly = perDay > 1;
  /* The hours of the day it runs, read from its busiest day. */
  const busiest = [...perDate.entries()].find(([, n]) => n === perDay)?.[0];
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: localTimeZone() });
  const times = these.filter((x) => date.format(new Date(x.meta.startUtc)) === busiest).map((x) => new Date(x.meta.startUtc));
  /* A tournament with one time to come says for itself how it repeats. */
  if (these.length <= 1) return null;
  return {
    count: these.length, weekly, days, hourly, perDay,
    from: times[0] ? clock.format(times[0]) : '', to: times.length ? clock.format(times[times.length - 1]!) : '',
    first: these[0]?.meta.startUtc ?? l.meta.startUtc,
    last: these[these.length - 1]?.meta.startUtc ?? l.meta.startUtc,
  };
}

/** The schedule in a few words: "every hour from 6:00 PM to 11:00 PM (6 a day), on Monday and Wednesday, every week". */
function scheduleWords(s: Schedule): string {
  const list = (xs: string[]): string => xs.length < 2 ? (xs[0] ?? '')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
  const parts: string[] = [];
  if (s.hourly) parts.push(`every hour from ${s.from} to ${s.to} (${s.perDay} a day)`);
  if (s.days.length === 7) parts.push('every day');
  else if (s.days.length > 1 || s.hourly || s.weekly) parts.push(`on ${list(s.days)}`);
  if (s.weekly) parts.push('every week');
  return parts.join(', ');
}

/** What deleting a set of times is doing, counting down. */
const deleteText = (step: 'check' | 'stop' | 'delete', left: number): string => (step === 'check'
  ? `Step 1 of 2: checking that nobody has registered. ${left} left to check.`
  : step === 'stop' ? `Step 1 of 2: stopping the repeats. ${left} left.`
    : `Step 2 of 2: deleting. ${left} left to delete.`);

function deleteButton(l: Listing): HTMLElement {
  const s = scheduleOf(l);
  const tip = !s && l.meta.repeat
    ? `Delete this tournament.\nIt repeats ${repeatText(l.meta)}: Delete also stops that.\nIf anybody has registered, this one is played and it stops after that.`
    : s
    ? ['Delete this tournament.',
      `It repeats (${scheduleWords(s)}): Delete removes all of its scheduled times, not just this one.`,
      ...(s.weekly ? ['It also stops the weekly repeat.'] : []),
      'The Delete runs only if all scheduled times have zero registrations.'].join('\n')
    : 'Delete this tournament.\nThe Delete runs only if it has zero registrations.';
  return h('button.danger.solid', { 'data-tip': tip, onclick: () => void askDelete(l) }, 'Delete');
}

/**
 * Delete, after asking. Whether anybody has entered is asked of GitHub when
 * the button is pressed, so an entry made a moment ago is not missed.
 */
async function askDelete(l: Listing): Promise<void> {
  const d = directory();
  if (!d) return;
  const known = l.registrations?.length ?? 0;
  if (known > 0) { cannotDelete(l, known); return; }
  /* The count the dialog gives must be the count Delete removes, and the page
     has read only the newest few hundred: the rest are read first. */
  try { await d.readAllOpen(); } catch (x) { fail(x); return; }
  /* A tournament is everything one filling-in of the form made, and the
     weeks those have reached: deleting it deletes every time of it still to
     come, and it repeats no more. */
  const these = d.upcomingOf(l);
  const at = (iso: string): string => formatLocal(new Date(iso));
  const many = these.length > 1;
  const first = these[0]?.meta.startUtc ?? l.meta.startUtc;
  const last = these[these.length - 1]?.meta.startUtc ?? l.meta.startUtc;
  const repeats = these.some((x) => !!x.meta.repeat);
  const s = scheduleOf(l);
  dialog('Delete Tournament?', (close) => h('div',
    many
      ? h('p', `${l.meta.name} will be deleted: all ${these.length} times it is still to be held, from ${at(first)} to ${at(last)}.`)
      : h('p', `${l.meta.name}, starting ${at(l.meta.startUtc)}, will be deleted.`),
    !s && l.meta.repeat ? h('p', `It repeats ${repeatText(l.meta)}, and that stops too. Ones already started stay, with their results.`)
    : s ? h('div.note', { style: 'margin:0 0 10px' },
      h('p', { style: 'margin:0 0 6px' }, h('b', 'How Delete works for a repeating tournament')),
      h('ul', { style: 'margin:0;padding-left:1.2em' },
        h('li', `This tournament was set up with one schedule: ${scheduleWords(s)}. `
          + 'Every time that schedule made counts as the same tournament.'),
        h('li', `Delete removes all ${s.count} of them that are still to come, not only the one you opened. `
          + 'One time on its own cannot be deleted.'),
        repeats ? h('li', 'The weekly repeat stops: no new week is added after the last one shown.') : null,
        h('li', 'Times already played stay, with their results.'),
        h('li', 'The Delete runs only if all scheduled times have zero registrations. '
          + 'If even one has a registration, nothing at all is deleted.'),
        h('li', 'To change the schedule instead, use Clone: it makes a new tournament from this one, '
          + 'and offers to delete this one at the same time.'))) : null,
    h('p.muted', many
      ? 'This cannot be undone.'
      : 'This cannot be undone.'),
    h('div.row', h('span.spacer'),
      h('button', { onclick: close }, 'Cancel'),
      h('button.danger.solid', { onclick: async (e: Event) => {
        const b = e.currentTarget as HTMLButtonElement;
        for (const x of b.parentElement?.querySelectorAll('button') ?? []) (x as HTMLButtonElement).disabled = true;
        b.textContent = many ? 'Checking\u2026' : 'Deleting\u2026';
        const release = holdPage();
        const left = h('p.countdown', { 'aria-live': 'polite' }, 'Checking\u2026');
        if (many) b.parentElement?.before(left, h('p.keep-open', KEEP_OPEN));
        try {
          const r = await d.deleteAll(l, (step, n) => { left.textContent = deleteText(step, n); if (step === 'delete') b.textContent = 'Deleting\u2026'; });
          close();
          const n = r.deleted + r.closed;
          notice = r.closed === 0 || r.deleted === 0
            ? (n === 1 ? 'Tournament deleted.' : `${n} tournaments deleted.`)
            : `${r.deleted} deleted and ${r.closed} closed. They are all off the list.`;
          release();
          toList();
          await refresh();
        } catch (x) {
          release();
          close();
          if (x instanceof EntrantsError) cannotDelete(l, x.count, many);
          else fail(x);
        }
      } }, many ? `Delete All ${these.length}` : 'Delete'))));
}

/**
 * Clone. A tournament cannot be changed in place, so this is how one is
 * changed: a new one made from it, and the old one deleted. Where whoever is
 * asking may delete it, they are asked which they want. One that repeats can
 * be replaced even when somebody has entered its next time: that one is
 * played as they entered it, and the new one takes over after it.
 */
function askClone(l: Listing): void {
  const d = directory();
  const entered = l.registrations?.length ?? 0;
  const mine = !!d && canDelete(l) && !l.results && !!l.registrations && (l.status === 'upcoming' || l.status === 'starting');
  const n = d ? d.upcomingOf(l).length : 1;
  const swaps = entered > 0 && !!l.meta.repeat && n === 1;
  if (!d || !mine || (entered > 0 && !swaps)) { openCreate(l); return; }
  dialog('Clone Tournament', (close) => h('div',
    h('p', `A new tournament will be made from ${l.meta.name}, and you can change anything in it first.`),
    swaps ? [h('p', `Do you also want the new one to replace this one? ${entered === 1 ? 'One player has' : `${entered} players have`} registered for the one starting ${formatLocal(new Date(l.meta.startUtc))}, `
        + 'so that one will be played as it is. The old tournament then stops repeating, and the new one takes over from its next time.')]
      : [h('p', n > 1
        ? `Do you also want this one deleted, with all ${n} of its times still to come? Nobody has registered for any of them yet.`
        : 'Do you also want this one deleted? Nobody has registered for it yet.'),
      h('p.muted', 'It is deleted when you press Create in the form, just before the new one is made, so nobody can register for it in between. '
        + 'If making the new one then fails, create it by hand.')],
    h('div.row', { style: 'flex-wrap:wrap' }, h('span.spacer'),
      h('button', { onclick: close }, 'Cancel'),
      h('button', { onclick: () => { close(); openCreate(l); } }, 'Clone Only'),
      swaps ? h('button.primary', { onclick: () => { close(); openCreate(l, true); } }, 'Let This One Play, Then Switch')
        : h('button.danger', { onclick: () => { close(); openCreate(l, true); } }, 'Clone and Delete'))));
}

function cannotDelete(l: Listing, count: number, many = false): void {
  const who = count === 1 ? 'One player has' : `${count} players have`;
  if (l.meta.repeat && !many) {
    dialog('Somebody Has Registered', (close) => h('div',
      h('p', `${who} registered for the one starting ${formatLocal(new Date(l.meta.startUtc))}, so it cannot be deleted.`),
      h('p', 'You can let it be played and have it stop repeating after that.'),
      h('div.row', { style: 'flex-wrap:wrap' }, h('span.spacer'),
        h('button', { onclick: close }, 'Cancel'),
        h('button.primary', { onclick: () => { close(); void stopSeries(l); } }, 'Let This One Play, Then Stop'))));
    return;
  }
  dialog('Cannot Delete', (close) => h('div',
    h('p', 'A tournament with registered players cannot be deleted.'),
    h('p.muted', many
      ? `${who} entered one or more of its times. Nothing was deleted. Once they have all withdrawn, it can be deleted.`
      : `${who} entered it. Once they have all withdrawn, it can be deleted.`),
    h('div.row', h('span.spacer'), h('button.primary', { onclick: close }, 'OK'))));
}

function detailView(l: Listing): HTMLElement {
  const d = directory() as Directory;
  const myLogin = myId();
  const regs = l.registrations;
  const amRegistered = !!myLogin && !!regs?.some((r) => r.login.toLowerCase() === myLogin);
  const full = !!regs && regs.length >= l.meta.capacity;
  countdownCue(l, amRegistered);
  const open = l.status === 'upcoming' || l.status === 'starting' || l.status === 'in progress';
  /*
   * An action holds its button until the page has the answer. Marking the
   * button on the click alone is not enough: the page is redrawn from what
   * it already knows while the write is still in the air, and the button
   * would come back as it was for a moment before changing for good. So the
   * action is remembered by name and the look is put on again each time it
   * is drawn, until the news arrives.
   */
  const act = (fn: () => Promise<unknown>, done: string, busy?: { key: string; label?: string }) =>
    async (e?: Event): Promise<void> => {
      if (busy) working = busy;
      const btn = e?.currentTarget;
      if (btn instanceof HTMLButtonElement) markBusy(btn, busy?.label);
      /* Whatever else on the page is this same action waiting too. */
      if (busy) render();
      try { await fn(); notice = done; await refresh(); } catch (err) { fail(err); } finally {
        if (busy && working?.key === busy.key) { working = null; render(); }
      }
    };

  /** The same look, put back on a button that is still waiting for its answer. */
  const waiting = (key: string, btn: HTMLElement): HTMLElement => {
    if (working?.key === key && btn instanceof HTMLButtonElement) markBusy(btn, working.label);
    return btn;
  };

  // The partner of a registered player, by whoever else is registered under the same code.
  const partnerNameOf = (r: { login: string; pairCode?: string }): string | null => {
    if (!r.pairCode) return null;
    const code = r.pairCode.trim().toLowerCase();
    return regs?.find((o) => o.login !== r.login && o.pairCode?.trim().toLowerCase() === code)?.name ?? null;
  };

  /**
   * The last cell of a registered player's row: who they are playing with, or
   * a way to ask them. Two players who already know each other can pair up
   * here without going near the partner list.
   */
  /* Who a registered player is playing with, where it is settled: an accepted
     invitation says so at once, and a shared pair code covers partners who
     arranged themselves by other means. */
  const pairedWith = (r: { login: string; pairCode?: string }): string | null => {
    const agreed = (l.partners?.invitations ?? []).find((i) => i.status === 'accepted'
      && (i.from.toLowerCase() === r.login.toLowerCase() || i.to.toLowerCase() === r.login.toLowerCase()));
    const other = !agreed ? null : agreed.from.toLowerCase() === r.login.toLowerCase() ? agreed.to : agreed.from;
    return other ? who(l, other) : partnerNameOf(r);
  };

  /**
   * A registered player's name, with their level and description on hover and
   * on click, as at the table: you can see who you are playing with before you
   * sit down. The description is the one in their Settings as they entered,
   * or as they have changed it since; see `sendDescription`.
   */
  const nameCell = (r: { login: string; name: string; skill?: Skill; systems?: SystemPref; pairCode?: string }): Node => {
    const partner = pairedWith(r);
    const note = l.partners?.notes[r.login.toLowerCase()];
    const tip = [r.name, `Level: ${r.skill || 'not given'}`, `Bidding: ${r.systems || 'not given'}`,
      `Description: ${note || 'none'}`, ...(partner ? [`Partner: ${partner}`] : [])].join('\n');
    const show = (): void => openPlayerInfo({
      name: r.name, robot: false,
      ...(r.skill ? { skill: r.skill } : {}), ...(r.systems ? { systems: r.systems } : {}),
      ...(note ? { note } : {}), ...(partner ? { partner } : {}),
    });
    return h('span.pname', {
      role: 'button', tabindex: 0, 'data-tip': tip, 'aria-label': tip, onclick: show,
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } },
    }, r.name);
  };

  const partnerCell = (r: { login: string; name: string; pairCode?: string }): Node | string => {
    const partner = pairedWith(r);
    if (partner) {
      /* On your own row, the way into your partnership: the pair's chat and
         the card they show the table. There is no reason to go looking for it
         in a list of players who are all paired up already. */
      const mine = r.login.toLowerCase() === myLogin && myPartnerLogin;
      return mine
        ? h('div.row', h('span', `Partner: ${partner}`),
          h('button.link', { title: 'Talk to your partner, and agree the system and description your table will see.',
            onclick: () => openPartnership(l, myPartnerLogin) }, 'Chat [Partnership]'))
        : `Partner: ${partner}`;
    }
    const them = r.login.toLowerCase();
    /* Nothing to say in your own partner column while you have no partner:
       the name is already marked as yours in the row beside it. */
    if (them === myLogin) return '—';
    /* Only a registered player with no partner of their own can ask. */
    if (!open || !amRegistered || !myLogin || myPartnerLogin || !d.canAct) return '';
    const invites = l.partners?.invitations ?? [];
    const mine = (i: Invitation): boolean => i.status === 'pending' && i.from.toLowerCase() === myLogin && i.to.toLowerCase() === them;
    const theirs = (i: Invitation): boolean => i.status === 'pending' && i.to.toLowerCase() === myLogin && i.from.toLowerCase() === them;
    if (invites.some(theirs)) {
      return h('div.row',
        h('span', 'Invited you:'),
        /* The same answer has a button here and another in the banner at the
           top of the page; one key for both, so pressing either shows both
           waiting rather than leaving the twin looking untouched. */
        waiting(answerKey(l.number, r.login, true), h('button.primary', { onclick: act(() => d.respondToInvite(l.number, r.login, true), `You and ${r.name} are partners.`, { key: answerKey(l.number, r.login, true), label: 'Accepting\u2026' }) }, 'Accept')),
        waiting(answerKey(l.number, r.login, false), h('button.danger', { onclick: act(() => d.respondToInvite(l.number, r.login, false), 'Invitation declined.', { key: answerKey(l.number, r.login, false), label: 'Declining\u2026' }) }, 'Decline')));
    }
    if (invites.some(mine)) {
      return h('div.row', h('span.muted', 'Invitation sent'),
        waiting(`cancel:${them}`, h('button.link.danger', { onclick: act(() => d.cancelInvite(l.number, r.login), 'Invitation cancelled.', { key: `cancel:${them}` }) }, 'Cancel')));
    }
    return waiting(`invite:${them}`, h('button', {
      title: `Ask ${r.name} to be your partner for this tournament.`,
      onclick: act(() => d.invitePartner(l.number, r.login), `Invitation sent to ${r.name}.`, { key: `invite:${them}` }),
    }, 'Invite to Partner'));
  };

  const myAcceptedInvite = l.partners?.invitations.find((i) =>
    i.status === 'accepted' && !!myLogin && (i.from.toLowerCase() === myLogin || i.to.toLowerCase() === myLogin));
  const myPartnerLogin = myAcceptedInvite
    ? (myAcceptedInvite.from.toLowerCase() === myLogin ? myAcceptedInvite.to : myAcceptedInvite.from)
    : null;

  const actions = h('div.row');
  /*
   * The button that puts you in or takes you out stands beside the way back,
   * at the top of the page: it is what most people came for. The partners list
   * goes beside the heading of the players it is about.
   */
  const upTop: HTMLElement[] = [];
  let besideList: HTMLElement | null = null;
  const entryButton = (el: HTMLElement): void => { el.classList.add('entry'); upTop.push(el); };
  /* A tournament set aside for particular levels of player. Saying so plainly
     is kinder than letting somebody register and be turned away later. */
  const welcome = amRegistered || welcomes(l.meta, settings.skill);
  /* Why the page is read-only, said once at the top where it is read first,
     and again on the button that is greyed out. */
  const whyNot = !open || welcome ? null : settings.skill === ''
    ? `This tournament is for ${levelPhrase(l.meta)}. If that is you, press Register and choose your skill level.`
    : `This tournament is for ${levelPhrase(l.meta)}, and your settings say ${settings.skill}, so registration is closed for this one. Do have a look at the others on the list — or start a private room and play with whoever you invite.`;
  /* With no level given, there is nothing to turn anybody away for yet: ask. */
  const mayAsk = open && !welcome && settings.skill === '' && d.canAct;
  if (whyNot && !mayAsk) {
    /* The tooltip hangs on the wrapper: a disabled button receives no mouse
       events of its own, so a title on it is never shown. */
    entryButton(h('span.tip', { title: whyNot }, h('button.primary', { disabled: true }, 'Register')));
    actions.append(h('span.muted', 'Not open to your level.'));
  }
  if (open && welcome && myPartnerLogin && d.canAct) {
    actions.append(h('span.tip', { title: `End your partnership with ${who(l, myPartnerLogin)}. You both stay in the tournament, and either of you can find somebody else.` },
      h('button', { onclick: () => void endPartnership(l, myPartnerLogin) }, 'Cancel Partnership')));
  }
  if (open && (welcome || mayAsk)) {
    if (d.canAct) {
      entryButton((amRegistered
        ? waiting('withdraw', h('button.danger.solid', { onclick: () => confirmLeave(l, myPartnerLogin ? who(l, myPartnerLogin) : null, () => void act(async () => {
            await d.withdraw(l.number);
            // Unregistering breaks the partnership too, so the ex-partner's own browser
            // stops treating us as accepted-and-should-auto-register, and sees we split up.
            if (myPartnerLogin) await d.unpair(l.number, myPartnerLogin);
            iJustLeft(l, myId());
          }, UNREGISTERED, { key: 'withdraw', label: 'Unregistering…' })()) }, 'Unregister'))
        : waiting('register', h('button.primary', { title: PARTNERING_NOTE, disabled: full, onclick: (e: Event) => {
          const btn = e.currentTarget;
          askWho(l, () => askAboutClash(l, () => {
            const go = (password: string): void => {
              if (btn instanceof HTMLButtonElement) markBusy(btn, 'Registering…');
              void act(async () => {
                try {
                  /* A fresh one: the name may have been given a moment ago. */
                  await (directory() ?? d).register(l.number, settings.name, settings.pairCode, settings.skill, settings.systems, password, settings.partnerNote);
                } catch (x) {
                  /* A password that is not taken is not worth keeping. */
                  if (password) forgetPassword(l.number);
                  throw x;
                }
                if (password) rememberPassword(password, l.number);
                iJustJoined(l, myId());
              }, justNamed && !settings.systems ? registeredNote() : REGISTERED, { key: 'register', label: 'Registering…' })();
              justNamed = false;
            };
            /* A token is no way past this: the password is what the relay
               asks for, and the relay is what makes an entry count. */
            if (l.meta.lock) askPassword(l, go); else go('');
          }), 'Register');
        } }, full ? 'Full' : 'Register'))));
    } else {
      /* It is asked for again every few seconds, and this gives way to the button. */
      entryButton(h('button.primary', { disabled: true }, 'Register'));
      actions.append(h('span.muted', 'Registration is not answering just now. Trying again\u2026'));
    }
    /*
     * Only while there is a table to go to. Before the start this said
     * "enter" for a room the app takes everybody into by itself; once play is
     * under way it is the only way back for somebody who left, or who came
     * back after the half hour the automatic seating gives up at — and the
     * way a latecomer joins, by taking over a seat a robot is playing.
     */
    if (l.status === 'in progress' && l.pinned) {
      const seated = !!myLogin && pinnedRoster(l).some((r) => r.login.toLowerCase() === myLogin);
      actions.append(h('button.primary', {
        title: seated ? 'Go back to your table.'
          : 'Join by taking over a seat where a robot is playing for somebody who dropped out.',
        onclick: () => askWho(l, () => { leftAt.delete(l.number); void enterRoom(roomInfoOf(l)); }),
      }, seated ? 'Return to Your Table' : 'Take Over a Robot\u2019s Seat'));
    }
  }
  if (open && welcome) {
    const seeking = l.partners?.seekers.length;
    /* Blue, as a way to another page is, once it leads anywhere. */
    besideList = h(amRegistered ? 'button.open.inline' : 'button', {
      /* Finding a partner is something a player in the tournament does:
         inviting anybody from here needs an entry of your own first. */
      disabled: !amRegistered,
      onclick: () => openPartners(l),
      title: amRegistered
        ? 'Players looking for a partner for this tournament'
        : 'Register first — then you can look for a partner, and be found.',
    }, seeking === undefined ? 'Partners List' : `Partners List [${seeking}]`);
  }
  /* Most tournaments are the last one again on another day. Cloning opens the
     same form filled in from this one, so a director who ran a club night on
     Thursday has next Thursday's ready to look over and make. */
  if (canCreate(d)) {
    actions.append(h('button', {
      onclick: () => askClone(l),
      title: 'Make another tournament like this one. You can change anything before it is made.',
    }, 'Clone'));
  }
  if (l.meta.repeat && canStop(l)) actions.append(h('button', { onclick: () => void stopSeries(l),
    title: 'This one is still played, and no more come after it.' }, 'Stop Repeating'));
  /* Beside Clone: the other thing a director does with the tournament as a whole. */
  if (canDelete(l) && !l.results) actions.append(deleteButton(l));

  return h('div',
    /* No link out to the underlying page here: everything on it can be done
       from this view, and where it cannot — registering without a token — the
       link sits with the action it belongs to. */
    h('div.row.backrow',
      h('button.open.inline', { onclick: toList }, '← Tournaments'),
      upTop,
      noticeTag()),
    whyNot ? h('div.note', { style: 'margin-top:10px' }, whyNot) : null,
    l.noPlayers ? h('div.note', { style: 'margin-top:10px' },
      'Cancelled: nobody had registered by the time entries closed.') : null,
    h('div.panel', { style: 'margin-top:10px' },
      /* The name, how it stands and when it starts, all on the line that is
         read first: a page whose facts run down a column in ones pushes the
         players who have entered off the bottom of the window, and they are
         what somebody comes here to see. */
      h('div.row.titlerow', h('h2', l.meta.name), repeatPill(l.meta, `Repeats ${repeatText(l.meta)}${l.meta.from && l.meta.timeZone !== localTimeZone() ? ` (${l.meta.timeZone.replace(/_/g, ' ')} time)` : ''}.`), statusBadge(l),
        h('span.startline', when(l))),
      h('dl.facts.pairs',
        /* How many are in and how many it holds is one fact, not two. */
        /* When it is not known, say that it is not known. The reason is the
           one the service gave, and it goes below where there is room for it,
           rather than being guessed at in four words here. */
        h('dt', 'Players'), h('dd', { title: regs ? '' : l.readError ?? '' }, regs
          ? `${regs.length} of ${l.meta.capacity}${full ? ' \u2014 full' : ''}`
          : `? of ${l.meta.capacity}${l.skimmed ? ' (still loading)' : ''}`),
        h('dt', 'Type'), h('dd', scoringTag(l.meta.scoring), ' ', robotsTag(l.meta)),
        h('dt', 'Open to'), h('dd', levelText(l.meta),
          l.meta.lock ? h('span', ` \u00b7 \u{1F512} password needed${rememberedPassword(l.number) ? ' (you have it)' : ' \u2014 ask the director'}`) : null),
        h('dt', 'Boards'), ((controls) => h('dd', `${boardCount(l.meta)}:  ${boardsText(l.meta)}`,
          l.boards ? h('span.muted', ` \u00b7 from the director's own file${controls ? ', and can still be changed' : ''}`) : null,
          controls))(boardControls(l))),
      /* How the tournament gets going sits beside the button that puts you in
         it rather than on a line of its own above the panel: it is about
         that button, and a line to itself was a line of the page spent. */
      ((note) => { if (note) actions.append(gone(h('span.startnote.muted', note), l)); return null; })(startNote(l)),
      actions,
      /* Said once, in full, where it can be read and reported. */
      l.readError ? h('div.error', { style: 'margin-top:10px' },
        `The entry list could not be read, so this page cannot tell who has registered. ${l.readError}`) : null),
    l.results
      ? h('div.panel', { style: 'margin-top:14px' }, h('div.final-results',
          h('h3', 'Final Results'),
          pastResultsTable(l, l.results)))
      : null,
    /* The hands outlive the session that played them, so a player can go back
       over a board a week later, from any browser. */
    l.results && l.records ? h('div', { style: 'margin-top:14px' }, pastRecordsPanel(l)) : null,
    /* The entry list is for a tournament that has not happened yet: who is in,
       how strong they are, who still needs a partner. Once it has been played
       the results say who was there and what they did, and the same names
       underneath in entry order say nothing again. */
    l.results ? null : h('div.panel', { style: 'margin-top:14px' }, h('div.row.listhead', h('h3', 'Registered Players'), besideList),
      regs && regs.length ? ((waiting: boolean) => h('div.table-scroll', h('table.list.gridded.entries',
        h('thead', h('tr', h('th.num', ''), h('th', 'Player'), h('th', 'Level'), h('th', 'Bidding'), h('th', 'Partner'),
          /* Only where somebody is on it: an empty column of its own reads as
             a mistake in a ruled table. */
          waiting ? h('th', '') : null)),
        /*
         * Strongest first, and players of a system together within that: the
         * list is read to find somebody to play with, and that is the order
         * the question is asked in. The number stays the one they entered
         * under, because it is what decides who has a seat and who is on the
         * waiting list — sorting the rows must not move anybody up the queue.
         */
        h('tbody', byLevelThenSystem(regs).map(({ r, entry }) => h('tr',
          h('td.num', entry + 1), h('td', nameCell(r)),
          h('td.muted', r.skill ?? ''),
          h('td.muted', r.systems ?? ''),
          h('td.muted', partnerCell(r)),
          waiting ? h('td.muted', entry >= l.meta.capacity ? 'waiting list' : '') : null)))))
      )(regs.length > l.meta.capacity)
        : h('p.muted', regs ? 'Nobody yet.'
          : l.skimmed ? 'Reading the entry list\u2026'
          : l.readError ?? 'Could not load registrations.')));
}

/** Asked before anybody is taken out: the button is easily touched by mistake, and it undoes a partnership too. */
function confirmLeave(l: Listing, partner: string | null, go: () => void): void {
  dialog('Unregister?', (close) => h('div',
    h('p', { style: 'margin-top:0' }, 'You will be taken out of ', h('b', l.meta.name), '.',
      partner ? ` Your partnership with ${partner} will end too.` : ''),
    h('div.row', h('span.spacer'), h('button', { type: 'button', onclick: close }, 'Stay Registered'),
      h('button.danger.solid', { type: 'button', onclick: () => { close(); go(); } }, 'Unregister'))));
}

/** The results of a tournament read back from its page, measured against its hands where it kept them. */
function pastResultsTable(l: Listing, r: TournamentResults): HTMLElement {
  const name = myNameIn(l).trim().toLowerCase();
  const isMe = (players: string): boolean => !!name && players.split(' & ').some((x) => x.trim().toLowerCase() === name);
  if (!l.records) return resultsTable(r, null, isMe);
  fetchPastRecords(l);
  const got = pastRecords.get(l.number);
  if (!got?.data) return resultsTable(r, got?.error ? null : 'reading', isMe);
  return resultsTable(r, stateOfRecords(got.data, l.meta.name), pairOfName(got.data, myNameIn(l)) ?? isMe);
}

/** Every pair against the double-dummy result, or null while the solver is at it. */
function ddOf(state: TState): DdRecord[] | null {
  const tricks = new Map([...squaresPlayed(state)].map(([board, squares]) =>
    [board, ddTricks(boardFor(state.config, board), squares)] as const));
  if (!ddFailed() && [...tricks.values()].includes(null)) return null;
  return ddRecords(state, (board) => tricks.get(board) ?? null);
}

/**
 * The ranking. Given the boards as well, it carries what each pair made of
 * their contracts against the solver; `mine` marks the reader's own line, by
 * pair where the boards say which that is and by name where they do not.
 */
function resultsTable(r: TournamentResults, boards: TState | 'reading' | null, mine: number | null | ((players: string) => boolean)): HTMLElement {
  const byImps = r.scoring === 'imps';
  const state = boards === 'reading' ? null : boards;
  const pairs = state ? pairsOfRanking(r.rankings, state) : null;
  const dd = state ? ddOf(state) : null;
  return h('div.table-scroll', h('table.list.gridded.ranking',
    h('thead', h('tr', h('th.num', 'Rank'), h('th', 'Pair'), h('th', 'Dir'),
      byImps ? h('th.num', 'IMPs') : [h('th.num', 'Score'), h('th.num', 'MP')],
      boards ? ddHead() : null)),
    h('tbody', r.rankings.map((x, i) => {
      const pair = pairs?.[i] ?? null;
      const me = typeof mine === 'function' ? mine(x.players) : mine !== null && pair === mine;
      return h(`tr${me ? '.me' : ''}`, me ? { 'aria-current': 'true' } : {}, h('td.num', x.rank), h('td', x.players), h('td', x.direction),
        byImps ? h('td.num', impsText(x.imps ?? 0))
          : [h('td.num', `${Math.round(x.percent)}%`), h('td.num', `${x.matchpoints}/${x.maxMatchpoints}`)],
        boards ? ddCell(!state || dd === null ? null : pair === null ? undefined : dd[pair]) : null);
    }))));
}

/** The system a player prefers, said in the few words they chose. */
const biddingLine = (systems: string): HTMLElement | null =>
  (systems ? h('div.muted', `Bidding: ${systems}`) : null);

/** The "looking for a partner" list for one tournament, with invite/accept/decline. */
function openPartners(initial: Listing): void {
  const d = directory();
  if (!d) return;
  let current = initial;
  let busy = false;
  let err: string | null = null;
  let closed = false;
  let draw: () => void = () => {};
  // Lets refresh() (and the polling timer) push a fresher Listing into this dialog
  // while it's open, so it reflects what the other side has done too, not just mine.
  const sync = (l: Listing): void => { if (!closed && l.number === current.number) { current = l; draw(); } };
  partnersSync = sync;

  dialog(`Partners — ${initial.meta.name}`, () => {
    const body = h('div');
    const myLogin = myId();

    /*
     * Which button is waiting, so the redraw that follows the click can put
     * the spinner back on it. Disabling every button says something is
     * happening; it does not say which thing, and the one that was pressed is
     * the one the eye is on.
     */
    let pending: { key: string; label?: string } | null = null;
    const act = (fn: () => Promise<unknown>, pend?: { key: string; label?: string }) =>
      async (e?: Event): Promise<void> => {
        if (busy) return;
        busy = true; err = null; pending = pend ?? null;
        const btn = e?.currentTarget;
        if (btn instanceof HTMLButtonElement) markBusy(btn, pend?.label);
        draw();
        try {
          await fn();
          current = await d.get(current.number);
          current = await applyAutoRegister(d, current);
          syncListing(current);
        } catch (e2) { err = (e2 as Error).message; }
        busy = false; pending = null; draw();
      };
    const pendingOn = (key: string, btn: HTMLElement): HTMLElement => {
      if (pending?.key === key && btn instanceof HTMLButtonElement) markBusy(btn, pending.label);
      return btn;
    };

    const openNoteDialog = (title: string, submitLabel: string, onSubmit: (note: string) => void, defaultValue = ''): void => {
      dialog(title, (close2) => h('form.grid', { onsubmit: (e: Event) => {
        e.preventDefault();
        onSubmit(val(e.target as HTMLFormElement, 'note'));
        close2();
      } },
        field('Optional note (skill level, convention card, availability…)', h('input', { name: 'note', maxLength: NOTE_MAX, value: defaultValue })),
        h('div.row', h('span.spacer'), h('button', { type: 'button', onclick: close2 }, 'Cancel'), h('button.primary', { type: 'submit' }, submitLabel))));
    };

    draw = (): void => {
      const p = current.partners;
      /* What each player said in Settings, as it came in with their entry. */
      const systemsOf = (login: string): string =>
        current.registrations?.find((r) => r.login.toLowerCase() === login.toLowerCase())?.systems ?? '';
      const amSeeking = !!myLogin && !!p?.seekers.some((s) => s.login.toLowerCase() === myLogin);
      const rows: (HTMLElement | null)[] = [
        h('p.muted', { style: 'margin-top:0' }, 'Players here are looking for a partner for this tournament. Add yourself, then invite someone — or wait to be invited.'),
        err ? h('div.error', err) : null,
        !d.canAct
          ? h('div.note', 'Finding a partner is not available just now. Please try again in a minute.')
          : !myLogin ? h('div.note', 'Set your username in Settings so invitations addressed to you can be recognized.') : null,
      ];

      if (!p) {
        rows.push(h('p.muted', 'Could not load the partner list — too many requests just now.'));
      } else {
        const toMe = p.invitations.filter((i) => i.status === 'pending' && !!myLogin && i.to.toLowerCase() === myLogin);
        if (toMe.length) {
          const inviteRow = (i: Invitation): HTMLElement => h('tr',
            h('td', h('b', who(current, i.from)), biddingLine(systemsOf(i.from)), i.note ? h('div.muted', i.note) : null),
            h('td', h('div.row',
              pendingOn(`accept:${i.from}`, h('button.primary', { disabled: busy,
                onclick: act(() => d.respondToInvite(current.number, i.from, true), { key: `accept:${i.from}`, label: 'Accepting\u2026' }) }, 'Accept')),
              pendingOn(`decline:${i.from}`, h('button.danger', { disabled: busy,
                onclick: act(() => d.respondToInvite(current.number, i.from, false), { key: `decline:${i.from}`, label: 'Declining\u2026' }) }, 'Decline')))));
          rows.push(h('h3', 'Invitations for You'), h('div.table-scroll', h('table.list', h('tbody', toMe.map(inviteRow)))));
        }

        const myAccepted = p.invitations.filter((i) => i.status === 'accepted' && !!myLogin && (i.from.toLowerCase() === myLogin || i.to.toLowerCase() === myLogin));
        for (const i of myAccepted) {
          const partner = i.from.toLowerCase() === myLogin ? i.to : i.from;
          const code = inviteCode(current.number, i.from, i.to);
          if (settings.pairCode !== code) { settings.pairCode = code; saveSettings(settings); }
          const mine = current.registrations?.find((r) => r.login.toLowerCase() === myLogin);
          const registered = !!mine && mine.pairCode?.trim().toLowerCase() === code;
          rows.push(h('div.note', `You and ${who(current, partner)} are partnered!`,
            registered ? ' You are both registered for the tournament together.'
              : d.canAct ? ' Registering you both automatically…'
              : ' Registration is not answering just now. Please try again in a minute.',
            h('div.row', { style: 'margin-top:8px' },
              h('button.primary', {
                title: 'Talk to your partner, and agree the system and description your table will see.',
                onclick: () => openPartnership(current, partner),
              }, 'Chat [Partnership]'),
              d.canAct ? h('button.danger', {
                disabled: busy,
                title: 'End this partnership. You both stay in the tournament, and either of you can find somebody else.',
                onclick: act(() => endPartnership(current, partner)),
              }, 'Cancel Partnership') : null)));
        }

        rows.push(h('h3', 'Looking for a Partner'), h('div.table-scroll', h('table.list', h('tbody',
          p.seekers.length === 0
            ? [h('tr', h('td.muted', 'Nobody yet.'))]
            : p.seekers.map((s) => {
                const isMe = s.login.toLowerCase() === myLogin;
                const withThem = (i: Invitation): boolean =>
                  (i.from.toLowerCase() === myLogin && i.to.toLowerCase() === s.login.toLowerCase())
                  || (i.to.toLowerCase() === myLogin && i.from.toLowerCase() === s.login.toLowerCase());
                const partnered = p.invitations.find((i) => i.status === 'accepted' && withThem(i));
                const sentPending = p.invitations.find((i) => i.status === 'pending' && i.from.toLowerCase() === myLogin && i.to.toLowerCase() === s.login.toLowerCase());
                return h('tr',
                  h('td', h('b', who(current, s.login)), isMe ? ' (you)' : '',
                    biddingLine(systemsOf(s.login)), s.note ? h('div.muted', s.note) : null),
                  h('td', isMe ? null
                    : partnered ? h('span.badge.upcoming', 'Partnered')
                    : sentPending
                      ? h('button', { disabled: busy, onclick: act(() => d.cancelInvite(current.number, s.login)) }, 'Cancel Invite')
                      : h('button', { disabled: busy || !myLogin, onclick: () => openNoteDialog(`Invite ${who(current, s.login)}`, 'Send Invite', (note) => void act(() => d.invitePartner(current.number, s.login, note))()) }, 'Invite')));
              })))));

        rows.push(h('div.row', { style: 'margin-top:10px' },
          amSeeking
            ? h('button.danger.solid', { disabled: busy, onclick: act(() => d.cancelSeekingPartner(current.number)) }, 'Remove Me from the List')
            : h('button.primary', { disabled: busy || !myLogin, onclick: act(() => d.seekPartner(current.number, settings.partnerNote)) }, 'Add Me to the List')));
      }

      body.replaceChildren(...rows.filter((x): x is HTMLElement => x !== null));
    };

    draw();
    // The list is paintable right away from whatever snapshot the page already had,
    // but someone else may have joined, invited or responded since then — refetch
    // on every open so reopening the dialog shows more than just my own actions.
    void (async () => {
      try {
        current = await d.get(current.number);
        current = await applyAutoRegister(d, current);
        syncListing(current);
      } catch (e) { err = (e as Error).message; }
      draw();
    })();
    return body;
  }, () => { closed = true; if (partnersSync === sync) partnersSync = null; }, 'Close');
}

/* --------------------------------------------------------------- dialogs */

function dialog(title: string | Node, build: (close: () => void) => HTMLElement, onClose?: () => void,
  headButton?: string, headSave?: string): void {
  const dlg = h('dialog') as HTMLDialogElement;
  const close = (): void => { dlg.close(); dlg.remove(); onClose?.(); };
  /* The cross is the same door as Escape and as whatever button the dialog
     carries at its foot — useful when that foot is a scroll away. A dialog
     with nothing to fill in has no foot worth keeping, and says Close in
     words up here instead. */
  dlg.append(h('div.dlg-head', h('h2', title),
    headButton
      ? h('button.open.inline.dlg-close', { type: 'button', onclick: close }, headButton)
      : [headSave ? h('button.primary.head-save', { type: 'submit' }, headSave) : null,
        h('button.x', { type: 'button', title: 'Close', 'aria-label': 'Close', autofocus: true, onclick: close }, '\u00d7')]),
  build(close));
  /* On a phone a long form's button is up here, beside its title, where no
     scrolling and no keyboard can hide it. */
  if (headSave) { dlg.classList.add('saves-above'); dlg.querySelector('form')!.id = 'dlg-form'; dlg.querySelector('.head-save')!.setAttribute('form', 'dlg-form'); }
  dlg.addEventListener('cancel', () => { dlg.remove(); onClose?.(); });
  document.body.append(dlg);
  dlg.showModal();
}

const field = (label: string, input: HTMLElement, hint?: string): HTMLElement => h('label', label, input, hint ? h('small', hint) : null);
/** The same, with the explanation on hover rather than under the box. */
const tipped = (label: string, input: HTMLElement, tip: string, shown: string | Node = label): HTMLElement =>
  h('label', { 'data-tip': tip, 'aria-label': `${label}. ${tip}` }, shown, input);
const hiddenIf = (hide: boolean, el: HTMLElement): HTMLElement => { el.hidden = hide; return el; };
const val = (f: HTMLFormElement, name: string): string => String(new FormData(f).get(name) ?? '').trim();

function tokenHelpSteps(): HTMLElement {
  const repoSlug = settings.repo.trim() || 'owner/repository';
  const repoUrl = `https://github.com/${repoSlug}`;
  const tokenUrl = 'https://github.com/settings/tokens?type=beta';
  return h('div.help-steps',
    h('h3', 'How to get a GitHub token'),
    h('ol',
      h('li', 'Sign up or log in at ', h('a', { href: 'https://github.com', target: '_blank', rel: 'noopener' }, 'github.com'), '.'),
      h('li', 'Open ', h('a', { href: tokenUrl, target: '_blank', rel: 'noopener' }, 'Fine-grained tokens'), ' (Settings → Developer settings → Personal access tokens → Fine-grained tokens).'),
      h('li', 'Click “Generate new token”. Name it anything (e.g. “Bridge Break”).'),
      h('li', 'Under Repository access, choose “Only select repositories” and pick ', h('a', { href: repoUrl, target: '_blank', rel: 'noopener' }, repoSlug), '.'),
      h('li', 'Under Permissions → Repository permissions, set Issues to “Read and write”. Leave everything else unchanged.'),
      h('li', 'Click “Generate token” and copy the value into the token field above.')),
    h('p.muted', 'The token is stored in this browser and sent to GitHub. The owner\u2019s is also sent to this site\u2019s own service, to open the list of tournament creators.'));
}

const MAIL = 'ido@MilletSoftware.com';

/**
 * What the application is, for somebody who has just arrived. Everything
 * here is also discoverable by poking about, but a new player should not
 * have to poke about to find out whether this is for them.
 */
/**
 * Testing as somebody else. Each choice reloads the page as that player,
 * keeping the tournament you are looking at. Open a tab per player to have
 * them all at once: the address says who each tab is.
 */
function testSwitcher(): HTMLElement {
  const current = testUser();
  const go = (n: number | null): void => {
    const q = new URLSearchParams(location.search);
    q.delete('as');
    if (n) q.set('as', `test${n}`); else q.set('test', '');
    const qs = q.toString().replace(/=(&|$)/g, '$1');
    location.href = `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`;
  };
  const pick = h('select', { onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; go(v ? Number(v) : null); } },
    h('option', { value: '', selected: current === null }, 'Me'),
    Array.from({ length: TEST_USERS }, (_, i) => h('option', { value: String(i + 1), selected: current === i + 1 }, `Test ${i + 1}`)));
  return h('span.tester', { title: 'Test mode: each tab can be a different player. The choice is in the address, so copy it into another tab to have both.' },
    'Testing as ', pick, current && settings.name !== `Test ${current}` ? ` (${settings.name})` : '');
}

/**
 * Level and description for everyone at the table: what each player's own
 * browser says, filled in from their registration where they have not said.
 */
function tablePlayerInfo(n: TournamentNode): Map<string, TableInfo> {
  const out: Map<string, TableInfo> = n.playerInfo();
  for (const r of room?.listing?.registrations ?? []) {
    const had = out.get(r.login);
    if (r.skill && !had?.skill) out.set(r.login, { ...had, skill: r.skill });
    if (r.systems && !out.get(r.login)?.systems) out.set(r.login, { ...out.get(r.login), systems: r.systems });
  }
  /*
   * What each pair at each table plays, so that nobody has to guess: their
   * own card where they have saved one, the system they both own to where
   * they have not, and the robots' own system wherever a robot sits.
   */
  const robots = n.state?.config.robots === '2/1' ? '2/1' : 'SAYC';
  for (const t of n.state?.tables ?? []) {
    for (const [a, b] of [['N', 'S'], ['E', 'W']] as const) {
      const pa = t.seats[a];
      const pb = t.seats[b];
      if (!pa || !pb) continue;
      const card: PairCard = pa.bot || pb.bot
        ? { system: robots, vsNt: '', note: '' }
        : pairAgreement({ id: pa.id, systems: out.get(pa.id)?.systems as SystemPref },
          { id: pb.id, systems: out.get(pb.id)?.systems as SystemPref });
      /* A card the two of them wrote, as against a system worked out from
         what each plays: only the first speaks for the partnership, and only
         the first stands in for what a player says about himself. */
      const written = !pa.bot && !pb.bot && pairCards.has(pairKey(pa.id, pb.id));
      for (const id of [pa.id, pb.id]) {
        out.set(id, { ...out.get(id), pairSystem: card.system, ...(written ? { pairCard: true } : {}),
          ...(card.vsNt ? { pairVsNt: card.vsNt } : {}), ...(card.note ? { pairNote: card.note } : {}) });
      }
    }
  }
  return out;
}

/** What the table knows about one player: their own words, and their pair's. */
export interface TableInfo {
  note?: string; skill?: string; systems?: string;
  pairSystem?: string; pairVsNt?: string; pairNote?: string;
  /** True only where the pair wrote a card, not where one was inferred. */
  pairCard?: boolean;
}

/** A name with the level in square brackets after it, where one is known. */
const playerTitle = (p: { name: string; skill?: string }): string =>
  (p.skill ? `${p.name} [${p.skill}]` : p.name);

/** What the robots play, in one sentence, for the player card and the How Robots Bid page alike. */
function robotConventions(sys: 'sayc' | '2/1'): string {
  return (sys === '2/1' ? 'two-over-one game forcing, forcing 1NT over a major, ' : '')
    + '5-card majors, 1\u2666 promises four, 1\u2663 can be short, 15\u201317 1NT, Stayman, Jacoby transfers, '
    + 'strong 2\u2663, weak twos and pre-empts, weak jump raises, Jacoby 2NT, splinters, help-suit game tries, '
    + 'control bids (ace or void), reverses with Ingberman 2NT, fourth suit forcing (one round), '
    + 'take-out and negative doubles, Michaels, unusual 2NT, cue bids that ask for a stopper and Blackwood.';
}

/** How the robots bid: the system in full, convention by convention. */
function openRobotBidding(): void {
  const item = (name: string, ...what: (string | Node)[]): HTMLElement => h('li', h('b', name), ' — ', ...what);
  dialog('How Robots Bid', () => h('div.about',
    h('div.callout', { style: 'border-left:4px solid var(--accent);background:rgba(31,92,69,.07);padding:8px 12px;margin:0 0 14px;border-radius:4px' },
      h('b', 'Robots explain every bid they make. '),
      'Each bid and double a robot makes carries its meaning in plain words, artificial or not — point at the call in '
      + 'the auction (or tap it) to read it, for example “Control bid: the ace or a void in clubs”. Your own calls '
      + 'show the alert text you type.'),
    h('p', 'Robots bid the system the tournament’s director chose for them, shown on the tournament page: ',
      h('b', 'SAYC'), ' (Standard American Yellow Card) or ', h('b', '2/1'), ' (two-over-one game forcing). '
      + 'Everything below applies to both, except where 2/1 is named. Robots read every call at the table, yours included, '
      + 'by the same rules, so a robot partner answers your conventions; a call outside the system is read as natural.'),

    h('h3', 'Openings'),
    h('ul',
      item('1♠ / 1♥', 'five or more cards, 12–21 points (a little lighter with two long suits).'),
      item('1♦', 'four or more diamonds, 12–21.'),
      item('1♣', 'can be short: two or more clubs. Without a five-card major the longer minor is opened; with 3-3 in '
        + 'the minors, and with four spades, four hearts, three diamonds and two clubs, it is 1♣. Alerted.'),
      item('1NT', '15–17, balanced.'),
      item('2NT', '20–21, balanced.'),
      item('Strong 2♣', '22 or more, artificial and forcing. 2♦ is the waiting answer; opener’s 2NT rebid '
        + 'shows 22–24 balanced and is answered like a no-trump opening (Stayman, transfers).'),
      item('Weak twos', '2♦, 2♥, 2♠: six cards, 5–10 points, two of the top three honours or three of '
        + 'the top five, no four-card major on the side.'),
      item('Pre-empts', 'three level: seven cards, 5–10; four of a major: eight cards. Not made in fourth seat.')),

    h('h3', 'After a No-Trump Opening (1NT and 2NT)'),
    h('ul',
      item('Stayman', '2♣ (3♣ over 2NT) asks for a four-card major; 8 or more points over 1NT. '
        + 'Opener answers hearts first, 2♦ with neither.'),
      item('Jacoby transfers', '2♦ for hearts, 2♥ for spades, five or more cards; opener completes the transfer.'),
      item('Quantitative 4NT', 'invites 6NT; opener accepts with a maximum.'),
      item('After their overcall', 'transfers still apply, and a double of the suit that took the transfer or Stayman away '
        + 'makes it instead (“stolen bid”); otherwise natural, to play.')),

    h('h3', 'Responding to One of a Suit'),
    h('ul',
      item('Single raise', '2 of a major: three or more cards, 6–10 (counting shortness).'),
      item('Jacoby 2NT', 'over a major: four or more cards, game values (13+), forcing. Opener: 3 of the major with 18+, '
        + '3NT with 15–17, 4 of the major with a minimum.'),
      item('Splinters', 'over a major, a double jump in a new suit (1♥–3♠, 4♣, 4♦; '
        + '1♠–4♣, 4♦, 4♥): four or more trumps, 12–16 points, a singleton or void in the suit '
        + 'named. Opener discounts kings, queens and jacks opposite the shortness, then signs off in game, makes a control '
        + 'bid, or asks for aces.'),
      item('Weak jump raise', 'four or more cards, fewer than 6 points.'),
      item('Pre-emptive 4 of a major', 'five or more cards, a weak hand with shortness.'),
      item('No limit raise in SAYC', 'an invitational hand with support bids a new suit first and raises next time.'),
      item('New suits', 'one level: four or more cards, 6+, forcing. Two level: 10+ in SAYC, forcing one round.'),
      item('2/1 game force', '(2/1 only) a new suit at the two level over 1♥/1♠ forces to game (12–13+); '
        + '1NT over a major is forcing for one round, 6–12.'),
      item('1NT / 2NT / 3NT', '6–10 with nothing else to bid; 2NT over a minor 13–15 forcing to game; '
        + '3NT 16–18 balanced.')),

    h('h3', 'Opener’s Rebid'),
    h('ul',
      item('Reverses', 'opener only: a new suit at the two level ranking above the first (1♦–1♠–2♥): '
        + '17 or more, the first suit longer, forcing. Responder’s 2NT is the weak relay (Ingberman): up to 6 points, '
        + 'asks opener to bid 3♣, after which responder passes or picks the part-score. Every other answer is natural '
        + 'and forces to game. Opener with 19 or more bids 3NT over the relay instead.'),
      item('Responder\u2019s second suit', 'with no opposing bids, a new suit after opener rebids the first suit or no-trump (1♦–1♠–2♦–2♥, 1♦–1♠–1NT–2♥) '
        + 'is natural and forcing for one round. Not if responder passed at first or bid 1NT.'),
      item('Jump shift', 'a jump in a new suit: 19 or more, forcing (to game in 2/1).'),
      item('Raises of responder’s major', 'single raise a minimum with four (or three) cards, jump raise 16–18, '
        + 'game 19+.'),
      item('Help-suit game tries', 'after 1♥–2♥ or 1♠–2♠, opener with 16–18 bids a new suit '
        + 'below three of the major, in a weak suit of three or more cards. Responder bids game with help there (at most one '
        + 'loser in its first three cards) or a maximum, and otherwise signs off at the three level. Never passed.')),

    h('h3', 'Later in the Auction'),
    h('ul',
      item('Fourth suit forcing', 'when opener has bid two suits and responder one, responder’s bid of the fourth suit '
        + 'asks opener to say more. It says nothing about that suit, is forcing for one round only, and robots make it with '
        + '13 or more. Opener shows, in order: three-card support for responder’s suit, a stopper (no-trump), a sixth '
        + 'card in the first suit, a fifth in the second.'),
      item('Once a suit is agreed', 'a new suit (one our side has not yet bid) is never passed and never a place to play: '
        + 'below three of an agreed major (three no-trump for a minor) it is a game try; above it, a control bid. A suit '
        + 'already bid keeps its natural meaning.'),
      item('Placing the contract', 'robots add up what the partnership has shown: an eight-card fit to play in, majors first, '
        + 'about 25 points for game, 33 for slam. Points are high-card points plus one for each card over four in a suit; '
        + 'once a fit is found, shortness counts too.')),

    h('h3', 'Slam'),
    h('ul',
      item('Control (cue) bids', 'show first-round control only: the ace or a void, cheapest first. A robot with slam '
        + 'values starts them once a major is agreed; partner shows its own cheapest ace or void below five of the major, '
        + 'signs off in the major, or uses Blackwood. Forcing for one round. Kings and singletons are not shown.'),
      item('Blackwood', '4NT asks for aces: 5♣ none or four, 5♦ one, 5♥ two, 5♠ three. Robots ask with '
        + 'about 33 points between the hands and a fit, bid six with three aces between the hands, and stop at five when '
        + 'two are missing. 4NT directly over partner’s '
        + 'no-trump is quantitative instead.')),

    h('h3', 'When They Open'),
    h('ul',
      item('Overcalls', 'one level: five or more cards, 8–16; two level: six cards or a good five, 11–16; '
        + 'three level: a good six-card suit and opening values. Weak jump overcalls: six cards (seven at the three level).'),
      item('1NT overcall', '15–18, balanced, their suit stopped.'),
      item('Take-out double', 'support for the unbid suits with opening values, or any strong hand (17+). The doubler’s '
        + 'partner must bid; a cue bid of their suit is strong and asks the doubler to choose.'),
      item('Michaels', 'a cue bid of their one-level opening, in any seat. Over a minor: five hearts and five spades. '
        + 'Over a major: five of the other major and five of a minor; partner bids the major with three cards, '
        + 'or 2NT to ask for the minor. Never passed.'),
      item('Unusual 2NT', 'five or more cards in each of the two lowest unbid suits.'),
      item('Over their 1NT', 'double is for penalty, 16 or more; a two-level suit is natural, six cards or a good five.'),
      item('Penalty doubles later', 'at the three level and above, when our side holds the balance of the points.')),

    h('h3', 'When They Interfere'),
    h('ul',
      item('Negative double', 'through 2♠: four cards in the unbid major or majors, 6+ at the one level, 8+ higher.'),
      item('Cue raise', 'once partner has bid a suit, a two-level bid of theirs: limit values or better with '
        + 'support for partner, forcing.'),
      item('Cue bid', 'higher, up to 3♠, a bid of theirs asks partner to bid no-trump with a stopper in their suit: '
        + 'game values without one. Partner answers 3NT with a stopper, or goes back to our suit without one. '
        + 'Above 3♠ a bid of their suit is a control bid. A cue bid is never passed.'),
      item('Redouble', 'after their take-out double: 10 or more, usually without a fit.')),

    h('h3', 'What They Don’t Do'),
    h('ul',
      h('li', 'No psychs, no second-round controls in cue bidding, no responder’s reverses, no Drury, no inverted minors, '
        + 'no new minor forcing.'),
      h('li', 'Competitive judgment is simple: they compete as high as their fit allows and double when their side holds '
        + 'the balance of the points.')),
  ), undefined, 'Close');
}

/** How the robots play the cards. */
function openRobotPlay(): void {
  dialog('How Robots Play', () => h('div.about',
    h('h3', 'No Peeking'),
    h('p', 'A robot sees only what a person in its seat would see: its own cards, dummy once it is down, and every card played. '
      + 'It never looks at the hidden hands.'),
    h('h3', 'Simulation'),
    h('ul',
      h('li', 'Before each card, the robot deals the cards it cannot see at random, many times over: usually 24 to 60 '
        + 'different layouts in two or three seconds.'),
      h('li', 'Every layout respects what is known: the cards already played, who has shown out of which suit, '
        + 'and what each player\u2019s bidding showed about points and suit lengths.'),
      h('li', 'For each layout a double-dummy solver works out how many tricks every card it could play would take, '
        + 'if everyone then played perfectly with all the cards in view.'),
      h('li', 'It plays the card that does best on average across the layouts, leaning towards the cards that make or '
        + 'defeat the contract. Between cards that do equally well, a defending robot chooses the one that signals '
        + '(below); otherwise common sense breaks the tie.'),
      h('li', 'This is the method made standard by GIB, the robots on Bridge Base Online.')),
    h('h3', 'What That Means at the Table'),
    h('ul',
      h('li', 'It is not double dummy: the robot can guess wrong, just as a person can, when the layouts it deals mislead it.'),
      h('li', 'Each layout assumes perfect play from then on, so a robot rarely plays for an opponent\u2019s mistake, '
        + 'and it does not set out to deceive.'),
      h('li', 'Robots read the opening lead against no-trump (below), but not yet the other signals: a robot partner does not '
        + 'change its play because of your attitude, count or discards.')),
    h('h3', 'Leads and Signals (Standard Carding)'),
    h('p', 'Defending robots signal only with cards that do no worse than any other, so a signal never costs them a trick. '
      + 'Declarer does not signal, and trumps are not used to signal.'),
    h('ul',
      h('li', h('b', 'Leads'), ' \u2014 in a suit nobody has bid, a small card from a suit with an honour (ace, king, queen or jack) '
        + 'shows interest and asks for a return; the highest spot card from a suit without one is \u201ctop of nothing\u201d. '
        + 'Against no-trump, from four or more cards, the lead is fourth best. From any doubleton, the higher card '
        + '(the king from king-queen, the eight from eight-seven); from touching honours or the ten, the top one.'),
      h('li', h('b', 'Attitude'), ' \u2014 following to partner\u2019s lead, high encourages (an honour in the suit, or a doubleton '
        + 'to ruff in a trump contract) and low discourages.'),
      h('li', h('b', 'Count'), ' \u2014 following to declarer\u2019s lead, the first time in a suit: high then low shows an even '
        + 'number of cards, low an odd number.'),
      h('li', h('b', 'Discards'), ' \u2014 the first discard is attitude: a high spot card in a suit with the ace or king-queen asks '
        + 'for it; otherwise the lowest card of a suit not wanted.'),
      h('li', h('b', 'Against no-trump'), ' \u2014 an opening lead in a suit nobody bid is read as fourth best: four or more '
        + 'cards, and with a spot card (2 to 9) exactly three cards higher than it (the Rule of Eleven); a small card (2 to 5) '
        + 'also shows an honour. A robot that gets the lead returns the suit its partner led, '
        + 'unless it bid that suit itself or something else is clearly better (cashing the setting tricks, say).'),
      h('li', h('b', 'Not played'), ' \u2014 suit-preference signals, and trump echoes.')),
  ), undefined, 'Close');
}

/** A player's name, level and description, with room to read them. */
function openPlayerInfo(
  p: { name: string; robot: boolean; skill?: string; systems?: string; pairSystem?: string; pairVsNt?: string; pairNote?: string; pairCard?: boolean; note?: string; partner?: string },
  robots?: 'sayc' | '2/1',
): void {
  if (p.robot) {
    dialog(playerTitle(p), () => h('div.about',
      h('ul',
        h('li', h('b', robots === '2/1' ? '2/1:' : 'SAYC:'), ' ', robotConventions(robots ?? 'sayc')),
        h('li', h('b', 'Explains every bid it makes'), ' via alert: point at a robot’s call in the auction to read it.'),
        h('li', 'For each card play, the robot solves multiple random hands that match the visible information. '
          + 'It plays the card that does best on average. The random hands respect the cards played, who has shown out of a suit, '
          + 'and what each player\u2019s bidding showed. The robot only uses what a player in its seat could see (Fair Play).'),
        h('li', h('b', 'Standard carding'), ' on defence: low from an honour and top of nothing on lead, attitude on '
          + 'partner\u2019s lead, count on declarer\u2019s, attitude on the first discard.'),
        h('li', 'Full details: ',
          h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); openRobotBidding(); } }, 'How Robots Bid'), ' · ',
          h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); openRobotPlay(); } }, 'How Robots Play'))),
      ), undefined, 'Close');
    return;
  }
  /*
   * Where a pair has filled in a card, the card answers for the partnership
   * and the player's own system and description are the same answer written
   * twice — so they give way to it, and the card is set apart under a heading
   * of its own rather than listed among the player's own facts.
   */
  const hasPair = !!p.pairCard;
  /* The card is two short things: what they play, and what they say about it.
     Under a heading of its own neither needs a word in front of it. */
  const agreed = [p.pairSystem, p.pairVsNt].filter(Boolean).join(', ');
  dialog(playerTitle(p), () => h('div',
    h('dl.facts',
      hasPair ? null : [h('dt', 'Bidding'), h('dd', p.systems || h('span.muted', 'Not given'))],
      hasPair ? null : [h('dt', 'Description'), h('dd', p.note || h('span.muted', 'No description'))],
      p.partner ? [h('dt', 'Partner'), h('dd', p.partner)] : null),
    hasPair
      ? h('div.paircard', h('h4', 'Pair Card'),
          agreed ? h('div.plays', agreed) : null,
          p.pairNote ? h('p.pairnote', p.pairNote) : null)
      : null), undefined, 'Close');
}

/*
 * On a phone, everything the header and the list's own row offer, in one
 * menu by the title: the page starts with the tournaments, not with a wall
 * of buttons. Creating a tournament is offered only to someone who can.
 */
let menuOpen = false;
function phoneMenu(): HTMLElement {
  const d = directory();
  const go = (what: () => void) => () => { menuOpen = false; render(); what(); };
  const items: [string, () => void][] = [
    ['Settings', openSettings],
    ['About', openAbout],
    ['Play vs Robots', startDemo],
    ...(canLearn() ? [['Learn', openLearn] as [string, () => void]] : []),
    ['Private Room', joinByCode],
    ...(inLiveTournament() ? [] : [['Lobby', openLobby] as [string, () => void]]),
    /* Offered to everyone, so that every player learns tournaments can be made:
       without a token, it says how to get one. */
    ['Create Tournament', () => (canCreate(d) ? openCreate() : howToCreate())],
  ];
  const toggle = h('button.menu-toggle', {
    'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen), 'aria-label': 'Menu',
    onclick: (e: Event) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      render();
      /* A tap anywhere else closes it. */
      if (menuOpen) setTimeout(() => document.addEventListener('click', () => { if (menuOpen) { menuOpen = false; render(); } }, { once: true }));
    },
  }, '\u2630');
  return h('div.menu-wrap', toggle,
    menuOpen ? h('div.menu', { role: 'menu' },
      items.map(([label, what]) => h('button', { role: 'menuitem', onclick: go(what) }, label))) : null);
}

/** A picture of something the site shows, for a reader who has not played a tournament to see it in. */
function openExample(title: string, file: string, width: number, height: number, alt: string): void {
  /* On a phone it is shrunk past reading. On a page of its own the browser
     lets it be zoomed, and coming back finds the site where it was. */
  const src = new URL(`./${file}`, document.baseURI).href;
  dialog(title, () => h('div.about',
    h('a.example-link', { href: src, target: '_blank', rel: 'noopener', title: 'Open in a new tab' },
      h('img.example', { src, width, height, alt })),
    h('span.phone-only.muted', 'Tap the picture, then pinch to zoom.')), undefined, 'Close');
}

const openResultsExample = (): void => openExample('Results Analysis', 'results-analysis.png', 528, 501,
  'Final results of a tournament. Beside each pair\u2019s rank and score, a Solver bar shows the share of '
  + 'boards on which they exceeded (dark blue), met (pale blue) or fell short of (orange) the double dummy result for the contract played. '
  + 'Below it, a player\u2019s own boards, each with the tricks by which their side beat, met or missed that result.');

const openSolverBoxExample = (): void => openExample('Solver Boxes', 'score-box.png', 858, 463,
  'A solver box: the tricks North, South, East and West can each make in clubs, diamonds, hearts, spades and no trumps, '
  + 'with Par Score minus 660 and Par East-West three no trumps with two overtricks. It sits under the auction, and beside it is the tooltip that explains the table, par and lines of play.');

const openLineExample = (): void => openExample('Play with Solver Hints', 'solver-line-of-play.png', 1159, 466,
  'A line of play in the hand records. West\u2019s eleven tricks in no trumps are picked in the solver box, East is to play, and each of '
  + 'East\u2019s cards carries the tricks it leads to: blue for the best cards, orange for those that cost tricks.');

const openQuizExample = (): void => openExample('Tutorials & Quizzes', 'tutorials-quizzes.png', 720, 520,
  'A quiz hand on Losing Trick Count. Partner opened one spade, and the answer, three spades, is explained by counting the losers in each suit.');

const openBenchmarkExample = (): void => openExample('Benchmark Your Bidding', 'benchmark-bidding.png', 641, 838,
  'The Bidding Benchmark in the hand records. In the table of boards a sign beside each number says whether the bidding was the same as the robots\u2019, close, or different. '
  + 'On board 4 the player\u2019s third call was five clubs, where SAYC would choose three no trumps. The panel says what each call means, and the call is outlined in the auction below.');

/**
 * A link to an example. Its address is the picture's own, so that a copy of
 * the link, or a new tab opened from it, is the picture and not this site;
 * an ordinary click shows it here.
 */
const exampleLink = (label: string, file: string, open: () => void): HTMLElement =>
  h('a.more', { href: new URL(`./${file}`, document.baseURI).href, 'data-tip': 'See an example', 'aria-label': `${label}: see an example`,
    onclick: (e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); open(); } }, label);

function openAbout(): void {
  /* The version sits in the heading, so the whole dialog fits without scrolling,
     and a player can still say which code they were running when something
     looked wrong. */
  const version = `Version ${BUILD === 'dev' ? 'dev'
    : new Date(BUILD).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
  dialog(h('span', 'About Bridge Break ',
    h('small.muted', { style: 'font-size:.8rem;font-weight:400;white-space:nowrap;margin-left:.4rem' }, version)), () => h('div.about',
    h('ul',
      h('li', h('b', 'Robots.'), ' They fill any empty or timed-out seat. If you leave, a robot takes '
        + 'over your seat at once, and you can come back to it later. Latecomers can take a robot\u2019s place. Robots ',
        h('a.more', { href: '#', 'data-tip': 'How Robots Bid', 'aria-label': 'How Robots Bid',
          onclick: (e: Event) => { e.preventDefault(); openRobotBidding(); } }, 'Bidding'), ' & ',
        h('a.more', { href: '#', 'data-tip': 'How Robots Play', 'aria-label': 'How Robots Play',
          onclick: (e: Event) => { e.preventDefault(); openRobotPlay(); } }, 'Play'), '.'),
      h('li', h('b', 'Rejoin after Timeouts.'), ' A button click allows you to replace the robot that replaced you.'),
      h('li', h('b', 'Start tournaments.'), ' Get your tournament creation code approved under Settings and create public or password-protected '
        + 'tournaments. Optionally, upload boards using PBN or LIN formats.'),
      h('li', h('b', 'Skill Levels.'), ' Tournaments may limit the range of allowed skill levels.'),
      h('li', exampleLink('Results Analysis', 'results-analysis.png', openResultsExample), ' A Double Dummy Solver shows how often each pair exceeded, met, or fell '
        + 'short of the best possible result for the contracts played. It also shows this for each board you played.'),
      h('li', exampleLink('Solver Boxes', 'score-box.png', openSolverBoxExample), ' For every board, hand records use the solver to show the tricks each player '
        + 'can make in each suit and no trumps, plus the par score and contract.'),
      h('li', exampleLink('Play with Solver Hints', 'solver-line-of-play.png', openLineExample), ' Click any blue number in a Solver Box to '
        + 'play that contract card by card, with the tricks each card leads to.'),
      h('li', exampleLink('Tutorials & Quizzes', 'tutorials-quizzes.png', openQuizExample), ' Click ', h('b', 'Learn'), ' for short lessons on bidding conventions, discards, '
        + 'and opening leads. Each has a quiz with new hands every time, and explains every answer.'),
      h('li', exampleLink('Benchmark Your Bidding', 'benchmark-bidding.png', openBenchmarkExample), ' Compare your bids to what 2/1 or SAYC robots would have bid.'),
      h('li', h('b', 'Private rooms.'), ' Enter or share a private room code with the players you wish to invite.')),

    h('h3', 'First Steps'),
    h('ol',
      h('li', 'Open ', h('b', 'Settings'), ' and enter a name, skill level, and a short description.'),
      h('li', 'Click ', h('b', 'Play a Demo vs Robots'), ' to learn how bidding, alerting, and playing works.'),
      h('li', 'Pick a tournament and ', h('b', 'Register'),
        ' to be randomly paired or use the Partners List.'),
      h('li', 'If you exceed the timeout limit set by the tournament director for each bid/play, '
        + 'you will be replaced by a Robot. Each player\u2019s first bid, the opening lead, dummy\u2019s first card '
        + 'and the first card after it get three times as long; a \u23F3',
        clockSample(), 'progress bar below the table shows timeout status. ',
        h('b', 'You can select the tournament and click an option to be reseated to '
          + 'rejoin your partner.'))),

    h('p', 'Developer: Ido Millet, ', h('a', { href: `mailto:${MAIL}`, target: '_blank', rel: 'noopener' }, MAIL)),
    ), undefined, 'Close');
}

/* ----------------------------------------------------------- passwords */

/**
 * A password this browser has had accepted for a tournament, so that leaving
 * the table, timing out or coming back tomorrow does not mean asking again.
 * It is kept for the one tournament, never shown, and goes when it stops
 * working.
 */
const passwordKey = (number: number): string => `bridge-p2p:pw:${settings.repo}:${number}`;

function rememberPassword(password: string, number: number): void {
  try { localStorage.setItem(passwordKey(number), password); } catch { /* no storage */ }
}

function rememberedPassword(number: number): string {
  try { return localStorage.getItem(passwordKey(number)) ?? ''; } catch { return ''; }
}

function forgetPassword(number: number): void {
  try { localStorage.removeItem(passwordKey(number)); } catch { /* no storage */ }
}

/**
 * Ask for the password of a tournament that takes one, and hand it on. The
 * answer is tried by the relay, so a wrong one comes back as a refusal and
 * the asking starts again.
 */
function askPassword(l: Listing, use: (password: string) => void): void {
  const had = rememberedPassword(l.number);
  if (had) { use(had); return; }
  dialog(`${l.meta.name} takes a password`, (close) => {
    const box = h('input', { type: 'password', autocomplete: 'off', maxLength: 128,
      placeholder: 'The password the director gave you' }) as HTMLInputElement;
    setTimeout(() => box.focus(), 50);
    return h('form', { onsubmit: (e: Event) => {
      e.preventDefault();
      const said = box.value.trim();
      if (!said) return;
      close();
      use(said);
    } },
      h('p.muted', { style: 'margin-top:0' }, 'Only the players the director gave it to can enter this one. You will not be asked again on this device once it is accepted.'),
      box,
      h('div.row', { style: 'margin-top:12px' }, h('span.spacer'),
        h('button', { type: 'button', onclick: close }, 'Cancel'),
        h('button.primary', { type: 'submit' }, 'Enter')));
  });
}

/* ---------------------------------------------------------- partnership */

/** Pair cards, read once and kept for the page: they change rarely. */
let pairCards: Map<string, PairCard> = new Map();
let pairCardsAt = 0;

async function loadPairCards(force = false): Promise<void> {
  const d = directory();
  if (!d) return;
  if (!force && Date.now() - pairCardsAt < 60_000) return;
  try { pairCards = await d.pairCards(); pairCardsAt = Date.now(); } catch { /* next time */ }
}

/**
 * What a pair play, and what they want the table to know: their own card
 * where they have saved one, otherwise the system they both own to.
 */
function pairAgreement(a: { id: string; systems?: SystemPref }, b: { id: string; systems?: SystemPref }): PairCard {
  const card = pairCards.get(pairKey(a.id, b.id));
  return card ?? { system: systemBetween(a, b), vsNt: '', note: '' };
}

/**
 * The room where two partners talk. Live only: what is said here is said
 * between them and kept by neither, unlike the card below it.
 */
function openPartnership(l: Listing, partner: string): void {
  const d = directory();
  const me = myId();
  if (!d || !me) return;
  const key = pairKey(me, partner);
  const theirName = who(l, partner);
  let said: { name: string; text: string }[] = [];
  let transport: Transport | null = null;
  let err: string | null = null;
  let busy = false;
  let closed = false;
  let draw: () => void = () => {};

  /* The card as it stands, and whether this side has it in hand unsaved: a
     card read from the page must not overwrite what somebody is writing. */
  let card = pairAgreement(
    { id: me, systems: settings.systems },
    { id: partner, systems: l.registrations?.find((r) => r.login.toLowerCase() === partner.toLowerCase())?.systems },
  );
  let unsaved = false;
  let sysEl: HTMLSelectElement | null = null;
  let vsEl: HTMLInputElement | null = null;
  let noteEl: HTMLTextAreaElement | null = null;
  let sending: ReturnType<typeof setTimeout> | null = null;
  /* Whether the partner has this open too, which is what decides whether
     their side of the card arrives as it is written or only once saved. */
  let together = false;

  const show = (c: PairCard): void => {
    card = c;
    /* Never under the cursor: whoever is typing in a field keeps it. */
    if (sysEl && document.activeElement !== sysEl) sysEl.value = c.system;
    if (vsEl && document.activeElement !== vsEl) vsEl.value = c.vsNt;
    if (noteEl && document.activeElement !== noteEl) noteEl.value = c.note;
  };

  /** What the two of them have saved, when nothing is being written here. */
  const readSaved = async (): Promise<void> => {
    await loadPairCards(true);
    const saved = pairCards.get(key);
    if (saved && !unsaved && !closed) show(saved);
  };

  /** What this side is writing, as it is written: the pad is shared. */
  const sendDraft = (): void => {
    if (sending) clearTimeout(sending);
    sending = setTimeout(() => {
      sending = null;
      transport?.send({ k: 'draft', system: sysEl?.value ?? card.system, vsNt: vsEl?.value ?? card.vsNt, note: noteEl?.value ?? card.note });
    }, 500);
  };

  const typing = (): void => { unsaved = true; sendDraft(); };

  void (async () => {
    try {
      transport = settings.transport === 'local'
        ? localTransport(`pair:${key}`)
        : (await import('../net/trystero')).trysteroTransport(`pair:${key}`);
      transport.onPeerJoin(() => { together = true; draw(); sendDraft(); });
      transport.onPeerLeave(() => { together = (transport?.peers().length ?? 0) > 0; draw(); });
      together = transport.peers().length > 0;
      transport.onMessage((msg) => {
        const m = msg as { k?: string; text?: string; name?: string; system?: string; vsNt?: string; note?: string };
        if (m.k === 'say' && typeof m.text === 'string') {
          said.push({ name: String(m.name ?? theirName).slice(0, 40), text: m.text.slice(0, CHAT_MAX) });
          said = said.slice(-50);
          draw();
          return;
        }
        /* Their side of the card: what they are writing, or what they saved. */
        if (m.k === 'draft' || m.k === 'card') {
          if (m.k === 'draft') unsaved = true;
          show({
            system: m.system === '2/1' ? '2/1' : 'SAYC',
            vsNt: String(m.vsNt ?? '').slice(0, PAIR_NOTE_MAX),
            note: String(m.note ?? '').slice(0, PAIR_NOTE_MAX),
          });
          if (m.k === 'card') { unsaved = false; void loadPairCards(true); }
          return;
        }
        /* Somebody has just opened their side: show them where this one is. */
        if (m.k === 'here') { together = true; draw(); if (unsaved) sendDraft(); }
      });
      transport.send({ k: 'here' });
    } catch { err = 'Could not open the chat.'; draw(); }
  })();

  void readSaved();
  /* And a look at the page now and then, for a partner who saved while this
     side was closed, or whose message did not reach it. */
  const poll = setInterval(() => { if (!closed) void readSaved(); }, 20_000);

  dialog(`Chat — you and ${theirName}`, (close) => {
    const body = h('div');
    const box = h('input', { maxLength: CHAT_MAX, placeholder: `Say something to ${theirName}…`, autocomplete: 'off' }) as HTMLInputElement;
    noteEl = h('textarea', { name: 'note', rows: 2, maxLength: PAIR_NOTE_MAX, oninput: typing,
      placeholder: 'e.g. Natural discards, weak 1NT, 1C can be short, Bergen raises' }, card.note) as HTMLTextAreaElement;
    vsEl = h('input', { name: 'vsnt', maxLength: PAIR_NOTE_MAX, oninput: typing, autocomplete: 'off',
      placeholder: 'Natural, Cappelletti, DONT, \u2026 ?', value: card.vsNt }) as HTMLInputElement;
    sysEl = h('select', { onchange: typing },
      ['SAYC', '2/1'].map((x) => h('option', { value: x, selected: card.system === x }, x))) as HTMLSelectElement;

    const save = async (): Promise<void> => {
      if (busy) return;
      busy = true; err = null; draw();
      const system = sysEl?.value === '2/1' ? '2/1' : 'SAYC';
      const vsNt = vsEl?.value ?? '';
      const note = noteEl?.value ?? '';
      try {
        if (d.canWrite) await d.openPairs();
        await d.savePairCard(key, system, vsNt, note);
        await loadPairCards(true);
        unsaved = false;
        /* So the other side has it without waiting for the page to be read. */
        transport?.send({ k: 'card', system, vsNt, note });
        notice = 'Your pair card is saved.';
      } catch (e) { err = (e as Error).message; }
      busy = false; draw();
      render();
    };

    const where = h('p.muted');
    draw = (): void => {
      where.textContent = together
        ? `${theirName} has this open: what either of you types appears on the other's screen within a second.`
        : `${theirName} does not have this open. Anything you save is waiting for them when they do, and the page is looked at every 20 seconds for their side of it.`;
      body.replaceChildren(...[
        err ? h('div.error', err) : null,
        said.length
          ? h('div.chat', said.map((m) => h('div.chat-line', h('b', `[${m.name}]: `), m.text)))
          : h('p.muted', 'Nothing said yet. What is said here is live between the two of you and is not kept.'),
      ].filter((x): x is HTMLElement => x !== null));
    };
    draw();

    return h('div',
      body,
      h('form.row', { style: 'margin-top:10px', onsubmit: (e: Event) => {
        e.preventDefault();
        const text = box.value.trim().slice(0, CHAT_MAX);
        if (!text) return;
        box.value = '';
        said = [...said, { name: settings.name || 'You', text }].slice(-50);
        transport?.send({ k: 'say', text, name: settings.name || 'A partner' });
        draw();
      } }, box, h('button.primary', { type: 'submit' }, 'Send')),
      h('div.panel', { style: 'margin-top:14px' },
        h('h3', 'Your Pair Card'),
        h('p.muted', { style: 'margin-top:0' }, 'Both of you write this one, and it is shown at the table to everybody. Save it and it will be waiting the next time you play together.'),
        where,
        h('form.grid', { onsubmit: (e: Event) => { e.preventDefault(); void save(); } },
          tipped('Bidding System', sysEl, 'The system the two of you have agreed to play.'),
          tipped('Over Opponents 1NT', vsEl, 'Natural, Cappelletti, DONT, \u2026 ?'),
          tipped('Pair Description', noteEl, 'Carding, notrump range, and anything else the table should know.'),
          h('div.row', h('span.spacer'),
            h('button.primary', { type: 'submit', disabled: !d.canAct }, 'Save Pair Card')))),
      h('div.row', { style: 'margin-top:10px' }, h('span.spacer'), h('button', { onclick: close }, 'Close')));
  }, () => {
    closed = true;
    clearInterval(poll);
    if (sending) clearTimeout(sending);
    transport?.leave();
    transport = null;
  });
}

/* --------------------------------------------------------------- lobby */

/**
 * Is this player in the middle of a tournament? The lobby is put away while
 * they are: a table is no place to be reading the room.
 */
function inLiveTournament(): boolean {
  /*
   * Only a table still being played counts. Waiting for one to start is not
   * being in it, and neither is sitting on a tournament that has finished or
   * been called off — which is what being timed out of a table of robots
   * amounts to, and the lobby is exactly where such a player wants to be.
   */
  const state = node?.state;
  return !!state && !state.finished;
}

let lobbySync: (() => void) | null = null;

/** Messages players leave each other between tournaments. */
function openLobby(): void {
  const d = directory();
  if (!d) return;
  let msgs: ChatMessage[] = [];
  let err: string | null = null;
  let busy = false;
  let loaded = false;
  let closed = false;
  let draw: () => void = () => {};

  const load = async (): Promise<void> => {
    try {
      if (d.canWrite) {
        /* The two pages this all lives on, made once by whoever can. */
        await d.openLobby();
        await d.openPairs().catch(() => { /* the lobby is the one in hand */ });
      }
      msgs = await d.messages();
      err = null;
    } catch (e) { err = (e as Error).message; }
    loaded = true;
    if (!closed) draw();
  };

  dialog('Lobby', (close) => {
    const body = h('div');
    const box = h('textarea.chat-box', { maxLength: CHAT_MAX, rows: 2, placeholder: 'Say something to the room…' }) as HTMLTextAreaElement;

    const act = (fn: () => Promise<unknown>) => async (): Promise<void> => {
      if (busy) return;
      busy = true; err = null; draw();
      try { await fn(); await load(); } catch (e) { err = (e as Error).message; }
      busy = false; draw();
    };

    /* Anybody may take back what they said themselves; a token may take back
       anything. A pinned message is held until it is unpinned. */
    const me = myId();
    const line = (m: ChatMessage): HTMLElement => h(`div.chat-line${m.pinned ? '.pinned' : ''}`,
      h('div', h('b', `[${m.name}]: `), m.text),
      h('div.chat-meta', h('span.muted', ago(m.at)),
        d.canWrite ? [' ', h('button.link', { disabled: busy, onclick: act(() => d.pinMessage(m.id, !m.pinned)) }, m.pinned ? 'Unpin' : 'Pin')] : null,
        !m.pinned && (d.canWrite || (!!me && m.who.toLowerCase() === me))
          ? [' ', h('button.link.danger', { disabled: busy, onclick: act(() => d.removeMessage(m.id)) }, 'Delete')]
          : null));

    draw = (): void => {
      body.replaceChildren(...[
        err ? h('div.error', err) : null,
        !d.canAct ? h('div.note', 'The lobby is not answering just now. Try again in a minute.') : null,
        !loaded ? h('p.muted', 'Reading the lobby…')
          : msgs.length ? h('div.chat', msgs.map(line))
          : h('p.muted', d.canWrite || msgs.length ? 'Nothing has been said yet.'
            : 'The lobby has not been set up yet.'),
      ].filter((x): x is HTMLElement => x !== null));
    };

    draw();
    void load();
    lobbySync = () => { if (!closed) void load(); };

    /* The box has the width to itself, and Send sits with Close: a message
       is a line or two, and it is easier to read them written wide. */
    return h('form', { onsubmit: (e: Event) => {
      e.preventDefault();
      const text = box.value.replace(/\s+/g, ' ').trim();
      if (!text) return;
      askWho(null, () => { box.value = ''; void act(() => (directory() ?? d).say(text))(); }, 'Send');
    } },
      body,
      h('div', { style: 'margin-top:10px' }, box),
      h('div.row', { style: 'margin-top:10px' }, h('span.spacer'),
        h('button', { type: 'button', onclick: close }, 'Close'),
        h('button.primary', { type: 'submit', disabled: !d.canAct }, 'Send')));
  }, () => { closed = true; lobbySync = null; });
}

/** The most tournaments a changed description is sent to: the relay takes so many posts at a time. */
const DESCRIBE_MAX = 10;

/**
 * The tournaments a player has entered each keep what they said about
 * themselves on entering, so a change in Settings is passed on to those still
 * to come, soonest first. It is done quietly: a page that misses it shows the
 * old words, which is not worth stopping anybody for.
 */
async function sendDescription(note: string): Promise<void> {
  const d = directory();
  const me = myId();
  if (!d?.canAct || !me) return;
  const entry = (l: Listing): Registration | undefined => l.registrations?.find((r) => r.login.toLowerCase() === me);
  /* The name, level and system go with the entry itself, so an entry made
     before they were given is made again: it keeps its place and its partner. */
  const stale = (l: Listing): boolean => {
    const r = entry(l);
    return !!r && !l.pinned && !!settings.name.trim() && welcomes(l.meta, settings.skill)
      && (r.name !== settings.name.trim() || (r.skill ?? '') !== settings.skill || (r.systems ?? '') !== settings.systems);
  };
  const mine = (listings ?? [])
    .filter((l) => (l.status === 'upcoming' || l.status === 'starting') && !!entry(l)
      && (stale(l) || (l.partners?.notes[me] ?? '') !== note))
    .sort((a, b) => Date.parse(a.meta.startUtc) - Date.parse(b.meta.startUtc))
    .slice(0, DESCRIBE_MAX);
  for (const l of mine) {
    try {
      if (stale(l)) await d.register(l.number, settings.name, entry(l)?.pairCode ?? '', settings.skill, settings.systems, rememberedPassword(l.number), note);
      if ((l.partners?.notes[me] ?? '') !== note && !(stale(l) && note)) await d.describeSelf(l.number, note);
    } catch (e) {
      console.info(`Bridge Break: the new settings did not reach ${l.meta.name}: ${(e as Error).message}`);
      return;
    }
  }
  if (mine.length) await refresh();
}

/** How a player's Creator Code stands, beside its heading in Settings: looked up as Settings opens, and put right when the answer comes. */
function creatorMark(): HTMLElement | null {
  if (!relayCreates || settings.token || !settings.creatorCode) return null;
  const mark = h('span.creatormark', { role: 'img', 'data-tip-tap': '' });
  const show = (): void => {
    const tip = creatorOk ? 'Approved. You can create tournaments' : 'Awaiting approval. You can\u2019t create tournaments yet';
    mark.textContent = creatorOk ? '\u2705' : '\u2753';
    mark.dataset.tip = tip;
    mark.setAttribute('aria-label', tip);
  };
  show();
  void checkCreator().then(show);
  return mark;
}

function openSettings(creator = false): void {
  dialog('Settings', (close) => {
    const err = h('div');
    const helpPanel = h('div.token-help');
    const toggleHelp = (): void => {
      if (helpPanel.children.length) helpPanel.replaceChildren();
      else helpPanel.replaceChildren(tokenHelpSteps());
    };
    const form = h('form.grid', { onsubmit: async (e: Event) => {
      e.preventDefault();
      /* A code waiting in the box from another device is what Save is for
         then: saving this device's old form over it would leave the phone
         just as it was, which looks like an import that failed. */
      if (importPending && await importPending()) return;
      const f = e.target as HTMLFormElement;
      Object.assign(settings, { sound: (f.elements.namedItem('sound') as HTMLInputElement | null)?.checked !== false,
        name: val(f, 'name'), skill: toSkill(val(f, 'skill')) ?? '',
        /* The description travels as one line of a comment on the tournament
           page, so the lines it was typed on become spaces. */
        voiceAlerts: voiceAlertsOf(val(f, 'voice')),
        partnerNote: val(f, 'note').replace(/\s*\n\s*/g, ' '),
        systems: systemsOf(val(f, 'systems')),
        token: val(f, 'token') });
      const codeBefore = settings.creatorCode;
      /* The owner's own token goes in the same box, on a browser that has none yet. */
      const code = val(f, 'creator').trim();
      if (/^(github_pat_|gh[a-z]_)/.test(code)) settings.token = code;
      else if (!f.elements.namedItem('creator')) { /* not shown: nothing to read */ }
      else if (!code || readCode(code)) settings.creatorCode = readCode(code);
      else { err.replaceChildren(h('div.error', 'A Creator Code is your email address, a slash and six digits: name@example.com/482915')); return; }
      /* A different token deserves a fresh hearing, and so does the same one
         after the player has widened it on GitHub. */
      tokenRefused = false;
      try { localStorage.removeItem(REFUSED_KEY); } catch { /* no storage */ }
      /* The GitHub username comes from the token itself; without one there is none. */
      if (!settings.token) settings.githubLogin = '';
      if (settings.token && settings.repo) {
        try { settings.githubLogin = await new Directory(settings.repo, settings.token).whoAmI(); }
        catch (x) { err.replaceChildren(h('div.error', (x as Error).message)); return; }
      }
      saveSettings(settings);
      setSound(settings.sound);
      const tell = f.elements.namedItem('arrivals') as HTMLInputElement | null;
      if (tell) setNotifying(tell.checked);
      close();
      /* A code that is not approved, new or not: the next thing is to ask for
         it, every time, since whether the email was ever sent is not known.
         Only with its section open, though: somebody who came to change
         something else is not asked about it. */
      const fresh = settings.creatorCode !== codeBefore;
      const atCreator = !!f.querySelector<HTMLDetailsElement>('.director-section')?.open;
      if (relayCreates) void checkCreator().then((yes) => { if (!yes && atCreator && settings.creatorCode && !settings.token) askApproval(fresh); });
      void refresh().then(() => sendDescription(settings.partnerNote));
    } },
      /* Name and level side by side: both are a word long, and the room they
         leave is room for the rest of the form. */
      h('div.two',
        tipped('Your name (shown at the table)',
          h('input', { name: 'name', value: settings.name, required: true, maxLength: 30, autocomplete: 'name' }),
          'What other players see at the table and on the entry list.',
          /* A small phone has no room beside Skill Level for the aside. */
          h('span', 'Your name', h('span.not-phone', ' (shown at the table)'))),
        tipped('Skill Level',
          h('select', { name: 'skill' },
            h('option', { value: '', selected: settings.skill === '' }, 'Prefer not to say'),
            SKILLS.map((x) => h('option', { value: x, selected: settings.skill === x }, x))),
          'How you would describe your own game. Some tournaments are open only to certain levels.')),
      tipped('Bidding System',
        h('select', { name: 'systems' },
          SYSTEM_PREFS.map((x) => h('option', { value: x, selected: settings.systems === x }, x || ' '))),
        'Select the bidding system(s) you prefer.'),
      tipped('Player Description',
        h('textarea', { name: 'note', rows: 4, maxLength: NOTE_MAX, placeholder: 'e.g. Strong 2/1, prefers evenings' }, settings.partnerNote),
        `Visible to other players when they point at or click your name, at the table and on the list of registered players. Up to ${NOTE_MAX} characters.`),
      h('label.check', { title: 'A chime when the table is waiting on you, and the brush of each card as it is played' },
        h('input', { type: 'checkbox', name: 'sound', checked: settings.sound }), ' Play sounds at the table'),
      tipped('Voice Alerts',
        h('select', { name: 'voice' },
          VOICE_ALERTS.map((x) => h('option', { value: x, selected: settings.voiceAlerts === x }, VOICE_WORDS[x]))),
        'Announce robot bid explanations and player alerts. Silent if you do not play sounds at the table.'),
      h('div.row', { style: 'gap:10px; align-items:center' },
        h('button', { type: 'button', onclick: openSentences, title: 'The alert explanations offered as you type' }, 'Alert Sentences\u2026'),
        h('small.muted', 'Offered as you type an alert.')),

      /* Shut to begin with, like the section below it: most people play on
         one machine and never need to think about any of this. */
      deviceSection(),

      /* Shut to begin with: a player who has a token has long since set it
         up, and the section is of no interest to anybody else — unless they
         came here asking how to create a tournament. */
      h('details.director-section', creator ? { open: true } : {},
        h('summary', { 'data-tip': 'Only for players who wish to create tournaments.' }, 'Tournament Creator ', creatorMark()),
        h('div.grid',
          relayCreates && !settings.token
            ? tipped(CODE_LABEL,
              h('input.code-box', { name: 'creator', type: 'text', inputMode: 'email', maxLength: 300, autocomplete: 'email', spellcheck: false, value: shownCode(settings.creatorCode), placeholder: 'name@example.com/482915' }),
              'Lets you create tournaments, once approved. You choose the six digits.')
            : [
          /* The word and its help mark share one line: the label lays out each
             of its children as a row of its own. */
          h('label', h('span', 'Token ',
            h('button.help-icon', { type: 'button', onclick: toggleHelp, title: 'How to get a token' }, '?')),
            h('input.masked', { name: 'token', type: 'text', value: settings.token, autocomplete: 'off', spellcheck: false, placeholder: 'optional' }),
            h('small', settings.token && settings.githubLogin
              ? `Lets you create tournaments. This token belongs to GitHub user @${settings.githubLogin}.`
              : 'Lets you create tournaments.'),
            /* Said here rather than only in the banner: this is the field the
               player has to change, and the fix is on GitHub, not here. */
            ...(settings.token && tokenRefused
              ? [h('small.warn', 'This token cannot post to ', h('b', settings.repo), '. On GitHub, '
                + 'under Developer settings → Personal access tokens, add that repository under '
                + '"Repository access" and give it Issues: Read and write — or clear the field, '
                + 'since reading needs no token.')]
              : [])),
              ],
          relayCreates && isOwner() ? h('div.row', h('button', { type: 'button', onclick: openCreators, title: 'Who may create tournaments. Only you can see this.' }, 'Tournament Creators\u2026')) : null,
          isOwner() && canNotify() ? arrivalBox() : null,
          helpPanel)),

      h('div.dlg-foot', err,
        h('div.row', h('span.spacer'), h('button', { type: 'button', onclick: close }, 'Cancel'), h('button.primary', { type: 'submit' }, 'Save'))));
    return form;
  }, undefined, undefined, 'Save');
}

/** For the owner alone: to be told when somebody comes. The browser is asked for leave as it is ticked, and Save keeps it. */
function arrivalBox(): HTMLElement {
  const box = h('input', { type: 'checkbox', name: 'arrivals', checked: notifying() }) as HTMLInputElement;
  const said = h('small', { role: 'status', hidden: true });
  const blocked = (): void => {
    box.checked = false;
    said.className = 'warn';
    said.textContent = 'This browser is blocking notifications from Bridge Break. Allow them with the button to the left of the site\u2019s address, then try again.';
    said.hidden = false;
  };
  const ask = async (): Promise<boolean> => {
    said.hidden = true;
    if (await mayNotify()) return true;
    blocked();
    return false;
  };
  box.onchange = () => { if (box.checked) void ask(); };
  return h('div', h('div.row',
    h('label.check', { title: 'When you are the only one online and somebody else comes. Only you can see this.' }, box, 'Notify me when somebody comes online'),
    h('button', { type: 'button', onclick: () => void ask().then((ok) => {
      if (!ok) return;
      if (!notifyArrival('This is a test.')) { blocked(); return; }
      said.className = '';
      said.textContent = 'Sent. If nothing appeared, turn on notifications for this browser in Windows Settings, under System, Notifications, and turn off Do Not Disturb.';
      said.hidden = false;
    }) }, 'Test')), said);
}

/**
 * Moving yourself to a second machine.
 *
 * Who you are here is a key the browser invented on first run, kept in that
 * browser on that machine; the name, the level and the system sit beside it.
 * Nothing carries any of it across — a browser's own sync takes bookmarks and
 * passwords but never a site's storage — so the same person at a laptop and
 * at a desktop was two strangers, each unable to withdraw the other's entry
 * or answer the other's invitations.
 *
 * So the player carries it themselves: everything this site has stored, in
 * one line, there to be copied the moment the section is opened.
 */
/** Set while Settings shows a code from another device: applies it, or says why not and answers false. */
let importPending: (() => Promise<boolean>) | null = null;

function deviceSection(): HTMLElement {
  /* Open on arrival, because the person is here to answer one question. */
  const arriving = !!scanned;
  const said = h('small.device-said');
  const square = h('div.qrbox');
  const code = h('textarea.devcode', {
    rows: 4, readOnly: true, spellcheck: false, 'aria-label': 'Your settings, to copy to your other device',
  }) as HTMLTextAreaElement;
  /* The code itself is the fallback, not the first thing to look at: a phone
     reads the square, and a second computer wants the string. */
  const codeBox = h('label.codebox', { hidden: true }, h('span', 'The Code Itself'), code);
  const reveal = h('button', {
    type: 'button',
    title: 'The same settings as the QR code, written out \u2014 for carrying them to another computer, '
      + 'which has no camera to read a QR code with.',
    onclick: () => {
      const shut = codeBox.hidden;
      codeBox.hidden = !shut;
      reveal.replaceChildren(shut ? 'Hide the Code' : 'Show the Code');
      if (shut) { code.focus(); code.select(); }
    },
  }, 'Show the Code') as HTMLButtonElement;
  const paste = h('textarea.devcode', {
    name: 'devcode', rows: 3, spellcheck: false, autocomplete: 'off',
    placeholder: 'Paste the code from your other device',
    'aria-label': 'A settings code from another device',
  }) as HTMLTextAreaElement;

  /* A copy is over before the eye registers it, so the button says so for a
     moment: pressed, then done, then itself again. Without that the only
     evidence of a press is a clipboard nobody can see. */
  const flash = (btn: HTMLButtonElement, label: string, then: string, ms = 1800): void => {
    btn.disabled = true;
    btn.classList.add('done');
    btn.replaceChildren(label);
    setTimeout(() => {
      btn.disabled = false;
      btn.classList.remove('done');
      btn.replaceChildren(then);
    }, ms);
  };

  const copy = h('button', {
    type: 'button',
    title: 'Copy this code, then paste it into Settings on your other device under this same heading. '
      + 'It carries your player key, name, level, bidding system, any tournament passwords and your '
      + 'tournament-creator token, so treat it like a password.',
    onclick: (e: Event) => {
      const btn = e.currentTarget as HTMLButtonElement;
      void (async () => {
        if (!code.value) return;
        markBusy(btn, 'Copying\u2026');
        try {
          await navigator.clipboard.writeText(code.value);
          btn.dataset.busy = '';
          btn.classList.remove('busy');
          flash(btn, '\u2713 Copied', 'Copy');
          said.replaceChildren('Copied. Paste it into Settings on your other device, under this same heading \u2014 '
            + 'or into an email to yourself, to carry it there.');
        } catch {
          btn.dataset.busy = '';
          btn.classList.remove('busy');
          btn.disabled = false;
          btn.replaceChildren('Copy');
          code.focus();
          code.select();
          said.replaceChildren('Your browser would not let the page copy it. It is selected above \u2014 copy it yourself.');
        }
      })();
    },
  }, 'Copy') as HTMLButtonElement;

  /*
   * Emailing it to yourself, the usual way it gets from one machine to the
   * other: copied into a new email, as everywhere on this site. The button
   * is for a device whose email app does open from a page.
   */
  let codeText = '';
  const letter = (text: string): { subject: string; body: string } => ({
    subject: 'Bridge Break settings',
    /* The code first: some mail programs open the window too small for the
       message and will not be resized, so the one part that must not be cut
       off the bottom is at the top. The rest is two short lines. */
    body: [text, '',
      'Bridge Break settings, to copy this player to another device.',
      'At the other device, in Bridge Break, Settings \u2192 "Playing on more than one device" '
        + '\u2192 paste into "Settings from another device".'].join('\n'),
  });
  const SAFE = 'Delete the message once you have used it: it is a password, and mail keeps copies.';
  const mail = h('button', { type: 'button', disabled: true,
    title: `Open a new email in this device's own email app, with the code in it. ${SAFE}`,
    onclick: () => {
      const { subject, body } = letter(codeText);
      openMailProgram('', subject, body);
      said.replaceChildren(`If no email opened, press Copy and paste the code into a new email to yourself. ${SAFE}`);
    },
  }, 'Open Email App') as HTMLButtonElement;

  /* Pressing once says what is in the code and what will go; pressing again
     does it. Replacing who you are on a device is not a thing to do by a
     stray click, and there is nothing to undo it with afterwards. */
  let ready: Record<string, string> | null = null;
  const use = h('button.primary', { type: 'button' }, 'Use these settings here');
  const arm = (): void => {
    ready = null;
    use.replaceChildren('Use these settings here');
    use.classList.remove('danger');
    use.title = 'Replace this device\u2019s settings with the ones in the code, so both devices are the same player '
      + 'with the same name. Takes effect at once, whether or not you press Save.';
  };
  arm();
  paste.addEventListener('input', () => {
    /* The square holds a link with the code at its end, and a scanner app
       copies the whole link: the code is taken out of it. */
    const code = kitFrom(paste.value);
    if (code && code !== paste.value.trim()) paste.value = code;
    if (ready) { arm(); said.replaceChildren(); }
  });
  /* Scanned a moment ago on the other device: show it the way a pasted one
     looks after the first press, so the same second press applies it. */
  if (scanned) {
    paste.value = scanned;
    scanned = null;
    setTimeout(() => use.click(), 0);
  }
  const apply = (items: Record<string, string>): void => {
    for (const [k, v] of Object.entries(items)) {
      try { localStorage.setItem(k, v); } catch { /* storage full or blocked */ }
    }
    /* Everything downstream of the settings is already drawn, so the page
       starts again rather than being patched piece by piece. */
    location.reload();
  };
  importPending = async () => {
    if (!paste.isConnected || !paste.value.trim()) return false;
    if (ready) { apply(ready); return true; }
    try { apply(await unpack(kitFrom(paste.value) ?? paste.value)); return true; } catch (e) {
      said.replaceChildren(h('span.error-text', (e as Error).message));
      paste.scrollIntoView({ block: 'center' });
      return true;
    }
  };
  use.addEventListener('click', () => {
    if (ready) { apply(ready); return; }
    void (async () => {
      try {
        const items = await unpack(kitFrom(paste.value) ?? paste.value);
        const what = describe(items);
        ready = items;
        use.replaceChildren('Replace My Settings');
        use.classList.add('danger');
        use.title = 'Press again to replace this device\u2019s settings. There is no undo.';
        said.replaceChildren(h('span.warn-text', 'This will replace everything on this device. '),
          `The code holds ${what.name ? `the settings of ${what.name}` : 'a player with no name set'}`
          + `${what.hasToken ? ', a tournament-creator token' : ''}`
          + `${what.passwords ? `, and ${what.passwords} remembered tournament password${what.passwords > 1 ? 's' : ''}` : ''}`
          + '. Press Replace My Settings to go ahead.');
        /* Arriving from the QR code's link, or straight after a scan, this is
           far below the fold on a phone, under the phone's own QR code: brought
           into view, or the import looks as if nothing happened. */
        use.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch (e) {
        said.replaceChildren(h('span.error-text', (e as Error).message));
      }
    })();
  });

  /* Ready before it is asked for: there is nothing to decide, and a code
     nobody has pressed a button for is one less thing in the way. */
  void (async () => {
    try {
      const text = await pack(collect(localStorage, true));
      code.value = text;
      /* Tall enough for the whole of it, so what you are copying is in view. */
      code.rows = Math.min(12, Math.max(3, Math.ceil(text.length / 46)));
      codeText = text;
      mail.disabled = false;
      /* A link, not a blob: a camera turns a URL into something to tap, and
         a phone that taps it lands here with the settings in hand. The
         fragment is never sent to any server, so the key goes no further
         than the two devices looking at it. */
      const svg = qrSvg(`${location.origin}${location.pathname}#kit=${text}`,
        { size: 268, title: 'Your Bridge Break settings, as a code to scan' });
      if (svg) square.replaceChildren(svg);
      else square.replaceChildren(h('small.muted', 'These settings are too long to put in a QR code \u2014 use the code below.'));
    } catch (e) {
      code.value = '';
      said.replaceChildren(h('span.error-text', (e as Error).message));
    }
  })();

  return h('details.device-section', { open: arriving },
    h('summary', { title: 'Only needed if you play on more than one device \u2014 a laptop and a desktop, say. '
      + 'Bridge Break knows you by a key kept in this browser alone, and no browser sync copies it across.' },
      'Playing on more than one device'),
    h('div.grid',
      h('p.muted.device-why', 'Bridge Break identifies you by a key stored in this browser. On another device you '
        + 'are a different player even if the name is the same. Copy the string below to the other device, and both '
        + 'devices would see you as the same player. You can play on only one of them at a time, and switch during play.'),
      h('div.qrrow', square,
        h('div.qrwords',
          h('p', h('b', 'To copy these settings to a phone or tablet:'), ' keep this window open. On the phone, open '
            + 'bridgebreak.org, go to Settings \u2192 Playing on more than one device, press Scan QR Code, point the '
            + 'camera at this QR code, and press Replace My Settings.'),
          h('small.muted', 'The phone\u2019s own camera app can read it too, but it may open the link in a different '
            + 'browser from the one you play in, and the settings then go to that browser instead.'),
          h('small.muted', h('span.warn-text', 'Treat it like a password. '),
            'The QR code and the text code both carry your player key, your settings, any tournament passwords you '
            + 'have been given and your tournament-creator token if you have one.'))),
      h('div.row', copy, reveal),
      h('p.muted', { style: 'margin:0' }, 'To email it to yourself, press Copy and paste it into a new email.'),
      h('div.row.mailwith', h('span.muted', 'If this device has an email app:'), mail),
      codeBox,
      h('h3.device-in', 'Copy settings from another device to this one'),
      h('label', h('span', 'Paste the code, or scan the QR code shown in Settings on the other device'), paste,
        h('small', 'Everything on this device is replaced by what the code holds, and the page starts again.')),
      h('div.row', use, canScan() ? h('button', {
        type: 'button',
        title: 'Point this device\u2019s camera at the QR code in Settings on your other device.',
        onclick: () => scanKit((code) => {
          paste.value = code;
          arm();
          /* Read and shown, as a pasted one is after the first press: the
             second press is still the one that replaces anything. */
          use.click();
        }),
      }, 'Scan QR Code') : null),
      said));
}

/**
 * The alert sentences, one a line, to add to, change or strike out — kept in
 * this browser. The same list the Alert box offers from as you type.
 */
function openSentences(): void {
  const list = alertSentences();
  const box = h('textarea.sentences', {
    rows: 14, spellcheck: false, 'aria-label': 'Alert sentences, one a line',
  }, list.texts().join('\n')) as HTMLTextAreaElement;
  const count = h('small.muted');
  const recount = (): void => {
    const n = box.value.split('\n').filter((l) => l.trim()).length;
    count.textContent = `${n} sentence${n === 1 ? '' : 's'}`;
  };
  box.oninput = recount;
  recount();
  dialog('Alert Sentences', (close) => h('div.grid.sentences-editor',
    h('p.muted', { style: 'margin:0' },
      'One sentence a line. As you type in the Alert box, those containing what you have typed are offered: ',
      'use the arrow keys and Tab, or tap one. Alerts you send are added here by themselves.'),
    box,
    h('div.row', { style: 'gap:8px; align-items:center' },
      count,
      h('span.spacer'),
      h('button', { type: 'button', title: 'Put back the starter list, losing your own sentences',
        onclick: () => dialog('Restore Defaults?', (done) => h('div',
          h('p', 'Replace your sentences with the starter list? Sentences you have added will be lost.'),
          h('div.row', h('span.spacer'),
            h('button', { type: 'button', onclick: done }, 'Cancel'),
            h('button.danger.solid', { type: 'button', onclick: () => {
              list.resetToDefaults();
              box.value = list.texts().join('\n');
              recount();
              done();
            } }, 'Restore Defaults')))) }, 'Restore Defaults'),
      h('button', { type: 'button', onclick: close }, 'Cancel'),
      h('button.primary', { type: 'button', onclick: () => { list.replaceAll(box.value.split('\n')); close(); } }, 'Save'))));
  box.focus();
}

/** Where a mail window goes: in the middle, and never taller or wider than the screen it opens on. */
function mailFrame(): string {
  const w = Math.max(360, Math.min(760, screen.availWidth - 40));
  const ht = Math.max(400, Math.min(680, screen.availHeight - 80));
  const left = Math.round(((screen as Screen & { availLeft?: number }).availLeft ?? 0) + (screen.availWidth - w) / 2);
  const top = Math.round(((screen as Screen & { availTop?: number }).availTop ?? 0) + (screen.availHeight - ht) / 2);
  return `popup,width=${w},height=${ht},left=${left},top=${top}`;
}

/**
 * A new email in whatever this device sends mail with. Where that is a
 * website, Chrome opens it in the window given here; where it is a program,
 * the window stays empty and is closed again. A phone hands it to its mail
 * app and stays on the page. False where the browser would not open one.
 */
function openMailProgram(to: string, subject: string, body: string): boolean {
  const url = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (onMobile()) { window.location.href = url; return true; }
  const win = window.open(url, 'bridgebreak-mail', mailFrame());
  if (!win) return false;
  setTimeout(() => { try { if (win.location.href === 'about:blank') win.close(); } catch { /* a mail page is in it */ } }, 6000);
  return true;
}

/** What a would-be creator sends, with the code on a line of its own, ready for the owner to copy. */
const requestLetter = (code: string): [to: string, subject: string, body: string] => [MAIL, 'Bridge Break: please approve my Creator Code',
  `Hello Ido,\n\nPlease approve my Creator Code, so that I can create tournaments on Bridge Break:\n\n${shownCode(code)}\n\n`
  + `${settings.name.trim() ? `My name: ${settings.name.trim()}\n` : ''}`];

/**
 * An email for somebody to send, laid out to be copied into whatever they
 * send mail with. Nothing opens by itself: a browser with no mail program,
 * or signed out of its webmail, opens an advertisement instead of an email.
 * A button for those whose mail program does work comes last.
 */
function mailToCopy(to: string, subject: string, body: string): HTMLElement {
  const part = (label: string, text: string): HTMLElement => {
    const shown = h('div.mailtext', text);
    const copy = h('button', { type: 'button', 'aria-label': `Copy: ${label}`, onclick: () => void (async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.replaceChildren('\u2713 Copied');
      } catch { // not allowed to: leave it selected, for them to copy
        getSelection()?.selectAllChildren(shown);
        copy.replaceChildren('Selected');
      }
      setTimeout(() => copy.replaceChildren('Copy'), 1800);
    })() }, 'Copy');
    return h('div.mailpart', h('div.muted', label), copy, shown);
  };
  return h('div.mailcopy', part('To', to), part('Subject', subject), part('Message', body.trim()),
    h('div.row.mailwith', h('span.muted', 'If this device has an email app:'),
      h('button', { type: 'button', onclick: () => void openMailProgram(to, subject, body) }, 'Open Email App')));
}

/** A Creator Code as people see and type it: "ann@example.com/482915". The relay keeps it with two bars. */
const shownCode = (code: string): string => code.replace('||', '/');

/**
 * A Creator Code as the relay keeps it, or '' where it is not one: an email
 * address and six digits. Between them a slash, or a space or bars.
 */
function readCode(x: string): string {
  const m = /^([^\s@<>"',;:|]+@[^\s@<>"',;:|]+\.[A-Za-z0-9-]{2,})[\s|,;:/]+(\d{6})$/.exec(x.trim());
  return m && m[1]!.length <= 120 ? `${m[1]!.toLowerCase()}||${m[2]}` : '';
}

/**
 * Asking for a Creator Code. The code is the player's own email address and
 * six digits they choose, once the owner of the site has put it on the list,
 * so there is nothing to send back: it is kept here, and the button starts
 * working by itself.
 */
function askForCode(): void {
  dialog('Create Tournament', (close) => {
    const said = h('div', { 'aria-live': 'polite' });
    const box = h('input.code-box', { name: 'code', type: 'text', inputMode: 'email', required: true, maxLength: 140, autocomplete: 'off', spellcheck: false, placeholder: 'name@example.com/482915' }) as HTMLInputElement;
    return h('form.grid', { onsubmit: async (e: Event) => {
      e.preventDefault();
      const code = readCode(box.value);
      if (!code) { said.replaceChildren(h('div.error', 'Enter your email address, a slash and six digits, like name@example.com/482915')); return; }
      settings.creatorCode = code;
      saveSettings(settings);
      said.replaceChildren(h('p.muted', { style: 'margin:0' }, 'Checking\u2026'));
      const yes = await checkCreator();
      close();
      if (yes) openCreate(); else askApproval(true);
    } },
      h('p', { style: 'margin:0' }, 'To create tournaments you need a Creator Code approved by Ido, who runs this site. Choose any six digits you like.'),
      field(CODE_LABEL, box),
      said,
      h('div.row', h('span.spacer'), h('button.primary', { type: 'submit' }, 'Continue')));
  });
}

/** The code is given and not approved: the email that asks for it, to copy and send, and what happens then. */
function askApproval(first = false): void {
  const code = settings.creatorCode;
  dialog(!relayUp ? 'Create Tournament' : first ? 'Ask for Approval' : 'Awaiting Approval', () => (relayUp
    ? h('div',
      h('p', { style: 'margin-top:0' }, first ? 'One step left: send this email to Ido, who approves Creator Codes. Copy each part into a new email.'
        : ['Your Creator Code ', h('b', shownCode(code)), ' is awaiting approval by Ido. If you have not sent him this email yet, copy each part into a new email.']),
      mailToCopy(...requestLetter(code)),
      h('p.muted', { style: 'margin-bottom:0' }, 'Once it is approved, a \u2705 appears beside Tournament Creator in Settings, and you can create tournaments. If the code is mistyped, correct it in Settings, under Tournament Creator.'))
    : h('div.error', 'The list of creators cannot be reached just now. Try again in a minute.')));
}

/** New Tournament, for somebody without a token: straight to the form, to asking for approval, or to giving a code. */
async function createWithCode(): Promise<void> {
  if (!settings.creatorCode) askForCode();
  else if (await checkCreator()) openCreate();
  else askApproval();
}

/** The people who may create tournaments, for the owner of the site to add to and take from. */
function openCreators(): void {
  dialog('Tournament Creators', (close) => {
    const said = h('div', { 'aria-live': 'polite' });
    const list = h('div.creators', h('p.muted', 'Reading the list\u2026'));
    let busy = false;
    const show = (codes: readonly string[]): void => list.replaceChildren(codes.length === 0
      ? h('p.muted', 'Nobody yet.')
      : h('table.list', h('tbody', codes.map((code) => ((email) => h('tr', h('td', shownCode(code)),
        h('td.num', h('button.link.danger', { type: 'button', 'aria-label': `Remove ${email}`, onclick: () => {
          if (confirm(`Remove ${email}? They can no longer create tournaments. Those they have already created stay.`)) void run('remove', code);
        } }, 'Remove'))))(code.split('||')[0] ?? '')))));
    const run = async (op: 'list' | 'add' | 'remove', code = ''): Promise<void> => {
      const d = directory();
      if (busy || !d) return;
      busy = true;
      try {
        show(await d.creators(op, code));
        const email = code.split('||')[0] ?? '';
        const letter = `Hello,\n\nYou can now create tournaments on Bridge Break. Your Creator Code is:\n\n${shownCode(code)}\n\nTo start, open https://www.bridgebreak.org and press New Tournament. If you are asked for your Creator Code, paste it in and press Continue.\n\nPlease keep the code to yourself.\n\nIdo\n`;
        said.replaceChildren(op === 'add' ? h('div.note', `${email} can now create tournaments. Tell them by email. Copy each part into a new email:`,
          mailToCopy(email, 'Bridge Break: you can now create tournaments', letter)) : '');
        if (op === 'add') box.value = '';
      } catch (x) {
        said.replaceChildren(h('div.error', (x as Error).message));
        if (op === 'list') list.replaceChildren();
      } finally { busy = false; }
    };
    const box = h('input.code-box', { name: 'code', type: 'text', required: true, maxLength: 140, autocomplete: 'off', spellcheck: false, placeholder: 'name@example.com/482915', 'aria-label': 'Creator Code to add' }) as HTMLInputElement;
    void run('list');
    return h('div',
      h('p.muted', { style: 'margin-top:0' }, 'These people can create tournaments, and delete the ones they created. Only you can see this list.'),
      h('div.muted', { style: 'margin-bottom:4px' }, CODE_LABEL),
      h('form.row.addcreator', { onsubmit: (e: Event) => {
        e.preventDefault();
        const code = readCode(box.value);
        if (code) void run('add', code); else said.replaceChildren(h('div.error', 'Enter the email address, a slash and the six digits: name@example.com/482915'));
      } }, box, h('button.primary', { type: 'submit' }, 'Add')),
      said, list,
      h('div.row', { style: 'margin-top:12px' }, h('span.spacer'), h('button', { type: 'button', onclick: close }, 'Close')));
  });
}

/** What goes in the box, in its label: an example inside the box is gone as soon as somebody types. */
const CODE_LABEL = 'Creator Code: your email, a slash (/) and 6 digits, like name@example.com/482915';

/** For someone who cannot create a tournament yet: what to do about it, and a way straight there. */
function howToCreate(): void {
  if (relayCreates && !settings.token) { void createWithCode(); return; }
  const refused = !!directory() && tokenRefused;
  dialog('Create Tournament', (close) => h('div',
    refused
      ? h('p', 'Your token cannot post to this tournament list. Settings \u2192 Tournament Creator shows what to change on GitHub.')
      : [h('p', 'Anyone can create tournaments here. It takes a free GitHub account and a token that lets this site post tournaments for you:'),
        h('ol',
          h('li', 'Open Settings, at its Tournament Creator section.'),
          h('li', 'Follow its steps to create the token on GitHub, then paste it in.'),
          h('li', 'Come back to Create Tournament in this menu.'))],
    h('div.row', h('span.spacer'),
      h('button', { onclick: close }, 'Close'),
      h('button.primary', { onclick: () => { close(); openSettings(true); } }, 'Open Settings'))));
}

const CREATOR_NOTE = 'To create tournaments you need a Creator Code. Press to ask for one.';

const DIRECTOR_NOTE = 'To create tournaments, expand the Tournament Creator section in Settings '
  + 'and follow the instructions to generate a token.';

/* A token is set, but not one this list will take. Nothing to generate here:
   the repository has to be added to the token, on GitHub. */
const REFUSED_NOTE = 'Your token cannot post to this tournament list. Open Settings → '
  + 'Tournament Creator to see what to change on GitHub.';

/**
 * The form that makes a tournament, empty or filled in from one that exists.
 *
 * A clone is the same form with this tournament's answers in it, moved to
 * tomorrow at the same hour: the director reads it over, changes what they
 * want and makes it. Its password comes too, unless they say otherwise: the
 * signature of it on the page is good for the new one as it stands, though
 * nobody can read the password back from it.
 */
/**
 * The form for a new tournament, empty or filled in from another. With
 * `replace`, the one it was filled in from is to give way to it: the form
 * starts from that one's own times — every hour and day of it still to come —
 * and once the new one is made, the old one is deleted with all of them.
 * That is how a tournament is changed: nothing is deleted unless the new one
 * was made.
 */
const hourValue = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

/** How the form says a tournament is to repeat. */
function ruleOf(f: HTMLFormElement): Repeat {
  const kind = val(f, 'repeat');
  if (!kind) return {};
  if (kind === 'weekly') return { repeat: 'weekly' };
  const days = WEEKDAYS.map((x) => x.day).filter((x) => (f.elements.namedItem(`day-${x}`) as HTMLInputElement).checked);
  if (days.length === 0) throw new Error('Tick at least one day for it to repeat on.');
  if (kind === 'daily') return readRepeat({ repeat: 'daily', days });
  if (!isOwner()) throw new Error('Only the owner of this site can repeat a tournament within the day.');
  return readRepeat({ repeat: 'minutes', every: Number(kind), days, from: val(f, 'from'), to: val(f, 'to') });
}

/**
 * Show what the chosen repeat needs, and keep the start time one it allows.
 * The form opens on tomorrow evening, which is no use to one meant to be always
 * about to start: choosing such a repeat puts it at the coming time — quarter
 * past or to for every half hour, so that it falls between those on the hour.
 * Any of it can still be changed.
 */
function repeatChanged(f: HTMLFormElement, chosen = false, moved = false): void {
  const kind = val(f, 'repeat');
  const minutes = !!kind && kind !== 'daily' && kind !== 'weekly';
  (f.querySelector('.repeat-hours') as HTMLElement).hidden = !minutes;
  (f.querySelector('.repeat-days') as HTMLElement).hidden = !minutes && kind !== 'daily';
  (f.elements.namedItem('to') as HTMLSelectElement).disabled = !(f.elements.namedItem('from') as HTMLSelectElement).value;
  let rule: Repeat;
  try { rule = ruleOf(f); } catch { return; }
  const start = f.elements.namedItem('start') as HTMLInputElement;
  /* Worked out afresh from what the director typed, or the form opened on, so
     that unticking the days one by one does not push it on and on. */
  const own = start.dataset.own ?? start.defaultValue;
  if (minutes) {
    if (!chosen && !moved && start.dataset.own && allowed(rule, own)) { start.value = own; return; }
    const past = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    /* Every few hours counts from the first start of the day. */
    const minute = (rule.every ?? 30) > 60 ? past(rule.from ?? '00:00')
      : chosen || !start.value ? (rule.every === 60 ? 0 : 15) : past(start.value.slice(11));
    start.value = firstStart(rule, val(f, 'tz'), Date.now(), minute);
    delete start.dataset.own;
  } else start.value = kind === 'daily' && own ? onAllowedDay(rule, own) : own;
}

function openCreate(from?: Listing, replace = false): void {
  const d = directory();
  if (!d || !canCreate(d)) return;
  if (!settings.name.trim()) { askWho(null, () => openCreate(from, replace)); return; }
  const m = from?.meta;
  const old = replace && from ? from : null;
  const these = old ? d.upcomingOf(old) : [];
  dialog(old ? 'Clone and Replace Tournament' : m ? 'Clone Tournament' : 'New Tournament', (close) => {
    const err = h('div');
    const changed = (e: Event): void => repeatChanged((e.currentTarget as HTMLInputElement).form!);
    /* How the one it is made from repeats, as far as whoever is asking may repeat one. */
    const was: Repeat = m?.repeat === 'minutes' && !isOwner() ? {} : m ?? {};
    /* Somebody else's password would be one this director could not give out. */
    const keeps = !!m?.lock && (canDelete(from!) || !!rememberedPassword(from!.number));
    const tz = m?.timeZone ?? localTimeZone();
    const soon = new Date(Date.now() + 24 * 3600 * 1000);
    const pad = (n: number): string => String(n).padStart(2, '0');
    /* Tomorrow where the tournament is held, not where the director happens
       to be: a club night at seven is at seven in the club's own zone. */
    const tomorrow = m
      ? new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(soon)
      : `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}`;
    const defaultStart = was.repeat === 'minutes' ? firstStart(was, tz, Date.now(), Number(m!.start.slice(11, 13)) * 60 + Number(m!.start.slice(14, 16))) : old ? (these[0]?.meta.start ?? old.meta.start).slice(0, 16) : m
      ? `${tomorrow}T${(m.start.split('T')[1] ?? '19:30').slice(0, 5)}`
      : `${tomorrow}T19:30`;
    const form = h('form.grid', { onsubmit: async (e: Event) => {
      e.preventDefault();
      const f = e.target as HTMLFormElement;
      let release = (): void => {};
      try {
        const rule = ruleOf(f);
        const start = val(f, 'start');
        if (!allowed(rule, start)) {
          throw new Error(rule.repeat === 'minutes' ? 'The start time is outside the hours or days you chose for it to repeat.' : 'The start time is not on one of the days you chose.');
        }
        /* The director is whoever is making it. The field asked for a name
           the app already has, and nothing else about a tournament depends on
           it: it is a line on the page saying who to ask. */
        const director = settings.name.trim();
        if (!director) throw new Error('Put your name in Settings first — it goes on the tournament as the director.');
        const common = {
          name: val(f, 'name'), director, timeZone: val(f, 'tz'),
          levels: SKILLS.filter((x) => (f.elements.namedItem(`lvl-${x}`) as HTMLInputElement | null)?.checked),
          capacity: Number(val(f, 'capacity')),
          boardsPerRound: Number(val(f, 'boards')), rounds: Number(val(f, 'rounds')),
          idleTimeoutSec: Number(val(f, 'idle')),
          scoring: val(f, 'type') === 'imps' ? 'imps' as const : 'matchpoints' as const,
          ...(val(f, 'robots') === '2/1' ? { robots: '2/1' as const } : {}),
          ...rule,
          /* Shared by every time of it, to delete as one. */
          batch: randomSeed(),
        };
        /* Everything is checked before the old one is touched. */
        let meta = makeMeta({ ...common, start });
        /* A password is kept nowhere: what goes on the page is the verifier
           the relay makes of it, which is no use to anybody reading it. */
        const password = val(f, 'password').trim();
        if (password) {
          const lock = await d.lockFor(password);
          meta.lock = lock;
        } else if (keeps && (f.elements.namedItem('samepw') as HTMLInputElement).checked) meta.lock = m!.lock!;
        close();
        /* Held only while the old one is deleted. */
        if (old) release = holdPage();
        /* The old one goes first, with every time of it still to come: nobody
           can register for it while the new one is being made. Should the
           making fail, the director creates what they want by hand. */
        let oldGone = '';
        if (old) {
          try {
            notice = `Deleting the old tournament\u2026 ${KEEP_OPEN}`;
            render();
            const r = await d.deleteAll(old, (step, n) => {
              notice = `Replacing the old tournament. ${deleteText(step, n)} ${these.length > 1 ? KEEP_OPEN : ''}`;
              render();
            });
            const n = r.deleted + r.closed;
            oldGone = ` The old one was deleted${n > 1 ? ` (all ${n} of its times)` : ''}.`;
          } catch (x) {
            /* Somebody has entered its next time: that one is played, and the
               new one takes over after it. Not for a set of many times, where
               there is no one time to follow. */
            if (x instanceof EntrantsError && old.meta.repeat && these.length === 1) {
              try {
                /* Read afresh: it may have moved on since the page was drawn. */
                const last = Date.parse((await d.get(old.number)).meta.startUtc);
                await d.stopRepeating(old);
                if (rule.repeat && Date.parse(meta.startUtc) <= last) meta = { ...meta, ...nextTime(meta, last) };
                oldGone = ' The old one is still played by those who registered for it, and then stops.';
              } catch (y) { notice = null; release(); fail(y); return; }
            } else {
            notice = null;
            errorMsg = x instanceof EntrantsError
              ? 'The old tournament could not be deleted: somebody has registered for it. Nothing was changed, and the new one was not created.'
              : `The old tournament could not be deleted: ${(x as Error).message} The new one was not created.`;
            release();
            await refresh();
            render();
            return;
            }
          }
        }
        let number = 0;
        try {
          notice = 'Creating the tournament\u2026';
          render();
          number = await d.create(meta);
          /* The director does not have to type their own password back. */
          const known = password || (meta.lock ? rememberedPassword(from!.number) : '');
          if (known) rememberPassword(known, number);
          openTournament(number);
        } catch (x) {
          /* The dialog has gone, so this has to be said on the page itself. */
          notice = null;
          errorMsg = `The tournament was not created: ${(x as Error).message}${old ? `${oldGone} Create the new one by hand.` : ''}`;
          render();
          release();
          return;
        }
        /* Only say it is done once it is on the list, so that going back to
           the list shows it there. */
        await refresh(number);
        const done = `Tournament created.${oldGone}`;
        notice = listings?.some((x) => x.number === number) ? done : `${done} It may take a moment to appear on the list.`;
        render();
        release();
      } catch (x) { release(); err.replaceChildren(h('div.error', (x as Error).message)); render(); }
    } },
      field('Tournament Name', h('input', { name: 'name', required: true, maxLength: MAX_NAME, value: m?.name ?? '' })),
      h('div.two',
        tipped('Type', h('select', { name: 'type' },
          h('option', { value: 'matchpoints', selected: m?.scoring !== 'imps' }, 'Matchpoints'),
          h('option', { value: 'imps', selected: m?.scoring === 'imps' }, 'IMP Pairs')),
          'Matchpoints: beat as many other tables as you can on each board. IMP Pairs: the size of the difference counts, as in a team match, but you play as a pair.'),
        tipped('Inactivity Limit (Seconds)',
          h('input', { name: 'idle', type: 'number', min: MIN_IDLE_SEC, max: MAX_IDLE_SEC, step: 5, value: m ? idleSecOf(m) : NEW_IDLE_SEC, required: true }),
          'How long a player may keep the table waiting before a robot takes their seat.')),
      field('Open to', h('div.levels', SKILLS.map((x) => h('label.check',
        h('input', { type: 'checkbox', name: `lvl-${x}`, checked: m ? m.levels.includes(x) : true }), x)))),
      h('div.two',
        field('Start Time', h('input', { name: 'start', type: 'datetime-local', required: true, value: defaultStart, defaultValue: defaultStart,
          oninput: (e: Event) => { const x = e.currentTarget as HTMLInputElement; x.dataset.own = x.value; } })),
        field('Time Zone', h('select', { name: 'tz', onchange: (e: Event) => repeatChanged((e.currentTarget as HTMLSelectElement).form!, false, true) }, allTimeZones().map((z) => h('option', { selected: z === tz }, z))))),
      h('div.two',
        field('Capacity (Max Players)', h('input', { name: 'capacity', type: 'number', min: 8, max: 200, step: 4, value: m?.capacity ?? 16, required: true })),
        h('div.two',
          field('Rounds', h('input', { name: 'rounds', type: 'number', min: 1, max: 20, value: m?.rounds ?? 4, required: true })),
          field('Boards / Round', h('input', { name: 'boards', type: 'number', min: 1, max: 8, value: m?.boardsPerRound ?? 2, required: true })))),
      tipped('Robots Bid',
        h('select', { name: 'robots' },
          h('option', { value: 'sayc', selected: m?.robots !== '2/1' }, 'SAYC (Standard American)'),
          h('option', { value: '2/1', selected: m?.robots === '2/1' }, '2/1 (Two-over-One game forcing)')),
        'The system robots use when they fill a seat. They explain every bid they make.'),
      keeps ? h('label.check', h('input', { type: 'checkbox', name: 'samepw', checked: true, onchange: (e: Event) => {
        const x = e.currentTarget as HTMLInputElement, box = x.form!.elements.namedItem('password') as HTMLInputElement;
        box.closest('label')!.hidden = x.checked;
        if (x.checked) box.value = ''; else box.focus();
      } }), 'Same password as before') : null,
      hiddenIf(keeps, tipped('Password (Optional)',
        h('input', { name: 'password', type: 'text', autocomplete: 'off', maxLength: 128,
          placeholder: 'Leave empty for a tournament anybody may enter' }),
        'Set one and only the players you give it to can register \u2014 for a club night or a class.')),
      tipped('Repeat', h('select', { name: 'repeat', onchange: (e: Event) => repeatChanged((e.currentTarget as HTMLSelectElement).form!, true) },
        h('option', { value: '' }, 'Does not repeat'),
        isOwner() ? EVERY.filter((x) => x <= 60 || relayHours || was.every === x).map((x) => h('option', { value: String(x), selected: was.repeat === 'minutes' && was.every === x }, x < 60 ? `Every ${x} minutes` : x === 60 ? 'Every hour' : `Every ${x / 60} hours`)) : null,
        h('option', { value: 'daily', selected: was.repeat === 'daily' }, 'Every day'),
        h('option', { value: 'weekly', selected: was.repeat === 'weekly' }, 'Every week, on the same day')),
        'Only the next one is on the list at any time: as each one starts, the one after it appears.'
          + (isOwner() ? ' Only you, as the owner of this site, can repeat one within the day.' : '')),
      h('div.two.repeat-hours', { hidden: was.repeat !== 'minutes' },
        field('First Start of the Day', h('select', { name: 'from', onchange: changed }, h('option', { value: '' }, 'All day'),
          HOURS.map((x) => h('option', { value: hourValue(x.hour), selected: was.from === hourValue(x.hour) }, x.name)))),
        field('Last Start', h('select', { name: 'to', onchange: changed, disabled: !was.from },
          HOURS.map((x) => h('option', { value: hourValue(x.hour), selected: (was.to ?? '23:00') === hourValue(x.hour) }, x.name))))),
      h('div.repeat-days', { hidden: was.repeat !== 'minutes' && was.repeat !== 'daily' },
        field('On These Days', h('div.levels', WEEKDAYS.map((x) => h('label.check',
          h('input', { type: 'checkbox', name: `day-${x.day}`, checked: !was.days || was.days.includes(x.day), onchange: changed }), x.name))))),
      h('div.dlg-foot', err,
        h('div.row', h('span.spacer'), h('button', { type: 'button', onclick: close }, 'Cancel'),
          h('button.primary', { type: 'submit' }, old ? 'Create and Delete the Old One' : 'Create Tournament'))));
    return form;
  });
}

function joinByCode(): void {
  dialog('Private Room', (close) => h('form.grid', { onsubmit: (e: Event) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const code = val(f, 'code').toLowerCase().replace(/[^a-z0-9-]/g, '-');
    settings.name = val(f, 'name'); saveSettings(settings);
    close();
    enterRoom({ id: `private:${code}`, name: `Private room “${code}”`, boardsPerRound: Number(val(f, 'boards')) || 2, rounds: Number(val(f, 'rounds')) || undefined, listing: null, demo: false });
  } },
    h('p.muted', { style: 'margin:0' }, 'Everyone who enters the same code lands in the same room — nothing to sign up for. Good for a quick game or a test.'),
    field('Your Name', h('input', { name: 'name', required: true, value: settings.name, maxLength: 30 })),
    field('Room Code', h('input', { name: 'code', required: true, minLength: 3, maxLength: 30, placeholder: 'e.g. tuesday-club' })),
    h('div.two',
      field('Rounds', h('input', { name: 'rounds', type: 'number', min: 1, max: 20, value: 2 })),
      field('Boards / Round', h('input', { name: 'boards', type: 'number', min: 1, max: 8, value: 2 }))),
    h('div.row', h('span.spacer'), h('button', { type: 'button', onclick: close }, 'Cancel'), h('button.primary', { type: 'submit' }, 'Join'))));
}

/* ------------------------------------------------------------------ room */

/**
 * A tournament whose field has been settled is played a table at a time: the
 * session joins only the room of the table this player is sitting at, and
 * moves itself on between rounds. Everything else — private rooms, the demo,
 * and a tournament whose director has not called the start yet — keeps to a
 * single room, which is all a handful of players needs.
 */
let session: TournamentSession | null = null;
/** Tables of robots this browser is running for the field; see `unmannedTables`. */
const spares: TournamentSession[] = [];
/** Set while a tournament is under way: puts this browser forward to run them. */
let openSpares: (() => void) | null = null;
let awaitingStart = false;
let startPoll: (() => void) | null = null;

function stopStartPoll(): void {
  if (startPoll) { startPoll(); startPoll = null; }
  for (const off of settledLooks) off();
  settledLooks = [];
}

function leaveRoom(ending = false): void {
  if (room?.listing) leftAt.set(room.listing.number, Date.now());
  /* Ending it: tell the directory, and keep nothing that could resume it. */
  if (ending && room?.listing) {
    const number = room.listing.number;
    void sayAbandoned(number);
    keptDrop(logKey(room.id));
    forgetSessions();
    notice = 'You were the last player, so that tournament has ended.';
  }
  openSpares = null; mindTable = null;
  stopRoundWatch();
  closeSpares();
  /* Leaving is standing down: a robot has the seat from this moment, and the
     table does not wait to see whether they come back. The session goes first,
     having the other tables to tell. */
  session?.close(true);
  node?.close(true);
  stopStartPoll();
  /*
   * Kept unless the tournament is over. Leaving is a player stepping away for
   * a few minutes, and in a tournament whose only human is that player, this
   * browser holds the only copy of what has been played: throwing it away put
   * them back at board one of round one when they came back.
   */
  /* Kept unless the tournament is over, so that a player who steps away from
     a table others are still playing comes back to where they left off. */
  const over = ending || !!(node?.state?.finished || node?.state?.aborted);
  if (over) {
    if (room) keptDrop(logKey(room.id));
    forgetSessions();
  } else memoryKeys.clear();
  node = null; session = null; awaitingStart = false; room = null; published = false; watchTable = 0;
  forgetReveals();
  render();
  /* A newer build that turned up while this player was at a table waited for this. */
  reloadIfIdle();
}

function closeSpares(): void {
  for (const s of spares.splice(0)) s.close();
  for (const s of minded.values()) s.close();
  minded.clear();
}

/** Tables their own players have all left, which this browser has offered to run. */
const minded = new Map<number, TournamentSession>();
let mindTable: ((table: number) => TournamentSession) | null = null;
function mindTables(also: readonly number[] = []): void {
  if (!session || !mindTable || seatedMe?.aside) return;
  const state = session.node?.state;
  if (!state || state.finished) return;
  for (const t of new Set([...session.deserted(), ...also])) {
    if (!minded.has(t)) minded.set(t, mindTable(t));
  }
  /* Somebody has come back to it, and their browser has it in hand. */
  for (const [t, s] of minded) {
    const seats = s.node?.state?.tables[t]?.seats;
    if (!also.includes(t) && seats && s.node && !s.node.isCoordinator && SEATS.some((x) => !seats[x].bot)) {
      s.close();
      minded.delete(t);
    }
  }
}

/** How long a field may sit waiting on a table of robots before we take it on ourselves. */
const STALL_MS = 60_000;
/** Longer than a board takes: a table this quiet may have lost its last player without a word. */
const SILENT_MS = 5 * 60_000;
let roundWatch: ReturnType<typeof setInterval> | null = null;
let lastMoved = 0;
let quietSince = 0;
let lastSeenResults = -1;

function stopRoundWatch(): void {
  if (roundWatch) { clearInterval(roundWatch); roundWatch = null; }
  lastSeenResults = -1;
}

/*
 * The field moves together, so a table of robots that nobody is running stops
 * everybody. The browser that was running it may have been closed, or sent to
 * the back of somebody's screen; either way, if the only tables still owing
 * boards are robot ones and nothing anywhere has been played for a minute,
 * this browser stops waiting on whoever had it and takes the table on itself.
 */
function watchRound(): void {
  stopRoundWatch();
  lastMoved = quietSince = Date.now();
  roundWatch = setInterval(() => {
    const state = session?.node?.state;
    if (!state || state.finished) return;
    if (state.results.length !== lastSeenResults) {
      lastSeenResults = state.results.length;
      lastMoved = quietSince = Date.now();
      return;
    }
    if (Date.now() - lastMoved < STALL_MS) return;
    const c = state.config;
    const first = firstBoardOfRound(c, state.round);
    const done = (table: number): number =>
      state.results.filter((r) => r.table === table && r.board >= first && r.board < first + c.boardsPerRound).length;
    const behind = state.tables.filter((t) => done(t.index) < c.boardsPerRound).map((t) => t.index);
    const robotOnly = new Set(unmannedTables(c).map((t) => t.table));
    /* A browser that was closed, or a phone that went flat, told nobody. The
       offer costs a table that is merely slow nothing: whoever is sitting
       there goes on running it. */
    if (Date.now() - quietSince > SILENT_MS && session?.node?.isCoordinator && !session.notPlaying) {
      const mine = session.ownTable();
      /* Only while this table has nothing left to do but wait. */
      if (mine !== undefined && !behind.includes(mine)) mindTables(behind.filter((i) => i !== mine && !robotOnly.has(i)));
    }
    if (behind.length === 0 || !behind.every((i) => robotOnly.has(i))) return;
    lastMoved = Date.now();
    closeSpares();
    openSpares?.();
  }, 15_000);
}

/*
 * A table of robots is only ever run by a tab somebody is looking at. A
 * browser slows a background tab's timers right down — to a tick a minute
 * after a while — so a hidden tab that had won the right to run that table
 * would leave the whole field waiting on a hand being played at a crawl. On
 * the way out it hands the table over; on the way back it offers again.
 */
let sparesWereVisible = false;
document.addEventListener('visibilitychange', () => {
  /* Coming back to the tab: offer again, now as the better host. Leaving it
     changes nothing — whoever is running that table keeps running it. */
  if (document.hidden || !openSpares) return;
  if (!sparesWereVisible) closeSpares();
  openSpares();
});

/*
 * The last player out turns the lights off.
 *
 * A tournament is a room full of browsers and nothing else: when the last
 * human leaves there is no one to play it, no one to finish it and no one to
 * report it, and it would sit in the list saying "running" until the hour and
 * more allowed for a slow field had passed. So the player who leaves last
 * ends it on their way out, and it ends for good — the record of it goes with
 * them, so there is nothing to come back to.
 *
 * Robots do not count, and neither does a human who has already gone. Every
 * table does: see `othersPlaying`.
 */

/** Say so in the directory, where the rest of the world is looking. */
async function sayAbandoned(number: number): Promise<void> {
  const d = directory();
  if (!d?.canAct) return;
  try {
    const fresh = await d.get(number);
    if (fresh.status !== 'in progress') return;
    await d.markAbandoned(number);
    await refresh();
  } catch { /* it ages out of the list on its own soon enough */ }
}

/**
 * The way out of a room. Red while a tournament is being played, when it gives
 * up a seat with partner and opponents at the table; before the start, once it
 * is over, and on a second device it only goes back to the list, so it is the
 * blue of "← Tournaments".
 */
function leaveButton(playing: boolean): HTMLElement {
  return h(playing ? 'button.danger.solid' : 'button.open.inline', { onclick: askLeave }, '\u2190 Leave');
}

/**
 * Leaving, with a word first where leaving ends the tournament. The button is
 * next to the table and easily pressed; what it does here cannot be undone.
 */
function askLeave(): void {
  const l = room?.listing;
  const n = node;
  const state = n?.state;
  if (!l || !n || !state || state.finished || state.aborted || n.me.aside || n.othersPlaying()) { leaveRoom(); return; }
  dialog('Leave and End It?', (close) => h('div',
    h('p', 'You are the last player at this tournament. Robots are filling the other seats, so leaving ends it here.'),
    h('p.muted', 'The boards played so far will not be scored or published, and the tournament cannot be resumed.'),
    h('div.row', h('span.spacer'),
      h('button', { onclick: close }, 'Stay'),
      h('button.danger.solid', { onclick: () => { close(); leaveRoom(true); } }, 'Leave and End It'))));
}

/**
 * Where a browser leaves what it has seen of a tournament, so that a reload
 * rejoins the round being played rather than starting the tournament again.
 * One per table this browser plays, the robot tables included. It lasts as
 * long as the tab, and leaving the room on purpose throws it away.
 */
function sessionMemory(id: string, which = 'me'): { load(): SessionMemory | null; save(m: SessionMemory): void } {
  const key = `${SES_PREFIX}${id}:${which}`;
  memoryKeys.add(key);
  return {
    load: () => keptRead<SessionMemory>(key),
    save: (m) => keptWrite(key, m),
  };
}
const memoryKeys = new Set<string>();
function forgetSessions(): void {
  for (const k of memoryKeys) keptDrop(k);
  memoryKeys.clear();
}

/*
 * A tournament nobody is left to play is reported as such at once, rather
 * than sitting in the list as a tournament in progress until the time it
 * would have taken has run out. The tables this browser can see have all gone
 * quiet, and only the director's word is taken for it, so a player whose own
 * table empties cannot call off a tournament the rest of the field is still
 * playing.
 */
function maybeMarkAbandoned(n: TournamentNode): void {
  const l = room?.listing;
  if (markedAbandoned || !l || !n.state?.aborted) return;
  const d = directory();
  if (!d?.canAct) return;
  markedAbandoned = true;
  void d.markAbandoned(l.number).then(() => refresh()).catch(() => { markedAbandoned = false; });
}

/**
 * The result goes up on its own. Nobody here is in charge of a tournament —
 * the person who created it may be asleep — so the browsers that played it
 * post it themselves, and whichever gets there first is the one that counts.
 * They go in turn, a few seconds apart in an order every one of them works
 * out the same way, so the usual case is one browser posting and the rest
 * finding it already done.
 */
function maybePublish(n: TournamentNode): void {
  const l = room?.listing;
  const state = n.state;
  /* A tournament that was given up on is reported as that, not finished:
     half a result is not the result of a tournament. */
  if (published || publishing || !l || !state?.finished || state.aborted || state.results.length === 0) return;
  const d = directory();
  if (!d?.canAct) return;
  publishing = true;
  const people = [...new Set(state.config.pairs.flatMap((p) => p.players).filter((p) => !p.bot).map((p) => p.id))].sort();
  const turn = Math.max(0, people.indexOf(n.me.playerId));
  setTimeout(() => {
    void (async () => {
      try {
        /* The hands first and the result after: for a browser with a token
           the result closes the issue, and a closed page is a worse place to
           be adding to. If the hands do not go up the tournament is still
           scored — they are a convenience, not the outcome. */
        try { await d.publishRecords(l.number, recordsOf(state)); } catch { /* the result matters more */ }
        await d.publishResults(l.number, toResults(state));
        published = true;
        /* On the page for good now, and the hands with it. */
        if (room) keptDrop(logKey(room.id));
        forgetSessions();
        render();
        void refresh();
      } catch (e) {
        publishing = false;
        /* Somebody else's browser may yet manage it, and the player can do
           nothing about it either way, so this is said quietly beside the
           result rather than thrown across the page. */
        publishFailed = (e as Error).message;
        render();
      }
    })();
  }, 1500 + turn * 5000);
}

/** The field, as it stood when entries closed. */
function pinnedPlan(l: Listing): TournamentConfig | null {
  if (!l.pinned) return null;
  const entries = pinnedRoster(l);
  if (entries.length < 1) return null;
  return planConfig({
    id: l.roomId, name: l.meta.name, seed: l.pinned.seed,
    roster: entries.map((r) => ({ id: r.login, name: r.name, pairCode: r.pairCode, joinedAt: Date.parse(r.at) })),
    boardsPerRound: l.meta.boardsPerRound, rounds: l.meta.rounds, capacity: l.meta.capacity,
    /* However few turn up, the boards are played twice, so there is a score
       rather than a practice hand: robots make up the rest of the field. */
    minTables: MIN_TABLES,
    idleTimeoutMs: idleSecOf(l.meta) * 1000,
    scoring: l.meta.scoring,
    robots: l.meta.robots,
    ...(l.boards ? { deals: l.boards } : {}),
  });
}

/**
 * Whether this page is on screen goes to the table. It only counts when the
 * same player is in the room twice, a second tab or another device, and then
 * it is the page in front of them that runs the table, not the one left open
 * somewhere else. The session takes its player from this same object for
 * every round, so the next round's room hears it too.
 */
let seatedMe: { visible?: boolean; aside?: boolean } | null = null;
document.addEventListener('visibilitychange', () => {
  const visible = !document.hidden;
  if (seatedMe) seatedMe.visible = visible;
  session?.node?.setVisible(visible);
});

/** Join the table we are sitting at, once there is a field to sit in. */
async function openSession(l: Listing): Promise<void> {
  const config = pinnedPlan(l);
  if (!config || session) return;
  /* What the pairs at this tournament have agreed, so that the table can say
     what each of them plays from the first board. */
  void loadPairCards(true).then(render);
  stopStartPoll();
  awaitingStart = false;
  node?.close();
  node = null;

  const me = {
    playerId: myId() || settings.playerId,
    name: settings.name.trim() || 'Guest',
    deviceScore: deviceScore(),
    isDirector: directs(l),
    pairCode: settings.pairCode || undefined,
    note: settings.partnerNote || undefined,
    skill: settings.skill || undefined,
    systems: settings.systems || undefined,
    visible: !document.hidden,
  };
  /* Kept so the page coming on or off screen can be passed on (see below). */
  seatedMe = me;
  const connect = async (roomName: string): Promise<Transport> => settings.transport === 'local'
    ? localTransport(roomName)
    : (await import('../net/trystero')).trysteroTransport(roomName);

  session = new TournamentSession({
    config, me, connect,
    onChange: () => {
      node = session?.node ?? null;
      if (node) {
        noteAside(node);
        if (!node.me.aside) { timeoutCue(node); mindTables(); }
        maybeMarkAbandoned(node); maybePublish(node);
      }
      render();
    },
    robot, wake: wakeIn, remember: sessionMemory(config.id),
  });
  await session.start();
  node = session.node;
  render();

  /*
   * A field too small to fill two tables leaves one with four robots at it and
   * nobody in its room to play them. Every browser here offers to run it; the
   * room settles on one of them, and the boards come back to the field like
   * any other table's, so the people who turned up have something to compare
   * their scores against.
   */
  closeSpares();
  mindTable = (table) => {
    const seed = session!.handover(table);
    const s = new TournamentSession({
      config, connect, actingAs: seed.actingAs, robot: spareRobot, unmanned: true, wake: wakeIn, botDelayMs: 0,
      /* It takes up from where the field has got to, as this browser knows it. */
      remember: { load: () => seed, save: () => { /* this browser's own memory has it all */ } },
      /* Anybody who sits down there, on whatever phone, runs the table instead. */
      me: { playerId: `spare:${table}:${me.playerId}`, name: `Table ${table + 1}`, deviceScore: document.hidden ? 0 : 1, isDirector: false },
      onChange: () => { /* nobody is watching this table */ },
    });
    void s.start().catch(() => { /* the field plays on without it */ });
    return s;
  };
  openSpares = () => {
    if (spares.length || !session || seatedMe?.aside) return;
    sparesWereVisible = !document.hidden;
    for (const t of unmannedTables(config)) {
      const spare = new TournamentSession({
        config, connect, actingAs: t.follow, robot: spareRobot, unmanned: true, wake: wakeIn,
        remember: sessionMemory(config.id, `t${t.table}`),
        /* Nobody is at that table to follow the cards, and the field waits for
           its boards before it can move on, so it plays them without the pause
           that lets a person keep up. */
        botDelayMs: 0,
        /* A tab somebody is looking at is the better host — its robots are
           quicker and it is less likely to vanish — but a tab in the
           background still offers, because the alternative is a table nobody
           plays and a field that never moves on. */
        me: {
          playerId: `spare:${t.table}:${me.playerId}`, name: `Table ${t.table + 1}`,
          deviceScore: sparesWereVisible ? 40 : 2, isDirector: false,
        },
        onChange: () => { /* nobody is watching this table */ },
      });
      spares.push(spare);
      void spare.start().catch(() => { /* the field plays on without it */ });
    }
  };
  openSpares();
  mindTables();
  watchRound();
}

/*
 * A tournament's log, kept where it survives leaving the table.
 *
 * It used to live in sessionStorage and be thrown away the moment somebody
 * pressed Leave, on the reasoning that only a page refresh needed it. That
 * holds while other players are still sitting there: they have the log, and
 * whoever comes back is given it. It does not hold for a tournament whose
 * only human walks away for a minute — there is nobody left holding anything,
 * so the log was the tournament, and discarding it put the player back at
 * board one of round one with the boards they had played gone.
 *
 * So it is kept, in localStorage, until the tournament is over or a day has
 * passed. A stale log is harmless where there are peers: a browser that
 * rejoins is caught up by the longest log in the room, not by its own.
 */
const LOG_PREFIX = 'bridge-p2p:log:';
const SES_PREFIX = 'bridge-p2p:ses:';
const KEEP_MS = 24 * 3600 * 1000;
const logKey = (id: string): string => `${LOG_PREFIX}${id}`;

/** Whatever was last written under this key, from either store. */
function keptRead<T>(key: string): T | null {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const held = JSON.parse(raw) as { at?: number; held?: T } | T;
      const value = held && typeof held === 'object' && 'held' in (held as object)
        ? (held as { held?: T }).held : (held as T);
      if (value !== undefined && value !== null) return value;
    } catch { /* unreadable: treat as absent */ }
  }
  return null;
}

function keptWrite(key: string, held: unknown): void {
  const body = JSON.stringify({ at: Date.now(), held });
  try { localStorage.setItem(key, body); return; } catch { /* full, or refused */ }
  try { sessionStorage.setItem(key, body); } catch { /* nothing to be done */ }
}

function keptDrop(key: string): void {
  for (const store of [localStorage, sessionStorage]) {
    try { store.removeItem(key); } catch { /* storage unavailable */ }
  }
}

/** What is left of tournaments old enough to be over however they ended. */
function pruneKept(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(LOG_PREFIX) && !key.startsWith(SES_PREFIX)) continue;
      let at = 0;
      try { at = (JSON.parse(localStorage.getItem(key) ?? '{}') as { at?: number }).at ?? 0; } catch { at = 0; }
      if (Date.now() - at > KEEP_MS) localStorage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
}

function attach(transport: Transport, info: RoomInfo, isDirector: boolean, botDelayMs: number): TournamentNode {
  const n = new TournamentNode(transport, {
    playerId: settings.playerId, name: settings.name.trim() || 'Guest', deviceScore: deviceScore(), isDirector,
    pairCode: settings.pairCode || undefined,
    note: settings.partnerNote || undefined,
    skill: settings.skill || undefined,
    systems: settings.systems || undefined,
  }, {
    botDelayMs,
    robot,
    /* In the demo you are the only person at the table, so nobody is kept
       waiting and a long think should not cost you your seat. */
    idleTimeoutMs: info.demo ? 0 : undefined,
    persist: info.demo ? undefined : {
      load: () => keptRead<TEvent[]>(logKey(info.id)),
      save: (events) => keptWrite(logKey(info.id), events),
    },
  });
  n.onChange(() => { timeoutCue(n); render(); });
  return n;
}

async function enterRoom(info: RoomInfo): Promise<void> {
  node?.close();
  openSpares = null; mindTable = null;
  stopRoundWatch();
  closeSpares();
  session?.close();
  session = null;
  stopStartPoll();
  errorMsg = null; notice = null; published = false; markedAbandoned = false; publishing = false; publishFailed = null;
  forgetReveals();
  enteredAt = Date.now(); autoReseats = 0; wasAside = false;

  /* A listed tournament plays a table at a time once its field is settled.
     Until entries close there is nothing to join, so we wait
     and look again rather than gathering everyone into one room. */
  if (info.listing && !info.demo) {
    room = info;
    const current = info.listing;
    if (pinnedPlan(current)) { await openSession(current); return; }
    awaitingStart = true;
    render();
    /* Same allowance, same restraint: this one runs while somebody sits and
       waits, which is exactly when it could run all day. */
    startPoll = every(() => { void lookForStart(); }, settings.token || relayUp ? 10000 : 45000);
    lookWhenSettled(current);
    return;
  }

  try {
    let transport: Transport;
    if (settings.transport === 'local') transport = localTransport(info.id);
    else transport = (await import('../net/trystero')).trysteroTransport(info.id);
    const isDirector = !!info.listing && directs(info.listing);
    room = info;
    node = attach(transport, info, isDirector, ROBOT_DELAY_MS);
    render();
  } catch (e) { fail(e); }
}

/*
 * The start can be decided the moment the settling wait is over, and the
 * round of looks above can be most of ten seconds from that moment. So one
 * look is set for it, and one more a few seconds on in case a clock was a
 * little behind. They are set once, here, as the waiting begins, and never
 * from drawing the page: a look redraws the page, and a look set from the
 * drawing would set the next.
 */
let settledLooks: (() => void)[] = [];
function lookWhenSettled(l: Listing): void {
  for (const off of settledLooks) off();
  settledLooks = [];
  const closes = Math.max(Date.parse(l.meta.startUtc), l.plan?.kind === 'wait' ? l.plan.until : 0);
  for (const after of [500, 4000]) {
    const due = closes + SETTLE_MS + after - Date.now();
    if (due > 0) settledLooks.push(wakeIn(() => { if (awaitingStart && !session) void lookForStart(); }, due));
  }
}

/** Has the director called the start yet? */
async function lookForStart(): Promise<void> {
  const d = directory();
  const info = room;
  if (!d || !info?.listing || session) { stopStartPoll(); return; }
  try {
    const fresh = await d.get(info.listing.number);
    info.listing = fresh;
    syncListing(fresh);
    if (pinnedPlan(fresh)) {
      /* Only for players in the field: anybody else here is just watching. */
      const me = myId();
      if (me && pinnedRoster(fresh).some((r) => r.login.toLowerCase() === me)) announceStart(fresh);
      await openSession(fresh);
    }
  } catch { /* a refresh that fails just means waiting a little longer */ }
}

function startDemo(): void {
  node?.close();
  errorMsg = null; notice = null; published = false;
  const info: RoomInfo = { id: 'demo', name: 'Demo: you and seven robots', boardsPerRound: 2, rounds: 2, minTables: 2, listing: null, demo: true };
  room = info;
  node = attach(new MemoryHub().connect(), info, true, ROBOT_DELAY_MS);
  node.start({ id: info.id, name: info.name, boardsPerRound: 2, rounds: 2, minTables: 2 });
  render();
}

/**
 * The player's own card, which is what a player at a table actually wants
 * beside them: where they stand, and then every board they have played with
 * what it was worth. The full ranking is a tournament-wide thing and waits
 * for the end; this is their evening.
 */
/**
 * The card down the side of the table. A board that has been scored carries
 * its contract as a way into the hand records for that board — the place a
 * player looks after a board is the line for it on their own card.
 */
function myCardPanel(state: TState, meId: string, onBoard?: (board: number) => void): HTMLElement {
  const byImps = state.config.scoring === 'imps';
  const c = state.config;
  const rows = scorecard(state, pairOf(state, meId));
  const table = standings(state);
  const us = table.find((r) => r.pair.players.some((p) => p.id === meId));
  /*
   * A place in the field only when there is a field to have a place in. Said
   * after one board of nine, "4th of 4" is not a standing but an accident of
   * which board came back first, and it reads as a verdict.
   */
  const total = byImps ? `${impText(cardImps(rows))} IMPs` : `${Math.round(cardTotal(rows).we)}%`;
  const final = !!(state.finished && us && us.boardsPlayed);
  const place = final && us
    ? `${ordinal(us.rank)} of ${table.length} \u00b7 ${total}`
    : rows.length === 0 ? 'Nothing scored yet'
      : `${rows.length} board${rows.length === 1 ? '' : 's'} scored \u00b7 ${total} so far`;
  const score = (r: typeof rows[number]): string =>
    r.weScore !== null ? `+${r.weScore}` : r.theyScore !== null ? `\u2212${r.theyScore}` : '0';
  /*
   * Every board of the tournament has a line of its own from the start, so the
   * card itself says how far along this table is — the boards played, against
   * the boards still to come — rather than a count of what other tables have
   * sent in. A heavier rule falls between rounds.
   */
  const boards = c.rounds * c.boardsPerRound;
  const played = new Map(rows.map((r) => [r.board, r]));
  const line = (board: number): HTMLElement => {
    const r = played.get(board);
    const starts = board > 1 && (board - 1) % c.boardsPerRound === 0;
    const said = r ? (r.result.contract ? r.result.text : 'Passed out') : null;
    const contract = said === null
      ? h('td.muted', '\u00b7')
      : onBoard
        ? h(`td${r?.result.contract ? '' : '.muted'}`, h('button.link', {
            title: `The deal, the bidding and every table's result on board ${board}`,
            onclick: () => onBoard(board),
          }, said))
        : h(`td${r?.result.contract ? '' : '.muted'}`, said);
    return h(`tr${starts ? '.round-start' : ''}${r ? '' : '.to-come'}`,
      h('td.num', board),
      contract,
      h('td.num.muted', r?.result.contract ? score(r) : ''),
      h('td.num', r ? (byImps ? impText(r.weImps) : Math.round(r.wePercent)) : ''));
  };
  return h('div.panel',
    h('h3', 'Your Card'),
    /* The final standing is the line a player looks for first: it stands out. */
    final ? h('div.final-place', place) : h('div.muted', place),
    h('div.table-scroll', { style: 'margin-top:8px' }, h('table.list.card',
      h('thead', h('tr', h('th.num', '#'), h('th', 'Contract'), h('th.num', 'Score'), h('th.num', byImps ? 'IMPs' : '%'))),
      h('tbody', Array.from({ length: boards }, (_, i) => line(i + 1))))),
    rows.length === 0
      ? h('p.muted', { style: 'margin:8px 0 0' }, 'The boards you play appear here as the field scores them.')
      : null);
}

/** "1st", "2nd", "3rd" \u2014 a rank as it is spoken. */
function ordinal(n: number): string {
  const last = n % 10, two = n % 100;
  const suffix = last === 1 && two !== 11 ? 'st' : last === 2 && two !== 12 ? 'nd' : last === 3 && two !== 13 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

function toResults(state: TState): TournamentResults {
  return {
    v: 1, ...(state.config.scoring === 'imps' ? { scoring: 'imps' as const } : {}),
    finishedAt: new Date().toISOString(), tables: state.config.tables,
    boards: state.config.rounds * state.config.boardsPerRound,
    rankings: standings(state).map((s) => ({ rank: s.rank, players: pairName(s.pair), direction: s.direction, percent: s.percent, matchpoints: s.matchpoints, maxMatchpoints: s.maxMatchpoints, ...(state.config.scoring === 'imps' ? { imps: s.imps } : {}) })),
  };
}

/**
 * Before the field is settled there is no table to join, so this shows who has
 * entered and lets the director call the start. It also covers the moment
 * between rounds, when the old table has broken up and the new one is forming.
 */
function waitingRoom(info: RoomInfo): HTMLElement {
  const l = info.listing;
  const d = directory();
  const head = h('div.row.room-head', { style: 'margin-bottom:10px' },
    leaveButton(!!session && !session.notPlaying && l?.status === 'in progress'),
    h('h2', info.name, info.listing ? [' ', untilTag(info.listing.meta.startUtc, info.listing) ?? ''] : null),
    h('span.spacer'));

  if (session?.notPlaying) {
    return h('div', head, h('div.panel',
      h('h3', 'Looking for a Seat'),
      h('p', 'The entry list was closed before you registered, so there is no seat of your own in this one. '
        + 'Where a player has dropped out and left a robot playing their cards, you can take that seat over: '
        + 'this looks at one table after another until it finds one.')));
  }
  if (session?.moving || session) {
    return h('div', head, h('div.panel',
      h('h3', `Round ${(session.round ?? 0) + 1}`),
      h('p.muted', 'Finding your next table. The other three players are on their way to it too.')));
  }

  const entries = l?.registrations ?? [];
  const tables = Math.ceil(entries.length / 4);
  countdownCue(l, true);

  return h('div', head, h('div.panel',
    h('h3', 'Waiting Room'),
    h('p.muted', 'Everyone plays at their own table, so there is nothing to connect to until entries close. Entries so far:'),
    h('div.table-scroll', h('table.list', h('tbody', entries.map((r, i) => h(`tr${r.login.toLowerCase() === myId() ? '.me' : ''}`,
      h('td.num', i + 1), h('td', r.name), h('td.muted', r.pairCode ? `pair: ${r.pairCode}` : '')))))),
    h('p', `Starting now would make ${Math.max(MIN_TABLES, tables)} tables; robots fill any empty seats.`),
    l && startNote(l) ? gone(h('p.muted', startNote(l)), l) : null,
    h('p.muted', 'This page moves you to your table by itself once the tournament starts.')));
}

/**
 * What the field is still waiting for, for a player whose own table has
 * finished the round. Without this the wait looks like a hang; with it you can
 * watch the last table count its boards off — and see that the table holding
 * everybody up is robots, which is a table this browser may be playing itself.
 */
function roundProgress(state: TState): HTMLElement {
  const c = state.config;
  const first = firstBoardOfRound(c, state.round);
  const spare = new Set(state.tables.filter((t) => SEATS.every((x) => t.seats[x].bot)).map((t) => t.index));
  const rows = state.tables
    .map((t) => {
      const done = state.results.filter((r) => r.table === t.index && r.board >= first && r.board < first + c.boardsPerRound).length;
      return { index: t.index, done };
    })
    .filter((t) => t.done < c.boardsPerRound);
  if (rows.length === 0) return h('p.muted', 'All in. Moving on…');
  return h('div',
    h('div.table-scroll', h('table.list', h('tbody', rows.map((t) => h('tr',
      h('td', `Table ${t.index + 1}`, spare.has(t.index) ? h('div.muted', 'robots') : null),
      h('td.num.muted', `${t.done} of ${c.boardsPerRound} board${c.boardsPerRound === 1 ? '' : 's'}`)))))),
    [...spare].some((i) => rows.some((r) => r.index === i))
      ? h('p.muted', { style: 'margin-bottom:0' }, 'A table of robots plays its own boards through before the field moves on. It takes a minute or two.')
      : null);
}

/** The name of whoever the entry list paired this player with. */
function partnerName(state: TState, playerId: string): string | null {
  const pair = state.config.pairs.find((x) => x.players.some((p) => p.id === playerId));
  return pair?.players.find((p) => p.id !== playerId)?.name ?? null;
}

/**
 * Leaving a seat and coming back to one. A player at the table may stand down
 * and let a robot play on; one who has stood down may ask for their own seat
 * back; and anyone with no seat at all may offer to take a robot's place.
 * Either way the change waits for the next board, so no hand is interrupted.
 */
function seatControls(n: TournamentNode, state: TState): HTMLElement | null {
  if (state.finished) return null;
  const me = n.me.playerId;

  if (n.mySeat()) return null;

  /* A seat already asked for is given out when the board in progress ends. */
  const asked = Object.entries(state.pendingSeats)
    .some(([id, who]) => (who === null ? id === me : who?.id === me));
  if (asked) return h('span.muted', 'You sit down when this board is over.');

  if (state.retired.includes(me) && !state.substitutes[me]) {
    const mate = partnerName(state, me);
    return h('button.primary', {
      title: `Reseat me on next hand with${mate ? ` ${mate}` : ''}`,
      onclick: () => { noteActivity(); n.takeSeat(me); render(); },
    }, 'Reseat Me');
  }

  /* No seat: a latecomer, or somebody whose own seat was taken on while they
     were away. Either way, a robot's seat is there for the asking. */
  const free = n.robotSeats();
  return h('div.row',
    h('button.primary', {
      disabled: free.length === 0, title: 'Please replace a random Robot with me',
      onclick: () => { claimRobotSeat(n); render(); },
    }, 'Replace a Robot'),
    h('span.muted', free.length
      ? `${free.length} robot seat${free.length === 1 ? '' : 's'} free here.`
      : session?.notPlaying
        ? 'No robot is playing at this table; looking at another one shortly.'
        : 'No robot is playing at this table.'));
}

/**
 * A seat lost to the clock is given back without asking. A player whose
 * page is merely open somewhere is left alone: without a sign that somebody is actually there, putting them
 * back would only hand the seat to a robot again a minute later.
 */
/* When this player came in. Finding a robot in the seat on arrival means they
   left and are back, which is no timeout and is not to be called one. */
let enteredAt = 0;
const ARRIVING_MS = 15_000;
const arriving = (): boolean => Date.now() - enteredAt < ARRIVING_MS;
let lastSeenHere = Date.now();
const BACK_WITHIN_MS = 2 * 60_000;
const AUTO_RESEATS = 3;
let autoReseats = 0;

export function noteActivity(): void { lastSeenHere = Date.now(); }

function maybeReseat(n: TournamentNode): boolean {
  const state = n.state;
  if (!state || state.finished || autoReseats >= AUTO_RESEATS) return false;
  const me = n.me.playerId;
  if (n.mySeat() || !state.retired.includes(me) || state.substitutes[me]) return false;
  if (document.hidden || Date.now() - lastSeenHere > BACK_WITHIN_MS) return false;
  /* Already asked for: it comes back when the board in progress ends. */
  if (Object.entries(state.pendingSeats).some(([id, who]) => (who === null ? id === me : who?.id === me))) return false;
  if (arriving()) {
    notice = 'Welcome back. A robot is finishing this board for you, and you play again from the next one.';
    n.takeSeat(me);
    return true;
  }
  autoReseats++;
  notice = 'You timed out, so a robot played for you. You have been put back in your seat for the next board.';
  turnChime();
  n.takeSeat(me);
  return true;
}

/** Sit down in place of one of the robots, from the next board. */
function claimRobotSeat(n: TournamentNode): void {
  if (session) { session.claimRobotSeat(); return; }
  const free = n.robotSeats();
  const pick = free[Math.floor(Math.random() * free.length)];
  if (pick) n.takeSeat(pick.forPlayerId);
}

/** Who has left this table, and who is playing their cards now. */
function replacedPanel(state: TState, table: TableState): HTMLElement | null {
  const rows = SEATS.map((seat) => {
    const owner = originalSeatId(state.config, table, seat);
    if (!owner) return null;
    const sitting = table.seats[seat];
    if (sitting.id === owner) return null;
    return h('tr', h('td', ownerOf(state.config, owner)?.name ?? owner), h('td.muted', '→'), h('td', sitting.name));
  }).filter((x): x is HTMLElement => x !== null);
  if (rows.length === 0) return null;
  return h('div.panel', h('h3', 'Stood Down'),
    h('table.list', h('tbody', rows)),
    h('p.muted', { style: 'margin:6px 0 0' }, 'A player who comes back takes their own seat again from the next board.'));
}

/**
 * The clock speaks twice: once while there is still time to act on it, and
 * again if it runs out, with the way back to the table. Both are for a player
 * who has looked away, so both are spoken rather than drawn.
 */
/*
 * When the warning is spoken is the node's business, not the page's: every
 * peer works it out from the same clock, so the moment the player hears
 * about is the moment the seat is really at risk. The page only guards
 * against speaking to somebody who has just arrived at a turn already
 * running — on a reseat, say.
 */
const SETTLE_WARN_MS = 3_000;
let warnedTurn = '';
let seenTurn = '';
let seenAt = 0;
let warnTimer: (() => void) | null = null;
let warnKey = '';
let wasRetired = false;

/*
 * The turn clock, shown to everybody at the table: how much of the time the
 * player in turn has used. Each page times the turn from the moment it sees
 * the turn begin, which is within a moment of when the table's host does.
 * Five segments, filling green to reddish orange, an hourglass for a label,
 * and a tip that moves on only when a segment fills: "40% of 20-second
 * timeout". The last segment never fills; by then the seat has been taken.
 */
const turnSeenAt = new Map<string, number>();

/*
 * The auction ends on the third pass, and the table used to turn straight
 * to the play: the calls moved aside before anybody had taken in that the
 * last one was a pass. For a second after the page first sees the play
 * begin, the finished auction stays in the middle of the table, passes and
 * all; nothing can be called or played in that second, and it changes
 * nothing for the game — the opening lead's clock has the time to spare.
 */
const AUCTION_HOLD_MS = 1000;
const playSeenAt = new Map<string, number>();
let leadWait: ReturnType<typeof setTimeout> | null = null;
function auctionHeld(n: TournamentNode, table: TableState): boolean {
  if (!table.play || !table.auction || table.boardNo === null) return false;
  const key = `${n.state?.config.id}:${table.index}:${table.boardNo}`;
  let at = playSeenAt.get(key);
  if (at === undefined) {
    /* Only a play just begun is held: not one found already under way on arriving. */
    if (table.play.cardsPlayed > 1) return false;
    at = Date.now();
    if (playSeenAt.size > 200) playSeenAt.clear();
    playSeenAt.set(key, at);
    setTimeout(() => render(), AUCTION_HOLD_MS + 30);
  }
  if (Date.now() - at < AUCTION_HOLD_MS) return true;
  /* Longer while an alert is still being read out. Its end redraws the table;
     should that never come, so does this. */
  if (!n.leadHeld(table)) return false;
  if (!leadWait) leadWait = setTimeout(() => { leadWait = null; render(); }, 1000);
  return true;
}

/** The turn clock as it looks at 80%, for the About text: four of five segments filled. */
function clockSample(): HTMLElement {
  return h('span.turnclock.sample', { 'aria-label': 'a sample at 80%' },
    h('span.segs', ...CLOCK_COLOURS.map((c, i) => h('span.seg', i < 4 ? { style: `background:${c}` } : {}))));
}
const CLOCK_COLOURS = ['#009E73', '#7FB33F', '#E0C21A', '#E69F00', '#D55E00'];
function turnClock(n: TournamentNode, table: TableState): HTMLElement | null {
  const limit = n.idleLimitMs;
  const turn = turnAt(table);
  if (!(limit > 0) || !turn || table.boardNo === null || table.claim) return null;
  if (table.seats[turn.controller].bot) return null;
  const key = `${n.state?.config.id}:${table.index}:${turnKey(table)}`;
  if (!turnSeenAt.has(key)) {
    if (turnSeenAt.size > 200) turnSeenAt.clear();
    turnSeenAt.set(key, Date.now());
  }
  const started = turnSeenAt.get(key) as number;
  const total = idleMoments(turnLimitMs(limit, table)).retireAt;
  const seconds = Math.round(total / 1000);
  /* A turn with more time is a longer bar: each fifth is as many blocks, all
     one colour, as the turn has times the usual limit. The width says "more
     time" at a glance; the fifths still fill as before. */
  const per = Math.max(1, Math.round(turnFactor(table)));
  const segs = CLOCK_COLOURS.map(() => Array.from({ length: per }, () => h('span.seg')));
  const el = h('span.turnclock', { role: 'img' }, h('span.glass', { 'aria-hidden': 'true' }, '\u23F3'),
    h('span.segs', ...segs.map((blocks) => h('span.fifth', ...blocks))));
  let shown = -1;
  const paint = (): void => {
    const step = Math.max(0, Math.min(4, Math.floor(((Date.now() - started) / total) * 5)));
    if (step === shown) return;
    shown = step;
    segs.forEach((blocks, i) => { for (const seg of blocks) seg.style.background = i < step ? (CLOCK_COLOURS[i] as string) : ''; });
    const tip = `${step * 20}% to ${seconds}-second timeout`;
    el.setAttribute('data-tip', tip);
    el.setAttribute('aria-label', tip);
  };
  paint();
  let attached = false, waited = 0;
  const tick = setInterval(() => {
    if (!el.isConnected) { if (attached || ++waited > 3) clearInterval(tick); return; }
    attached = true;
    paint();
  }, 500);
  return el;
}

/** This seat's clock at my table, when it is my turn and the clock is running. */
function myClock(): { key: string; leftMs: number; warnInMs: number } | null {
  const n = node;
  if (!n || n.me.aside) return null;
  const at = n.mySeat();
  if (!at) return null;
  const turn = turnAt(at.table);
  if (!turn || at.table.seats[turn.controller].id !== n.me.playerId) return null;
  return n.idleClock(at.table.index);
}

function sayWarning(key: string): void {
  if (warnedTurn === key) return;
  if (seenTurn === key && Date.now() - seenAt < SETTLE_WARN_MS) return;
  warnedTurn = key;
  say('Ten seconds to time out.');
}

function watchMyClock(): void {
  const clock = myClock();
  /* No clock to read: the turn has moved on, or this device has not started
     one for it yet. Either way there is nothing to book and nothing to say. */
  if (!clock) return;
  if (seenTurn !== clock.key) { seenTurn = clock.key; seenAt = Date.now(); }
  if (warnedTurn === clock.key || clock.leftMs <= 0) return;
  if (clock.warnInMs <= 0) { sayWarning(clock.key); return; }
  /* Book the warning for the moment it falls due rather than leaving it to a
     tick to notice the moment has passed. Re-booked whenever the turn changes
     or the booking has been used up, so a missed tick cannot lose it. */
  if (!warnTimer || warnKey !== clock.key) {
    if (warnTimer) warnTimer();
    warnKey = clock.key;
    warnTimer = wakeIn(() => {
      warnTimer = null;
      const c = myClock();
      if (c && c.key === warnKey && c.leftMs > 0) sayWarning(c.key);
    }, clock.warnInMs);
  }
}

/**
 * Has the clock just taken this player's seat? Asked before the page tries to
 * put them back, so the answer is about the timeout and not about the cure.
 */
function justTimedOut(n: TournamentNode): boolean {
  const state = n.state;
  const me = n.me.playerId;
  /* Not conditional on the tournament still running: the last human timing
     out is what calls it off, and that is the moment most worth hearing. */
  const out = !!state && state.retired.includes(me)
    && !state.substitutes[me] && !n.mySeat()
    /* Asked for already: the page is putting them back from an earlier one. */
    && !Object.entries(state.pendingSeats).some(([id, who]) => (who === null ? id === me : who?.id === me));
  const fresh = out && !wasRetired && !arriving();
  wasRetired = out;
  return fresh;
}

/** The clock's own announcement, with the way back to the table. */
function timeoutCue(n: TournamentNode): void {
  const out = justTimedOut(n);
  const back = maybeReseat(n);
  if (!out) return;
  const state = n.state;
  say(state?.aborted
    ? 'You got timed out and the tournament was canceled due to no real players left.'
    : state?.finished
      ? 'Your time ran out, so a robot played the last of your cards. The tournament is over.'
      : back
        ? 'Your time ran out, so a robot played for you. You are back in your seat for the next board.'
        : 'Your time ran out, so a robot is playing your cards. Press the reseat me button to come back for the next board.');
}

/* What the table sounded like last time it was drawn, so that a sound marks
   something happening rather than the page being redrawn. */
let heardBoard = '';
let heardCards = 0;
let heardMyTurn = false;
let heardClaim = false;
let heardCalls = 0;

/** A phone or a tablet, where nothing can be pointed at. Some of them say they can hover, so the name counts too. */
const onMobile = (): boolean => {
  try {
    return matchMedia('(hover: none) and (pointer: coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  } catch { return false; }
};
const voiceNow = (): { on: boolean; all: boolean } => voicePlan(settings.voiceAlerts, onMobile());
watchVoice((ms) => node?.voice(ms, voiceNow().all));

/** Read out the explanations of calls made since the table was last drawn, but not the player's own. */
function sayAlerts(n: TournamentNode, table: TableState): void {
  const a = table.auction;
  if (!a) return;
  /* Once a card is played, what is left to say is about the hand before it. */
  if ((table.play?.cardsPlayed ?? 0) > 0) { dropAnnouncements(); heardCalls = a.calls.length; return; }
  const plan = voiceNow();
  for (let i = heardCalls; i < a.calls.length; i++) {
    const e = a.calls[i]!;
    const who = table.seats[e.seat];
    if (!plan.on || !e.alert?.trim() || who.id === n.me.playerId) continue;
    const known = isObvious({ dealer: a.dealer, calls: a.calls.slice(0, i) }, e.seat, e.call, e.alert, n.state?.config.robots ?? 'sayc');
    /* A robot's words are cut short for the ear; a person's are their own. */
    const robots = known !== undefined || !!who.bot;
    if (plan.all || !(known ?? !!who.bot)) announce(alertSaid(e.seat, e.call, robots ? shortSaid(e.call, e.alert) : e.alert));
  }
  heardCalls = a.calls.length;
}

/**
 * The table speaks up three times: when it is your turn, so you can look away
 * between hands, and as each card goes down, which is the sound a table
 * makes anyway; and, in words, when a claim is turned down, since the cards
 * simply going back to play is easily missed.
 */
function soundCues(n: TournamentNode, table: TableState): void {
  const board = `${table.index}:${table.boardNo ?? 0}`;
  const cards = table.play?.cardsPlayed ?? 0;
  if (board !== heardBoard) {
    /* A new board: start again rather than reading the reset as play. */
    heardBoard = board;
    heardCards = cards;
    heardMyTurn = false;
    heardClaim = false;
    dropAnnouncements();
    /* Arriving in the middle of an auction, what has been said is not news. */
    const had = table.auction?.calls.length ?? 0;
    heardCalls = had > 1 ? had : 0;
  }
  sayAlerts(n, table);
  if (heardClaim && !table.claim && table.claimEnd?.why === 'refused') say('Claim rejected');
  heardClaim = !!table.claim;
  if (cards > heardCards) cardSwoosh();
  heardCards = cards;

  const turn = turnAt(table);
  const mine = !!turn && table.seats[turn.controller].id === n.me.playerId;
  if (mine && !heardMyTurn) turnChime();
  heardMyTurn = mine;
}

/**
 * How many of the remaining tricks this player's side takes, the rest going
 * to the other side: a claim and a concession are the one statement. What is
 * put to the table is always declarer's number.
 */
function openClaim(n: TournamentNode): void {
  const at = n.mySeat();
  const p = at?.table.play;
  if (!at || !p) return;
  const left = tricksLeft(p);
  const declaring = at.seat === p.contract.declarer;
  const pick = h('select', {}, Array.from({ length: left + 1 }, (_, i) => left - i)
    .map((k) => h('option', { value: String(k) }, String(k)))) as HTMLSelectElement;
  dialog('Claim', (close) => h('form', { onsubmit: (e: Event) => {
    e.preventDefault();
    n.claim(declaring ? Number(pick.value) : left - Number(pick.value));
    close();
  } },
    h('label.row', 'Our side takes', pick, `of ${left} trick${left === 1 ? '' : 's'}`),
    h('div.row', { style: 'margin-top:16px' }, h('span.spacer'),
      h('button', { type: 'button', onclick: close }, 'Cancel'),
      h('button.primary', { type: 'submit' }, 'Claim'))));
}

/**
 * The board that has just ended, held on the screen: first the trick that
 * finished it, then the four hands as they were dealt. The tournament does
 * not wait — this is one browser pausing on its way to the next board — so
 * there is always a way to cut it short.
 */
function revealPanel(n: TournamentNode, state: TState, table: TableState,
  at: { board: number; phase: 'trick' | 'hands' }, panel: HTMLElement): HTMLElement {
  const res = table.lastResult;
  const mine = pairOf(state, n.me.playerId);
  const ourSeats = res === null || mine === null ? '' : res.nsPair === mine ? 'NS' : 'EW';
  const head = h('div.row', { style: 'margin-bottom:8px' },
    h('h3', `Board ${at.board}${res ? ` \u2014 ${res.text}` : ''}`));
  if (at.phase === 'trick' && table.play) {
    /* The snapshot is the table as it stood on the last card; the auction is
       put back beside it, and anything half-done is cleared away. */
    const frozen: TableState = {
      ...table, boardNo: at.board,
      auction: res?.auction ? { dealer: dealerForBoard(at.board), calls: [...res.auction] } : null,
      claim: null, claimEnd: null,
    };
    const seat = SEATS.find((x) => originalSeatId(state.config, table, x) === n.me.playerId) ?? null;
    return h('div', head, renderTable({
      table: frozen, mySeat: null, viewSeat: seat,
      onCall: () => {}, onPlay: () => {}, onClaim: () => {},
      onAnswerClaim: () => {}, onWithdrawClaim: () => {},
      isPresent: (id) => n.isPresent(id),
      playerInfo: tablePlayerInfo(n),
      onPlayerInfo: (p) => openPlayerInfo(p, state.config.robots),
      robots: state.config.robots,
      panel, frozen: true,
    }));
  }
  /* The auction stays beside the hands, as it was beside the trick: it is the
     same board, and a panel that comes and goes reads as a glitch. */
  if (res?.auction) {
    panel.replaceChildren(h('div.bidblock', h('h4', 'My Table Auction'),
      auctionTable(res.auction, vulnerabilityForBoard(at.board))));
  }
  const hands = table.deal;
  return h('div', head, h('div.panel.reveal', hands
    ? dealDiagram({
        hands, board: at.board, dealer: dealerForBoard(at.board), vul: vulnerabilityForBoard(at.board), ourSeats,
        foot: res ? [h('div', { style: 'margin-top:6px' }, h('b', res.text))] : null,
      })
    : h('p.muted', 'The board is over.')));
}

/** Whether this device was standing by when last looked at, to notice it change. */
let wasAside = false;
function noteAside(n: TournamentNode): void {
  const aside = !!n.me.aside;
  if (aside === wasAside) return;
  wasAside = aside;
  if (aside) {
    /* Everything this device was doing at the table is the other one's now. */
    closeSpares();
    forgetReveals();
    reviewing = false;
    notice = null;
  } else openSpares?.();
}

/** What a device shows while its player is at the table on another. */
function asideView(n: TournamentNode, info: RoomInfo): HTMLElement {
  const there = n.inUseElsewhere;
  return h('div',
    h('div.row.room-head', { style: 'margin-bottom:10px' },
      leaveButton(false), h('h2', info.name)),
    h('div.panel.aside-panel', { role: 'status' },
      h('h3', there ? 'You Are Playing on Another Device' : 'Your Other Device Is Not Connected'),
      h('p', there
        ? 'You can play on one device at a time. To carry on here instead, press the button: your seat moves at once, even in the middle of a hand.'
        : 'Nobody is playing your cards there. Press the button to carry on from this device. Until you do, a robot plays for you.'),
      h('button.primary', { onclick: () => {
        enteredAt = Date.now();
        noteActivity();
        n.playHere();
        render();
      } }, 'Play Here Instead')));
}

function roomView(n: TournamentNode, info: RoomInfo): HTMLElement {
  const state = n.state;
  if (n.me.aside && state && !state.finished) return asideView(n, info);
  const myPair = state ? pairOf(state, n.me.playerId) : null;
  /*
   * Whether the table is waiting on this player right now. Dummy is never
   * waited on — declarer plays those cards — so dummy keeps the records open
   * through the whole hand, which is the one seat with nothing else to do.
   */
  const seated = n.mySeat();
  const myTurn = !!seated && turnAt(seated.table)?.controller === seated.seat;
  /* The hand records take over the page, and the turn clock does not stop for
     them. Being on turn closes them rather than leaving somebody reading a
     traveller while their own clock runs out. */
  if (myTurn && reviewing) { reviewing = false; recBoard = null; recTable = null; }
  /* Once it is over the hands are there under the results, with nothing to go
     back to. Until then a board on the player's card opens over the table,
     and the button is the way back. */
  if (state) readingOf(state.config.id);
  if (state?.finished) reviewing = false;
  const head = h('div.row.room-head', { style: 'margin-bottom:10px' },
    leaveButton(!!state && !state.finished && !state.aborted),
    h('h2', info.name, info.listing ? [' ', untilTag(info.listing.meta.startUtc, info.listing) ?? ''] : null),
    h('span.spacer'),
    state && reviewing
      ? h('button.open.inline', { onclick: () => { reviewing = false; recBoard = null; recTable = null; recMode = 'mine'; render(); } }, 'Back to the Table')
      : null,
    state ? seatControls(n, state) : null,
    info.demo || !n.elsewhereToo ? null
      : h('span.muted', { 'data-tip': 'You are playing on this device. To move to the other one, press \u201cPlay Here Instead\u201d there.' },
        'Your other device is standing by.'));

  /*
   * Watch my own table for a board ending. The state has already moved to the
   * next one by the time this runs, which is the whole reason for the pause:
   * the table keeps what it just played, and the page stays on it a moment.
   */
  if (state) {
    /* Kept per pair rather than per table: at the turn of a round the tables
       are re-seated, and half the field changes table. */
    const ended = myPair === null ? undefined : state.finishedBoards?.[myPair];
    if (ended?.lastResult) {
      /* Arriving at a tournament already under way is not the end of a board:
         what was finished before this browser looked is not news. */
      if (!revealPrimed) { revealPrimed = true; revealed.add(String(ended.lastResult.board)); }
      else if (!reviewing && startReveal(ended.lastResult.board, !!ended.play)) {
        revealCtx = { n, state, table: ended };
      }
    } else if (!revealPrimed) revealPrimed = true;
  }
  const records = (state: TState): HTMLElement =>
    renderRecords(state, myPair, { board: recBoard, table: recTable, mode: recMode, me: placeOf(state, n.me.playerId),
        ...checkView(state.config.id, { id: n.me.playerId, systems: settings.systems }, livePartner(n, state), state.config.robots) }, {
        ...(state.finished ? { check: setCheck(state.config.id), openLesson: openLearn } : {}),
        pickBoard: (b) => { recBoard = b; recTable = null; render(); },
        pickTable: (t) => { recTable = t; render(); },
        showLineExample: openLineExample,
        setMode: (m) => { recMode = m; recTable = null; render(); },
    });
  if (state && reviewing) return h('div', head, records(state));

  if (!state) {
    const lobby = n.lobby();
    const tables = Math.max(1, Math.ceil(Math.min(lobby.length, info.capacity ?? Infinity) / 4));
    return h('div', head, h('div.panel',
      h('h3', 'Waiting Room'),
      h('p.muted', settings.transport === 'local'
        ? 'Connection: this browser only. Open this page in more tabs and enter the same room to add players.'
        : 'Players connect directly to each other. It can take a few seconds for everyone to appear.'),
      h('div.table-scroll', h('table.list', h('tbody', lobby.map((p, i) => h(`tr${p.id === n.me.playerId ? '.me' : ''}`,
        h('td.num', i + 1), h('td', p.name), h('td.muted', p.pairCode ? `pair: ${p.pairCode}` : '')))))),
      h('p', `Starting now would make ${tables} table${tables === 1 ? '' : 's'}; robots fill any empty seats.`),
      n.isCoordinator
        ? h('div.row', h('button.primary', { onclick: () => {
            try {
              n.start({
                id: info.id, name: info.name, boardsPerRound: info.boardsPerRound, rounds: info.rounds,
                capacity: info.capacity, minTables: info.minTables,
                /* The director's setting travels in the config, so whichever
                   device ends up hosting applies the same limit. The demo has
                   nobody waiting, so the rule is off there. */
                idleTimeoutMs: info.demo ? 0 : info.listing ? idleSecOf(info.listing.meta) * 1000 : undefined,
              });
            } catch (e) { fail(e); }
          } }, 'Start Tournament'),
          h('span.muted', n.me.isDirector || !info.listing ? 'This device is hosting.' : 'The director is not connected, so this device is hosting.'))
        : h('p.muted', `Waiting for ${n.coordinatorName} to start the tournament.`)));
  }

  const side = h('div.side');
  /* Once play starts the auction goes here rather than the foot of the rail
     beside the table: read beside your own hand it can be a comfortable size,
     and the cards get the width the rail was spending. It carries its own
     edge, so it is not given a panel to sit inside — that would only be a
     second border around the same thing. */
  const boardPanel = h('div.board-panel');
  const at = n.mySeat();
  const main = h('div');

  const ctx = revealCtx;
  if (reveal && ctx && ctx.table.lastResult?.board === reveal.board) {
    main.append(revealPanel(ctx.n, ctx.state, ctx.table, reveal, boardPanel));
  } else if (state.finished) {
    main.append(state.aborted
      ? h('div.panel',
          h('h3', 'Tournament Aborted'),
          h('p', 'Every table was left without a player, so the tournament was called off. The boards played so far are below.'),
          resultsTable(toResults(state), state, myPair))
      : h('div.panel', h('h3', 'Tournament Finished'), resultsTable(toResults(state), state, myPair)));
    const d = directory();
    if (info.listing && d) {
      /* Said only while it matters: that it went well needs no words. */
      if (!published) {
        main.append(h('div.row', { style: 'margin-top:10px' }, publishFailed
          ? h('span.muted', `These results could not be saved: ${publishFailed}`)
          : d.canAct
            ? h('span.muted', 'Saving the results\u2026')
            : h('span.muted', 'These results could not be saved, and stay on this device only.')));
      }
    }
    /* The player's own card is part of the records, and has the width of the page there. */
    if (state.results.length > 0) return h('div', head, main, h('div', { style: 'margin-top:14px' }, records(state)));
  } else {
    /* A latecomer looking for a seat watches the one table whose room they
       are in, which is the only one their state really knows about. */
    const watched = session?.notPlaying && session.watching !== null ? session.watching : watchTable;
    const table = at?.table ?? state.tables[Math.min(watched, state.tables.length - 1)];
    if (!at && !session && state.tables.length > 1) {
      main.append(h('div.row', { style: 'margin-bottom:8px' }, h('span.muted', 'Watching:'),
        state.tables.map((t) => h('button', { disabled: t.index === watchTable, onclick: () => { watchTable = t.index; render(); } }, `Table ${t.index + 1}`))));
    }
    if (table && table.boardNo !== null) {
      /* Somebody who has stood down still sees their own hand — a robot is
         playing those cards for them — but no more than that. */
      const ownSeat = at?.seat ?? SEATS.find((x) => originalSeatId(state.config, table, x) === n.me.playerId) ?? null;
      /* Only our own table is worth listening to; a watched one is not ours
         to be prompted about. */
      if (at) soundCues(n, table);
      /* For a moment after the last pass, the finished auction stays in view. */
      const held = auctionHeld(n, table);
      main.append(renderTable({
        table: held ? { ...table, play: null } : table, mySeat: held ? null : at?.seat ?? null, viewSeat: ownSeat,
        ...(held ? { frozen: true, ...(n.leadHeld(table) ? { holding: 'Play starts after the announcement\u2026' } : {}) } : {}),
        onCall: (c, alert) => n.call(c, alert), onPlay: (seat, card) => n.play(seat, card),
        onClaim: () => openClaim(n), onAnswerClaim: (yes) => n.answerClaim(yes), onWithdrawClaim: () => n.withdrawClaim(),
        isPresent: (id) => n.isPresent(id),
        playerInfo: tablePlayerInfo(n),
        onPlayerInfo: (p) => openPlayerInfo(p, n.state?.config.robots),
        robots: n.state?.config.robots,
        panel: boardPanel,
        clock: held ? null : turnClock(n, table),
      }));
      if (n.lastError) main.append(h('div.error', n.lastError));
    } else {
      main.append(h('div.panel', h('h3', 'Round complete at your table'),
        h('p.muted', 'Waiting for the other tables to finish this round…'),
        roundProgress(state)));
    }
    if (table) {
      const left = replacedPanel(state, table);
      if (left) side.append(left);
      /* No panel of its own for the round: a count of what every table has
         sent in said more about the robots' table than about this one, and
         the card below shows this table's own place in the boards. */
    }
  }
  if (boardPanel.childElementCount) side.append(boardPanel);
  /* On turn the records are shut and the way in is closed with them: the
     table is waiting, and the clock does not stop for a traveller. */
  side.append(myCardPanel(state, n.me.playerId, myTurn || state.finished ? undefined : (board) => {
    reviewing = true; recBoard = board; recTable = null; recMode = 'mine';
    render();
  }));
  return h('div', head, h('div.room', main, side));
}

/* ---------------------------------------------------------------- render */

/**
 * What was just done, said once and dismissable. It is drawn at the head of
 * the page, except on a tournament's own page, where it goes on the line the
 * back button is already using: that page is read for the list of players at
 * the foot of it, and a banner across the top pushed them further down.
 */
/** The notes that go by themselves, since the button that was pressed now says the same. */
const PASSING = [REGISTERED, UNREGISTERED];
const PASSING_MS = 3000;
/** The one of them on the page now, and when it goes. */
let passing: { text: string; timer: ReturnType<typeof setTimeout> } | null = null;

function noticeTag(): HTMLElement | null {
  if (passing && passing.text !== notice) { clearTimeout(passing.timer); passing = null; }
  if (notice && !passing && PASSING.includes(notice)) {
    const text = notice;
    passing = { text, timer: setTimeout(() => {
      passing = null;
      if (notice === text) { notice = null; render(); }
    }, PASSING_MS) };
  }
  return notice
    ? h('div.note', notice, ' ', notice.startsWith(REGISTERED_MORE) ? [h('button.link', { onclick: () => { notice = null; render(); openSettings(); } }, 'Open Settings'), ' '] : null, h('button.link', { onclick: () => { notice = null; render(); } }, 'Dismiss'))
    : null;
}

/**
 * The end of a board when the round went with it. Between rounds the old
 * room has been pulled down and the new one is still forming, so there is no
 * table to hang this on — it is drawn from what was kept when the board
 * ended, with a head of its own.
 */
function frozenRoom(info: RoomInfo): HTMLElement {
  const ctx = revealCtx as NonNullable<typeof revealCtx>;
  const at = reveal as NonNullable<typeof reveal>;
  const head = h('div.row.room-head', { style: 'margin-bottom:10px' },
    leaveButton(!ctx.state.finished && !ctx.state.aborted),
    h('h2', info.name),
    h('span.spacer'));
  const side = h('div.side');
  const boardPanel = h('div.board-panel');
  const main = h('div', revealPanel(ctx.n, ctx.state, ctx.table, at, boardPanel));
  if (boardPanel.childElementCount) side.append(boardPanel);
  return h('div', head, h('div.room', main, side));
}

/*
 * A press is a pointer going down and coming up on the same button. The page
 * is redrawn whenever news comes, and a redraw between the two puts a new
 * button under the pointer, for which the browser reports no click at all: it
 * looked pressed, and nothing happened. Most likely just after coming back to
 * the tab, when everything is asked for at once. So while a button is held
 * down, the redraw waits for it to be let go.
 */
let pressing = false;
let redrawDue = false;
let pressTimer: ReturnType<typeof setTimeout> | undefined;
/** As long as a redraw will wait for anybody. */
const PRESS_MAX_MS = 1200;

function letGo(): void {
  clearTimeout(pressTimer);
  pressing = false;
  if (redrawDue) render();
}
document.addEventListener('pointerdown', (e) => {
  if (!(e.target instanceof Element) || !root.contains(e.target) || !e.target.closest('button, a, summary, [role=button], tr.pick')) return;
  pressing = true;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(letGo, PRESS_MAX_MS);
}, { capture: true, passive: true });
/* What the press does may draw the page itself, so it is free to from here. */
document.addEventListener('click', () => { pressing = false; clearTimeout(pressTimer); pressTimer = setTimeout(letGo, 0); }, { capture: true, passive: true });
/* On a phone the click comes a moment after the finger has gone. */
document.addEventListener('pointerup', () => { if (pressing) { clearTimeout(pressTimer); pressTimer = setTimeout(letGo, 60); } }, { capture: true, passive: true });
document.addEventListener('pointercancel', letGo, { capture: true, passive: true });

function render(): void {
  if (pressing) { redrawDue = true; return; }
  redrawDue = false;
  /* The reveal outlives the room it happened in, so it comes first. */
  const frozen = !!(room && reveal && revealCtx && !node);
  const onDetail = !frozen && !(room && (awaitingStart || session) && !node) && !(node && room) && !!detail;
  const view = frozen && room ? frozenRoom(room)
    : room && (awaitingStart || session) && !node ? waitingRoom(room)
    : node && room ? roomView(node, room)
    : detail ? detailView(detail)
    : opening !== null ? openingView() : directoryView();
  /*
   * Everything but the felt is held in. A page of panels stretched across a
   * large window stands its columns an inch apart and is read worse for the
   * room it was given; the table is the one place where more width is more
   * game, so it alone keeps the full measure. The records shown from the
   * table are a page of panels like any other.
   */
  const atTable = !!(node && room) && !reviewing;
  /* In a room, a phone gives the whole screen to the table: no page header. */
  const inRoom = !!(node && room) || frozen;
  const held = document.activeElement;
  root.replaceChildren(h(`div.wrap${atTable ? '.wide' : ''}${inRoom ? '.in-room' : ''}`,
    h('header.top',
      h('div.brand', h('h1', h('span.suits', h('b', '♠'), h('b', '♥'), h('b', '♦'), h('b', '♣')), ' Bridge Break'), h('span', 'free duplicate tournaments')),
      testMode() ? testSwitcher() : null,
      onlineTag(),
      inLiveTournament() ? null
        : h('button.not-phone', { onclick: openLobby, title: 'Public message board' }, 'Lobby'),
      canLearn() ? learnMenu() : null,
      h('button.not-phone', { onclick: openAbout, title: 'What this is, what it does, and how to start' }, 'About'),
      h('button.not-phone', { onclick: () => openSettings() }, 'Settings'),
      phoneMenu()),
    errorMsg ? h('div.error', { role: 'alert' }, errorMsg) : null,
    staleBanner(),
    onDetail ? null : noticeTag(),
    inviteBanner(),
    view));
  /* What is kept and put back, the lessons' search box, loses its place in passing. */
  if (held instanceof HTMLElement && held.isConnected && held !== document.activeElement && held.closest('.learn-menu')) held.focus({ preventScroll: true });
}

/**
 * A code that arrived by camera.
 *
 * Scanning the square on the other device lands here with the settings in
 * the fragment. It is taken out of the address at once: a fragment is never
 * sent to a server, but it would otherwise sit in this phone's history, and
 * it is a password. Nothing is applied without being confirmed — the code is
 * put where a pasted one would go, already read and waiting on a press.
 */
let scanned: string | null = null;

/** The settings code in whatever was pasted or scanned: a bare code, or the square's link with it at the end. */
function kitFrom(text: string): string | null {
  const t = text.trim();
  const m = /#kit=([A-Za-z0-9._-]+)/.exec(t);
  if (m) return m[1] as string;
  return /^BBKIT[0-9]\.[A-Za-z0-9_-]+$/.test(t.replace(/\s+/g, '')) ? t.replace(/\s+/g, '') : null;
}

const canScan = (): boolean => !!navigator.mediaDevices?.getUserMedia;

/**
 * Read the square with this device's own camera, from Settings, for a phone
 * whose camera app would rather copy the link than open it. The browser's
 * own reader where it has one; where not, a small one fetched only now.
 */
function scanKit(found: (code: string) => void): void {
  let stream: MediaStream | null = null;
  let done = false;
  const video = h('video', { playsinline: true, muted: true, autoplay: true }) as HTMLVideoElement;
  video.setAttribute('playsinline', '');
  const note = h('p.muted', { style: 'margin:0' }, 'Starting the camera\u2026');
  const stop = (): void => {
    done = true;
    for (const t of stream?.getTracks() ?? []) t.stop();
  };
  dialog('Scan QR Code', (close) => {
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (done) { stop(); return; }
        video.srcObject = stream;
        await video.play();
        note.textContent = 'Point the camera at the QR code on your other device, in Settings \u2192 Playing on more than one device. '
          + 'Keep Bridge Break open on both devices.';
        type Detector = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };
        const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        let detector: Detector | null = null;
        try { if (BD) detector = new BD({ formats: ['qr_code'] }); } catch { detector = null; }
        const jsQR = detector ? null : (await import('jsqr')).default;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const look = async (): Promise<void> => {
          if (done) return;
          let text: string | null = null;
          if (video.videoWidth) {
            if (detector) {
              try { text = (await detector.detect(video))[0]?.rawValue ?? null; } catch { text = null; }
            } else if (jsQR && ctx) {
              const scale = Math.min(1, 640 / video.videoWidth);
              canvas.width = Math.round(video.videoWidth * scale);
              canvas.height = Math.round(video.videoHeight * scale);
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              text = jsQR(img.data, img.width, img.height)?.data ?? null;
            }
          }
          const code = text ? kitFrom(text) : null;
          if (code) { stop(); close(); found(code); return; }
          if (text) note.textContent = 'That QR code is not a Bridge Break settings code.';
          setTimeout(() => void look(), 250);
        };
        void look();
      } catch {
        stop();
        note.textContent = 'The camera could not be started. Allow this site to use the camera, or paste the code instead.';
      }
    })();
    return h('div.grid',
      h('div.scanbox', video),
      note,
      h('div.row', h('span.spacer'), h('button', { type: 'button', onclick: () => { stop(); close(); } }, 'Cancel')));
  }, stop);
}

function takeScannedKit(): boolean {
  const m = /^#kit=([A-Za-z0-9._-]+)$/.exec(location.hash);
  if (!m) return false;
  scanned = m[1] as string;
  history.replaceState(null, '', `${location.pathname}${location.search}`);
  return true;
}

/* ------------------------------------------------- keeping the code current */

/**
 * The build the site serves, when it is newer than this page's. Rules such as
 * how long a tournament waits for players are worked out in every browser on
 * its own, so a page on old code disagrees with everyone else's. It reloads
 * itself as soon as that loses nothing: never at a table or in a waiting
 * room, never with a dialog open or a field being typed in.
 */
let staleFor: string | null = null;
const RELOADED_KEY = 'bridge-p2p:reloaded-for';

async function checkBuild(): Promise<void> {
  const newer = await newerBuild();
  if (!newer) return;
  staleFor = newer;
  reloadIfIdle();
}

function reloadIfIdle(): void {
  if (!staleFor || node || room || longJobs > 0) return;
  if (document.querySelector('dialog[open]')) return;
  const typing = document.activeElement;
  if (typing && /^(INPUT|TEXTAREA|SELECT)$/.test(typing.tagName)) return;
  /* Once per build. A reload that comes back on the same old code means a
     cache in the way: say so rather than reload in a loop. */
  let tried: string | null = null;
  try { tried = sessionStorage.getItem(RELOADED_KEY); } catch { /* no storage */ }
  if (tried === staleFor) { render(); return; }
  try { sessionStorage.setItem(RELOADED_KEY, staleFor); } catch { /* no storage */ }
  location.reload();
}

/** Shown only when reloading did not bring the new code. */
function staleBanner(): HTMLElement | null {
  if (!staleFor) return null;
  let tried: string | null = null;
  try { tried = sessionStorage.getItem(RELOADED_KEY); } catch { /* no storage */ }
  if (tried !== staleFor) return null;
  return h('div.error', { role: 'alert' },
    'A newer version of Bridge Break is out, but this tab is still on the old one. '
    + 'Close the tab and open bridgebreak.org again.');
}

/**
 * Go to a tournament's page. Setting the address is how that is done, but an
 * address that already names it changes nothing and so tells nobody: route
 * by hand then, or the press is simply lost.
 */
function openTournament(number: number): void {
  awaited = null;
  if (location.hash === `#t=${number}`) { if (!node) void route(); }
  else location.hash = `t=${number}`;
}

/**
 * Back to the list. Clearing the address does it, by way of `hashchange`,
 * unless it is clear already: the phone's Back button pressed at a table
 * empties it without leaving the table, and the tournament's page shown
 * afterwards would then have no way out.
 */
function toList(): void {
  if (location.hash) location.hash = '';
  else void route();
}

/*
 * The lessons are a page of their own, in a tab of their own: see learnEntry.ts
 * for why. The one tab is used again for the next lesson.
 */
function openLearn(topic?: string): void {
  window.open(`learn/${typeof topic === 'string' ? `#${topic}` : ''}`, 'bridge-break-learn')?.focus();
}
/** Not while playing: the lessons are for before and after. */
const canLearn = (): boolean => !node && !room && !inLiveTournament();

/* The Learn button on a wide screen: a menu of the categories, and a box that
   finds a lesson by name. On a phone the button by the title leads to the
   page, which starts with the same two. */
let learnOpen = false;
let learnFind: HTMLElement | null = null;
function learnMenu(): HTMLElement {
  const close = (): void => { if (learnOpen) { learnOpen = false; learnFind = null; render(); } };
  const pick = (id: string): void => { learnOpen = false; learnFind = null; openLearn(id); render(); };
  const away = (e: Event): void => {
    if (!learnOpen) document.removeEventListener('click', away);
    else if (!(e.target instanceof Element && e.target.closest('.learn-menu'))) { document.removeEventListener('click', away); close(); }
  };
  return h('div.learn-menu.not-phone', {
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Escape' && learnOpen) { close(); document.querySelector<HTMLElement>('.learn-menu > button')?.focus(); }
    },
  },
  h('button', {
    'aria-haspopup': 'true', 'aria-expanded': String(learnOpen), title: 'Short lessons and quizzes, in a tab of their own',
    onclick: () => {
      if (learnOpen) { close(); return; }
      learnOpen = true;
      learnFind = lessonSearch(pick);
      render();
      learnFind.querySelector('input')?.focus({ preventScroll: true });
      setTimeout(() => document.addEventListener('click', away));
    },
  }, 'Learn \u25be'),
  learnOpen ? h('div.menu', learnFind, SECTIONS.map((s) => h('button', { type: 'button', onclick: () => pick(s.id) },
    s.name, isReady(s) ? null : h('span.soon', 'Coming soon')))) : null);
}
async function route(): Promise<void> {
  if (takeScannedKit()) { openSettings(); return; }
  const number = addressed();
  openAgain = false;
  if (number === null) { detail = null; opening = null; render(); return; }
  detail = listings?.find((l) => l.number === number) ?? null;
  opening = detail ? null : number;
  render();
  startPolling(); // catches a partner's invite/accept/unregister while this page stays open
  /*
   * A listing taken from the list may never have had its comments read: the
   * list skims everything that is not about to start, being played or lately
   * finished, because reading all of them every minute is more than the
   * allowance will bear. That is right for a list, where only the numbers
   * show, and wrong here, where the page is the entry list. So anything
   * skimmed is read in full on the way in, as it always meant to be.
   */
  if (!detail || detail.skimmed) {
    const d = directory();
    if (!d) { opening = null; render(); return; }
    try {
      let l = await d.get(number);
      l = await applyAutoRegister(d, l);
      /* The page was asked for this one: open it, even if the list had not
         got it yet. syncListing only refreshes a page already open, so
         without this the address names a tournament while the list sits on
         screen, and pressing that tournament changes nothing about the
         address — so nothing happens at all. */
      if (location.hash === `#t=${number}` && !node) detail = l;
      if (opening === number) opening = null;
      syncListing(l);
    } catch (e) {
      if (isGone(e)) leaveGone();
      else if (unreachable(e)) {
        if (opening === number) openAgain = true;
        if (!unreachableSince) unreachableSince = Date.now();
        retrySoon();
      } else { if (opening === number) opening = null; fail(e); }
    }
  }
}

/* A tab that was left in the background has not been asking for news; catch
   up the moment it is looked at again. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden || node || !pollTimer || Date.now() < quietUntil) return;
  void refresh();
});

setSound(settings.sound);
/* A browser will not make a sound until the page has been touched, so the
   audio waits for that first click rather than being refused now. */
armSound();
/* What is left of tournaments played a day or more ago goes on the way in. */
pruneKept();
window.addEventListener('hashchange', () => { if (!node) void route(); else render(); });
window.addEventListener('pagehide', () => node?.close());
/* The connection is back: catch up now rather than at the next turn of the clock. */
window.addEventListener('online', () => { if (!node && Date.now() >= quietUntil) void refresh(); });
render();
/* Ask the relay first — it answers in a few milliseconds, or not at all — so
   the very first look at the list already goes the right way. */
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, noteActivity, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  /* Coming back to the tab is the moment a timed-out player is here again. */
  noteActivity();
  /* And a good moment to find the site has moved on since this tab loaded. */
  void checkBuild();
  if (node) { timeoutCue(node); render(); }
});
onDdReady(() => render());
installHoverTips();
/* A countdown that never moves is worse than none, and the list is read far
   less often than once a minute, so the page redraws itself on the minute. */
setInterval(() => {
  const soon = (l: Listing): boolean => !!countdown(l.meta.startUtc);
  if ((listings ?? []).some(soon) || (room?.listing && soon(room.listing))) render();
}, 30000);
/* The turn clock is worth hearing about from a background tab above all, so
   it ticks on the worker clock rather than on a timer the browser throttles. */
const tickClock = (): void => { watchMyClock(); wakeIn(tickClock, 1000); };
tickClock();
const arrived = arrivals(Date.now());
watchOnline((n) => {
  if (arrived(n, Date.now()) && isOwner() && notifying()) notifyArrival();
  render();
}, settings.transport !== 'local');
void recallList();
void probeRelay().then(() => refresh()).then(route).then(startPolling);
/* A phone on a slow connection may miss the first answer, and without the
   relay nobody can register: ask again until it is there. */
const probeAgain = (): void => {
  setTimeout(() => {
    if (relayUp || !RELAY_URL) return;
    void probeRelay().then(() => { if (relayUp) void refresh(); else probeAgain(); });
  }, 10_000);
};
probeAgain();
/* On opening — a tab Chrome restored from its cache is old from the start —
   and every few minutes after, for a tab that stays open across a deploy. */
void checkBuild();
setInterval(() => { void checkBuild(); }, 5 * 60_000);
