/**
 * The tournament directory lives in the Issues of a public GitHub repository.
 *
 *   one issue            = one tournament (the issue author is the director)
 *   "/register Name"     = a comment that registers the commenter
 *   "/withdraw"          = a comment that withdraws them
 *   results comment      = final rankings, after which the issue is closed
 *
 * Reading needs no login. Writing either uses a GitHub token the user pastes
 * in, or falls back to opening a pre-filled page on github.com.
 */
import { zonedToUtc } from './time';
import { nextTime, readRepeat, repeatText, type Repeat } from './repeat';
import { readable } from '../engine/boards';
import { readRecords, recordsToOffer, type HandRecords } from '../tournament/records';

/**
 * How a player describes their own game, from the Settings dialog, and the
 * levels a tournament is open to.
 */
export const SKILLS = ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'World Class'] as const;
export type Skill = (typeof SKILLS)[number];

/*
 * Roughly how long a tournament takes: five minutes a board, and three more
 * between rounds while the field moves. Near enough to tell whether two of
 * them would land on top of each other.
 */
export const BOARD_MINUTES = 5;
export const BETWEEN_ROUNDS_MINUTES = 3;

export function expectedLength(meta: { rounds: number; boardsPerRound: number }): number {
  const boards = meta.rounds * meta.boardsPerRound;
  return (boards * BOARD_MINUTES + Math.max(0, meta.rounds - 1) * BETWEEN_ROUNDS_MINUTES) * 60_000;
}

/** Would these two run into each other? */
export function overlap(a: TournamentMeta, b: TournamentMeta): boolean {
  const from = Date.parse(a.startUtc);
  const to = Date.parse(b.startUtc);
  return from < to + expectedLength(b) && to < from + expectedLength(a);
}

/**
 * The tournaments this player has entered that one more would run into. Only
 * those still to be played or being played: one that is over keeps its
 * entries, whether it was finished, called off or given up on, and nobody is
 * busy with it.
 */
export function clashing(l: Listing, all: readonly Listing[], me: string): Listing[] {
  return all.filter((o) => o.number !== l.number && (o.status === 'upcoming' || o.status === 'starting' || o.status === 'in progress')
    && !!o.registrations?.some((r) => r.login.toLowerCase() === me.toLowerCase()) && overlap(l.meta, o.meta));
}

/** The skill a player has set, if any: an empty string means they have not said. */
export type MaybeSkill = Skill | '';

/** Read a level written by hand, whatever its capitals or spacing. */
/** The bidding systems a player will own to, best-liked first. */
export const SYSTEM_PREFS = ['', 'SAYC', '2/1', 'SAYC, 2/1', '2/1, SAYC'] as const;
export type SystemPref = typeof SYSTEM_PREFS[number];

/** The short word for one, as it travels in a comment and comes back. */
const SYSTEM_TOKENS: Record<SystemPref, string> = {
  '': '', 'SAYC': 'sayc', '2/1': '21', 'SAYC, 2/1': 'sayc+21', '2/1, SAYC': '21+sayc',
};

export function systemToken(p: SystemPref): string { return SYSTEM_TOKENS[p] ?? ''; }

export function systemPref(token: string | undefined): SystemPref {
  const want = (token ?? '').trim().toLowerCase();
  return (SYSTEM_PREFS.find((p) => SYSTEM_TOKENS[p] === want && p !== '') ?? '') as SystemPref;
}

export function toSkill(text: unknown): Skill | null {
  const want = String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return SKILLS.find((x) => x.toLowerCase() === want) ?? null;
}

/** The levels a tournament welcomes, in the order they are listed above. */
export function skillList(levels: readonly Skill[]): Skill[] {
  return SKILLS.filter((x) => levels.includes(x));
}

/** The one level left out, where every other is welcome: shorter to say than the four. */
export function levelMissing(meta: { levels: readonly Skill[] }): Skill | null {
  const out = SKILLS.filter((x) => !meta.levels.includes(x));
  return out.length === 1 ? out[0] as Skill : null;
}
/** Several of them, as people say it. */
const PLURAL: Record<Skill, string> = {
  Beginner: 'Beginners', Intermediate: 'Intermediates', Advanced: 'Advanced', Expert: 'Experts', 'World Class': 'World Class',
};

/** How the welcome reads on a card: 'All levels', the ones named, or 'No Beginners' where only they are left out. */
export function levelText(meta: { levels: readonly Skill[] }): string {
  const missing = levelMissing(meta);
  if (missing) return `No ${PLURAL[missing]}`;
  return meta.levels.length >= SKILLS.length ? 'All levels' : meta.levels.join(', ');
}

/** The same list as it reads in a sentence: 'Advanced, Expert and World Class'. */
export function levelPhrase(meta: { levels: readonly Skill[] }): string {
  const list = skillList(meta.levels);
  if (list.length >= SKILLS.length) return 'players of any level';
  const missing = levelMissing(meta);
  if (missing) return `players of any level except ${missing}`;
  if (list.length === 1) return `${list[0] as string} players`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1] as string} players`;
}

/** Is this player's own description of their game one the tournament asks for? */
export function welcomes(meta: { levels: readonly Skill[] }, skill: MaybeSkill): boolean {
  if (meta.levels.length >= SKILLS.length) return true;
  return skill !== '' && meta.levels.includes(skill);
}

export interface TournamentMeta extends Repeat {
  v: 1;
  name: string;
  /** Display name of the initiator / tournament director. */
  director: string;
  scoring: 'matchpoints' | 'imps';
  /** Wall-clock start in `timeZone`, e.g. "2026-11-21T19:30". */
  start: string;
  timeZone: string;
  /** The same instant in UTC (ISO 8601). */
  startUtc: string;
  /** The levels of player this tournament is open to. */
  levels: Skill[];
  /** Maximum number of players. */
  capacity: number;
  boardsPerRound: number;
  rounds: number;
  /**
   * How many seconds a player may keep the table waiting before a robot takes
   * their seat. Absent on tournaments created before the setting existed,
   * which fall back to DEFAULT_IDLE_SEC.
   */
  idleTimeoutSec?: number;
  /** The system the robots bid. Absent means Standard American (SAYC). */
  robots?: 'sayc' | '2/1';
  /**
   * A tournament only the director's own people may enter. This is a verifier
   * the relay makes from the password and a secret of its own — not the
   * password, and no use to anybody reading it here, since without that
   * secret it cannot be checked against a guess.
   */
  lock?: string;
  /** The first tournament of a weekly series; absent on that first one itself. */
  seriesId?: number;
  /**
   * Who made the first of the series, where that is not whoever the page
   * belongs to. The relay makes the next one from the owner's account, and the
   * director must still be able to stop it. Believed only on the owner's pages.
   */
  by?: string;
  /**
   * Shared by every tournament one filling-in of the form made — all its
   * hours and days — and carried on to every week after them. To the
   * director that is one tournament, and it is deleted as one.
   */
  batch?: string;
}

/** The inactivity limit used when a tournament does not name one. */
export const DEFAULT_IDLE_SEC = 60;
/** What a new tournament is offered: long enough to think, short enough not to hold a table up. */
export const NEW_IDLE_SEC = 30;
/** Below this there is no time to think, so the director may not go lower. */
export const MIN_IDLE_SEC = 20;
export const MAX_IDLE_SEC = 900;

export interface Registration {
  login: string;
  name: string;
  pairCode?: string;
  /** How they describe their own game, when they have said. */
  skill?: Skill;
  /** The bidding system or systems they prefer, when they have said. */
  systems?: SystemPref;
  at: string;
}

export interface ResultRow {
  rank: number;
  players: string;
  direction: 'NS' | 'EW';
  percent: number;
  matchpoints: number;
  maxMatchpoints: number;
  /** IMP pairs: total IMPs. */
  imps?: number;
}

/** What a tournament's scoring is called on screen. */
export const scoringName = (s: TournamentMeta['scoring'] | undefined): string => (s === 'imps' ? 'IMP Pairs' : 'Matchpoints');

/** IMPs as written: +3.5, −2, 0. */
export function impsText(n: number): string {
  const r = Math.round(n * 100) / 100;
  const body = Math.abs(r).toFixed(2).replace(/\.?0+$/, '');
  return r > 0 ? `+${body}` : r < 0 ? `\u2212${body}` : '0';
}

export interface TournamentResults {
  v: 1;
  /** Absent on results from before IMP pairs existed: matchpoints. */
  scoring?: TournamentMeta['scoring'];
  finishedAt: string;
  tables: number;
  boards: number;
  rankings: ResultRow[];
}

export type Status = 'upcoming' | 'starting' | 'in progress' | 'finished' | 'cancelled' | 'abandoned';

/** Someone who has put themselves on the "looking for a partner" list for this tournament. */
export interface PartnerSeeker {
  login: string;
  note?: string;
  at: string;
}

export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'unpaired';

/** A partner invitation from one GitHub login to another, scoped to one tournament. */
export interface Invitation {
  from: string;
  to: string;
  note?: string;
  status: InviteStatus;
  at: string;
}

export interface PartnersData {
  seekers: PartnerSeeker[];
  invitations: Invitation[];
  /**
   * What each player last said about themselves here, by lowercased login: as
   * they entered, when they changed it since, or on the partner list.
   */
  notes: Record<string, string>;
}

/** What is kept of a tournament's page between visits: enough to draw the list from. */
export type KeptIssue = Pick<RawIssue, 'number' | 'title' | 'body' | 'html_url' | 'state' | 'state_reason' | 'comments' | 'user'>;

export interface Listing {
  number: number;
  /** The coming one of a series, worked out here and not yet put up: `number` is not its own. */
  promised?: true;
  url: string;
  meta: TournamentMeta;
  /** GitHub login of the issue author. */
  initiatorLogin: string;
  /** Whose account its page belongs to, where that is not the director's: only that one, or the owner, can change or delete it. */
  author?: string;
  status: Status;
  /** Null when comments could not be read (e.g. rate limit). */
  registrations: Registration[] | null;
  results: TournamentResults | null;
  /** Whether the hands this tournament played are written down on its page. */
  records?: boolean;
  partners: PartnersData | null;
  /** Boards the director brought, when they did: one deal to a board. */
  boards?: string[];
  /** Peer-to-peer room name for this tournament. */
  roomId: string;
  /** Set once the director has closed the entry list and fixed the deals. */
  pinned: PinnedStart | null;
  /** GitHub's global id for the issue; needed to delete it. */
  nodeId?: string;
  /** Display names of players who came through the relay, by their ~tag id. */
  names?: Record<string, string>;
  /** Cancelled because nobody had registered by the time entries closed. */
  noPlayers?: boolean;
  /**
   * Set when the tournament's comments were not read — too far off, or long
   * over — so the entry list, the partner list and the result are unknown
   * rather than absent. Nothing may be decided from their absence.
   */
  skimmed?: boolean;
  /**
   * Why the entry list could not be read, when it could not. Kept rather than
   * swallowed: a page that says "too many requests" because it guessed sends
   * everybody looking in the wrong place.
   */
  readError?: string;
  /** Where the automatic start stands; null when the comments could not be read. */
  plan?: StartPlan | null;
  /** Everyone in the draw, once entries have closed. */
  field?: Registration[];
}

export interface Repo { owner: string; repo: string }

export function parseRepo(s: string): Repo {
  const m = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(s.trim());
  if (!m) throw new Error('Repository must look like "owner/name"');
  return { owner: m[1] as string, repo: m[2] as string };
}

/* ---------------------------------------------------------------- parsing */

const META_RE = /<!--\s*bridge-tournament\s*([\s\S]*?)-->/;
const RESULTS_RE = /<!--\s*bridge-results\s*([\s\S]*?)-->/;
const RECORDS_RE = /<!--\s*bridge-records\s*([\s\S]*?)-->/;
/** Cheap enough to run over every comment of every listing. */
const RECORDS_MARK = '<!-- bridge-records';
/* A tournament's name is read in a row of a list, on a button, and in the
   heading of its own page. Past this it is not a name, it is a sentence, and
   it pushes the facts beside it off the line. This many fit in three lines of
   a phone's list, which its date and tags need anyway. Only a new one is held
   to it: those already made keep the names they have. */
export const MAX_NAME = 26;

export function makeMeta(input: Omit<TournamentMeta, 'v' | 'scoring' | 'startUtc' | 'levels'> & { levels: readonly Skill[]; scoring?: TournamentMeta['scoring'] }): TournamentMeta {
  const name = input.name.trim();
  if (!name) throw new Error('Tournament name is required');
  if (name.length > MAX_NAME) throw new Error(`Tournament name must be ${MAX_NAME} characters or fewer`);
  if (!input.director.trim()) throw new Error('Director name is required');
  const levels = skillList(input.levels);
  if (levels.length === 0) throw new Error('Choose at least one level of player');
  if (!Number.isInteger(input.capacity) || input.capacity < 4 || input.capacity > 200) throw new Error('Capacity must be between 4 and 200 players');
  if (!Number.isInteger(input.boardsPerRound) || input.boardsPerRound < 1 || input.boardsPerRound > 8) throw new Error('Boards per round must be 1-8');
  if (!Number.isInteger(input.rounds) || input.rounds < 1 || input.rounds > 20) throw new Error('Rounds must be 1-20');
  const idle = input.idleTimeoutSec;
  if (idle !== undefined && (!Number.isInteger(idle) || idle < MIN_IDLE_SEC || idle > MAX_IDLE_SEC)) {
    throw new Error(`Inactivity timeout must be between ${MIN_IDLE_SEC} and ${MAX_IDLE_SEC} seconds`);
  }
  const startUtc = zonedToUtc(input.start, input.timeZone).toISOString();
  return { v: 1, ...input, scoring: input.scoring === 'imps' ? 'imps' : 'matchpoints', levels, name, director: input.director.trim(), startUtc };
}

/** Monday first, as a week is read; the numbers are JavaScript's own. */
export const WEEKDAYS: readonly { day: number; name: string }[] = [
  { day: 1, name: 'Mon' }, { day: 2, name: 'Tue' }, { day: 3, name: 'Wed' }, { day: 4, name: 'Thu' },
  { day: 5, name: 'Fri' }, { day: 6, name: 'Sat' }, { day: 0, name: 'Sun' },
];

/**
 * The entry list as it stood when the director closed it: everyone registered
 * at or before that moment, in the order they entered. Every player derives
 * the same list, so every player derives the same draw.
 */
/**
 * The entry list in the order a player looks for a partner in: the strongest
 * first, and within a level the systems together. Somebody who has not said
 * what they play, or how well, goes after those who have — they are the
 * hardest to pair with on what is written here.
 *
 * Each row keeps the place it entered in, since that is what decides a seat.
 */
export function byLevelThenSystem(regs: readonly Registration[]): { r: Registration; entry: number }[] {
  return regs.map((r, entry) => ({ r, entry })).sort((a, b) => {
    const level = SKILLS.indexOf(b.r.skill as Skill) - SKILLS.indexOf(a.r.skill as Skill);
    if (level) return level;
    const system = (b.r.systems ?? '').localeCompare(a.r.systems ?? '', undefined, { sensitivity: 'base' });
    if (system) return system;
    return a.r.name.localeCompare(b.r.name, undefined, { sensitivity: 'base' }) || a.entry - b.entry;
  });
}

/**
 * Who counts as entered for a tournament that takes a password. Only the
 * entries the relay made, because the relay is the one that asked for the
 * password: a comment written straight onto the page by anybody with a
 * GitHub account of their own says `/register` without having said the word,
 * and a seat is not given for saying it.
 */
export function entrants(regs: Registration[], meta: TournamentMeta): Registration[] {
  return meta.lock ? regs.filter((r) => r.login.startsWith('~')) : regs;
}

export function pinnedRoster(l: { registrations: Registration[] | null; pinned: PinnedStart | null; field?: Registration[] }): Registration[] {
  if (l.pinned && l.field) return [...l.field].sort((a, b) => a.at.localeCompare(b.at) || a.login.localeCompare(b.login));
  if (!l.pinned || !l.registrations) return [];
  return l.registrations
    .filter((r) => r.at <= (l.pinned as PinnedStart).at)
    .sort((a, b) => a.at.localeCompare(b.at) || a.login.localeCompare(b.login));
}

/** The tournament's inactivity limit in seconds, defaulted for older entries. */
export const idleSecOf = (meta: TournamentMeta): number => meta.idleTimeoutSec ?? DEFAULT_IDLE_SEC;

export function issueBody(meta: TournamentMeta): string {
  return [
    '### ♠ ♥ Bridge tournament ♦ ♣',
    '',
    '| | |',
    '|---|---|',
    `| **Director** | ${meta.director} |`,
    `| **Scoring** | ${scoringName(meta.scoring)} |`,
    `| **Start** | ${meta.start.replace('T', ' ')} (${meta.timeZone}) — ${meta.startUtc.slice(0, 16).replace('T', ' ')} UTC |`,
    `| **Open to** | ${levelText(meta)} |`,
    `| **Capacity** | ${meta.capacity} players |`,
    `| **Format** | ${meta.rounds} round(s) × ${meta.boardsPerRound} board(s) |`,
    `| **Inactivity limit** | ${idleSecOf(meta)} seconds, then a robot takes the seat |`,
    `| **Robots** | ${meta.robots === '2/1' ? '2/1' : 'SAYC'} |`,
    ...(meta.lock ? ['| **Entry** | Password needed — ask the director |'] : []),
    ...(meta.repeat ? [`| **Repeats** | ${repeatText(meta).replace(/^./, (x) => x.toUpperCase())} |`] : []),
    '',
    ...(meta.lock ? ['**This tournament takes a password.** Registering here on GitHub will not get you a seat: enter it through the site, which asks for the password.', ''] : []),
    'To register, add a comment containing `/register Your Name` (optionally followed by `pair:CODE` — two players using the same code are partnered — and `level:Your Level`).',
    'To withdraw, comment `/withdraw`.',
    '',
    'Looking for a partner? Comment `/seek-partner` (an optional note after it is fine), or `/seek-partner cancel` to leave that list.',
    'To invite someone from that list: `/invite @their-username`. They accept with `/accept @your-username` or decline with `/decline @your-username`.',
    'Accepting registers you both automatically. Either of you can comment `/unpair @their-username` to split up again.',
    '',
    `<!-- bridge-tournament\n${JSON.stringify(meta, null, 1)}\n-->`,
  ].join('\n');
}

export function parseMeta(body: string | null | undefined): TournamentMeta | null {
  const m = META_RE.exec(body ?? '');
  if (!m) return null;
  try {
    const j = JSON.parse(m[1] as string) as Partial<TournamentMeta>;
    if (j.v !== 1 || typeof j.name !== 'string' || typeof j.startUtc !== 'string' || Number.isNaN(Date.parse(j.startUtc))) return null;
    return {
      v: 1, name: j.name, director: String(j.director ?? ''), scoring: j.scoring === 'imps' ? 'imps' : 'matchpoints',
      start: String(j.start ?? j.startUtc.slice(0, 16)), timeZone: String(j.timeZone ?? 'UTC'), startUtc: j.startUtc,
      /* An entry made before levels were a thing is open to everyone. */
      levels: (() => {
        const list = Array.isArray(j.levels) ? skillList(j.levels.map(toSkill).filter((x): x is Skill => x !== null)) : [];
        return list.length ? list : [...SKILLS];
      })(),
      capacity: Number(j.capacity) || 0, boardsPerRound: Number(j.boardsPerRound) || 2, rounds: Number(j.rounds) || 2,
      /* The issue body can be edited by hand on GitHub, so an out-of-range
         limit is pulled back into range rather than failing the whole entry. */
      ...(Number.isFinite(Number(j.idleTimeoutSec))
        ? { idleTimeoutSec: Math.min(MAX_IDLE_SEC, Math.max(MIN_IDLE_SEC, Math.round(Number(j.idleTimeoutSec)))) }
        : {}),
      ...readRepeat(j as Record<string, unknown>),
      ...(typeof j.by === 'string' && /^([A-Za-z0-9-]{1,39}|~[0-9a-f]{20})$/.test(j.by) ? { by: j.by } : {}),
      ...(j.robots === '2/1' ? { robots: '2/1' as const } : {}),
      ...(typeof j.lock === 'string' && /^v1\.[0-9a-f]{16,64}\.[A-Za-z0-9_-]{20,88}$/.test(j.lock) ? { lock: j.lock } : {}),
      ...(Number.isInteger(j.seriesId) && (j.seriesId as number) > 0 ? { seriesId: j.seriesId } : {}),
      ...(typeof j.batch === 'string' && /^[a-z0-9]{6,32}$/.test(j.batch) ? { batch: j.batch } : {}),
    };
  } catch { return null; }
}

/**
 * The moment the field was fixed. The director posts this, and from then on
 * the entry list is closed: everyone registered at or before it is in the
 * draw, and the seed settles the deals. Every player works the seating out
 * from these two facts alone, which is what lets them go straight to their own
 * table instead of gathering in one room to be told.
 */
export interface PinnedStart {
  seed: string;
  at: string;
}

const START_RE = /^\s*\/start\s+([A-Za-z0-9_-]{6,64})\s*$/im;

/** A fresh seed for the deals, unguessable before the director posts it. */
export function randomSeed(): string {
  const b = new Uint8Array(12);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
}

/** The director's start command, if they have given it. The first one wins. */
export function parseStart(comments: readonly RawComment[], directorLogin: string): PinnedStart | null {
  for (const c of [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if ((c.user?.login ?? '').toLowerCase() !== directorLogin.toLowerCase()) continue;
    const m = START_RE.exec(c.body ?? '');
    if (m) return { seed: m[1] as string, at: c.created_at };
  }
  return null;
}

/*
 * Boards a director brought from a file. They go on the tournament's page in
 * a comment of the director's own, one deal to a line, so that every browser
 * lays out the same cards — and so that anybody can see what was played.
 * Only the director's word counts: a board somebody else posted would be a
 * board they had already seen.
 */
const BOARDS_RE = /<!--\s*bridge-boards\s*([\s\S]*?)-->/;

export function boardsBody(deals: readonly string[]): string {
  return [
    `/boards ${deals.length}`,
    '',
    `The ${deals.length} boards of this tournament, from the director's own file.`,
    '',
    `<!-- bridge-boards\n${deals.join('\n')}\n-->`,
  ].join('\n');
}

/** The boards for a tournament, or null where it deals its own. */
export function parseBoards(comments: readonly RawComment[], directorLogin: string): string[] | null {
  let found: string[] | null = null;
  for (const c of [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if ((c.user?.login ?? '').toLowerCase() !== directorLogin.toLowerCase()) continue;
    const body = c.body ?? '';
    /* A later word from the director replaces an earlier one, and "/boards
       clear" puts the tournament back to dealing its own. */
    if (/^\s*\/boards\s+clear\s*$/im.test(body)) { found = null; continue; }
    const m = BOARDS_RE.exec(body);
    if (!m) continue;
    const deals = (m[1] as string).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (deals.length && deals.every(readable)) found = deals;
  }
  return found;
}

const ABANDONED_RE = /^\s*\/abandoned\s*$/im;
export const ABANDONED_BODY = ['/abandoned', '', 'Every table was left without a player, so this tournament was given up on.'].join('\n');

/**
 * Was the tournament given up on? A table empties when the last player at it
 * leaves or times out, and when every table has emptied there is nobody to
 * play the boards and nobody to post a result. A browser that was there says
 * so on the tournament page, so the list can stop calling it a tournament in
 * progress at once rather than waiting out the time it would have taken.
 *
 * Anybody who was playing may say it, since whoever is last at a dead table
 * is the one who knows — nobody is in charge of a tournament here. A word
 * from somebody who was not in it is ignored, and a word that turns out to be
 * wrong is undone by the results, which outrank it.
 */
export function parseAbandoned(comments: readonly RawComment[], trusted: Iterable<string>): boolean {
  const may = new Set([...trusted].map((x) => x.trim().toLowerCase()).filter(Boolean));
  return comments.some((c) => may.has((c.user?.login ?? '').toLowerCase()) && ABANDONED_RE.test(c.body ?? ''));
}

export interface RawComment {
  user: { login: string } | null; body: string | null; created_at: string; id?: number;
  /** Given by the repository-wide comment list, which says which issue each is on. */
  issue_url?: string; updated_at?: string;
}

/* ---------------------------------------------------- the comment stream */

/*
 * Who has entered a tournament lives in its comments, and reading them one
 * tournament at a time is a request per tournament, on every refresh, for
 * every player. GitHub will also list the comments of the whole repository,
 * changed since a given moment, in one request. So the page keeps them all,
 * reads them in full once (back STREAM_DAYS, at most STREAM_PAGES pages), and
 * from then on asks only for what has changed since the newest it has — an
 * answer that is usually empty, and the same question for every player who
 * is up to date, so the relay's cache answers most of them.
 *
 * It is checked against the tournament list, which says how many comments
 * each tournament has: where the count differs — a comment deleted, or one
 * newer than the stream has caught — that tournament is read the old way and
 * its comments replaced. So the stream can be late, but never wrong.
 */
export const STREAM_DAYS = 14;
export const STREAM_PAGES = 10;
/** Asked back this far from the newest comment held, and on the minute, so players share the question. */
const STREAM_STEP_MS = 60_000;
/** Before the hands are offered again after a request that failed. */
const RECORDS_AGAIN_MS = 2500;
/** Read in full again this often, whatever else: a cheap guard against anything missed. */
const STREAM_FULL_MS = 6 * 3600 * 1000;
/** Where the stream cannot be read (a relay that does not serve it yet), try again after this. */
const STREAM_RETRY_MS = 10 * 60_000;

interface Stream {
  byIssue: Map<number, Map<number, RawComment>>;
  /** Comments changed at or after this are all held. */
  from: number;
  /** The newest change held, by GitHub's clock. */
  newest: number;
  fullAt: number;
}
/** Per repository, shared by every reader the page makes. */
const streams = new Map<string, Stream>();
const streamOff = new Map<string, number>();
/** For tests: forget every stream. */
export function resetStreams(): void { streams.clear(); streamOff.clear(); }

const issueOf = (c: RawComment): number | null => {
  const m = /\/issues\/(\d+)$/.exec(c.issue_url ?? '');
  return m ? Number(m[1]) : null;
};


/* ------------------------------------------------------------ the relay */

/**
 * Players without a token of their own act through a relay that posts on
 * their behalf with a token of its own. Every comment it posts is signed with
 * a trailer naming the player by a tag that only their browser can produce,
 * and the relay's own account is what makes that trailer worth believing.
 */


/* ---------------------------------------------------------- pair cards */

/**
 * What a pair has agreed: the system they play and whatever they want the
 * table to know. Kept on an issue of its own, one comment per saving, so a
 * pair who play together again find their card waiting. Named by the two
 * players' ids — never their names, which may be shared — sorted, so both
 * partners write and read the same line.
 */
export const PAIRS_LABEL = 'bb-pairs';
export const PAIRS_MARK = '<!-- bridge-pairs -->';
export const PAIR_NOTE_MAX = 240;

export interface PairCard {
  /** 'SAYC' or '2/1'. */
  system: string;
  /** What they play over an opponent's one no-trump, in their own words. */
  vsNt: string;
  note: string;
}

export function pairKey(a: string, b: string): string {
  return [a.trim().toLowerCase(), b.trim().toLowerCase()].sort().join('+');
}

/**
 * The system to show beside a pair who have not agreed one: the first of the
 * alphabetically-first player's choices that the other plays too, and SAYC
 * when they have nothing in common — so that every browser arrives at the
 * same answer without the two of them having to say anything.
 */
export function systemBetween(
  a: { id: string; systems?: SystemPref },
  b: { id: string; systems?: SystemPref },
): string {
  const [first, second] = a.id.trim().toLowerCase() <= b.id.trim().toLowerCase() ? [a, b] : [b, a];
  const mine = (first.systems ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const theirs = (second.systems ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return mine.find((x) => theirs.includes(x)) ?? 'SAYC';
}

/* ----------------------------------------------------------------- chat */

/**
 * The lobby is one issue in the same repository, and each message is a
 * comment on it: the same machinery as a tournament page, so a player
 * without a token writes through the relay and everybody reads from the
 * cache. A marker in the issue body is what the relay checks before it will
 * write there, and a label is how a browser finds it.
 */
export const LOBBY_LABEL = 'bb-lobby';
export const LOBBY_MARK = '<!-- bridge-lobby -->';
/** Messages are short, and only the last few matter. */
export const CHAT_MAX = 150;
export const CHAT_KEEP = 50;
const PIN_MARK = '<!-- pinned -->';

export interface ChatMessage {
  /** The comment's own id, which is what deleting and pinning name. */
  id: number;
  /** Who said it: a GitHub login, or `~tag` for a player writing through the relay. */
  who: string;
  name: string;
  text: string;
  at: string;
  pinned: boolean;
}

export interface Relay { url: string; login: string; key: string; name: string; /** Their Creator Code, if they have given one: "ann@example.com||482915". */ code?: string }

const TRAILER_RE = /\n?<!--\s*player\s+(\{[^\n]*?\})\s*-->\s*$/;

/** The public tag a private key signs as. Must match the relay's own derivation exactly. */
export async function playerTag(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`bridgebreak:${key}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
}

/**
 * Rewrite each comment as coming from whoever it speaks for. A comment the
 * relay posted becomes the player's own, under the id `~tag`, which no GitHub
 * login can collide with. A trailer on anybody else's comment is ignored —
 * the comment stays theirs — since only the relay's account can vouch for it.
 */
export function asActors(comments: readonly RawComment[], relayLogin: string): { comments: RawComment[]; names: Record<string, string> } {
  const names: Record<string, string> = {};
  const relay = relayLogin.trim().toLowerCase();
  const out = comments.map((c) => {
    const body = c.body ?? '';
    const m = TRAILER_RE.exec(body);
    if (!m || !relay || (c.user?.login ?? '').toLowerCase() !== relay) return c;
    let tag = '';
    let name = '';
    try {
      const j = JSON.parse(m[1] as string) as { t?: unknown; n?: unknown };
      tag = String(j.t ?? '');
      name = String(j.n ?? '');
    } catch { return c; }
    if (!/^[0-9a-f]{20}$/.test(tag)) return c;
    const id = `~${tag}`;
    if (name) names[id] = name;
    return { ...c, user: { login: id }, body: body.slice(0, m.index) };
  });
  return { comments: out, names };
}

/** Is this the id of a player who came through the relay, rather than a GitHub login? */
export const isRelayed = (id: string): boolean => id.startsWith('~');

/** Fold the comment stream into the current registration list (each user's latest command wins). */
export function parseRegistrations(comments: readonly RawComment[]): Registration[] {
  const reg = new Map<string, Registration>();
  for (const c of comments) {
    const login = c.user?.login;
    if (!login) continue;
    for (const line of (c.body ?? '').split(/\r?\n/)) {
      const t = line.trim();
      if (/^\/withdraw\b/i.test(t)) { reg.delete(login); continue; }
      const m = /^\/register\b(.*)$/i.exec(t);
      if (!m) continue;
      let rest = (m[1] as string).trim();
      let pairCode: string | undefined;
      let skill: Skill | undefined;
      let systems: SystemPref = '';
      /* `pair:`, `level:` and `sys:` may come in any order after the name. */
      for (;;) {
        const pm = /\bpair:\s*(\S+)\s*$/i.exec(rest);
        if (pm) { pairCode = pm[1]; rest = rest.slice(0, pm.index).trim(); continue; }
        const sm = /\blevel:\s*([A-Za-z][A-Za-z ]*?)\s*$/i.exec(rest);
        const named = sm ? toSkill(sm[1]) : null;
        if (sm && named) { skill = named; rest = rest.slice(0, sm.index).trim(); continue; }
        const ym = /\bsys:\s*(\S+)\s*$/i.exec(rest);
        const pref = ym ? systemPref(ym[1]) : '';
        if (ym && pref) { systems = pref; rest = rest.slice(0, ym.index).trim(); continue; }
        break;
      }
      const prev = reg.get(login);
      reg.set(login, {
        login, name: rest || login, ...(pairCode ? { pairCode } : {}), ...(skill ? { skill } : {}),
        ...(systems ? { systems } : {}),
        at: prev?.at ?? c.created_at,
      });
    }
  }
  return [...reg.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Fold the comment stream into the current "looking for a partner" list and
 * invitation statuses. Commands (each a line of its own, case-insensitive):
 *   /seek-partner <note?>     join (or update your note on) the list
 *   /seek-partner cancel      leave the list
 *   /invite @login <note?>    invite that person to partner with you
 *   /invite-cancel @login     withdraw an invitation you sent, while pending
 *   /accept @login            accept an invitation you received from them
 *   /decline @login           decline an invitation you received from them
 *   /unpair @login            break up an accepted partnership with them
 * The latest command wins for seekers; for an (inviter, invitee) pair, each
 * new /invite starts a fresh pending invitation, superseding any old status.
 */
export function parsePartners(comments: readonly RawComment[]): PartnersData {
  const seekers = new Map<string, PartnerSeeker>();
  const invitations = new Map<string, Invitation>();
  const notes: Record<string, string> = {};
  for (const c of comments) {
    const login = c.user?.login;
    if (!login) continue;
    for (const rawLine of (c.body ?? '').split(/\r?\n/)) {
      const t = rawLine.trim();
      let m: RegExpExecArray | null;
      if ((m = /^\/seek-partner\b(.*)$/i.exec(t))) {
        const rest = (m[1] as string).trim();
        if (/^cancel$/i.test(rest)) seekers.delete(login.toLowerCase());
        else {
          seekers.set(login.toLowerCase(), { login, note: rest || undefined, at: c.created_at });
          if (rest) notes[login.toLowerCase()] = rest;
        }
        continue;
      }
      /* What a player says about themselves, sent as they enter and again
         whenever they change it. With nothing after it, they have cleared it. */
      if ((m = /^\/about\b(.*)$/i.exec(t))) {
        const said = (m[1] as string).trim();
        if (said) notes[login.toLowerCase()] = said; else delete notes[login.toLowerCase()];
        continue;
      }
      // A login never contains '.', ',', ':', ';' or '!', so excluding them from the
      // captured username (rather than trimming afterwards) keeps a trailing mark
      // like "@bob." from either breaking the match or leaking into the note.
      /* Leaving the tournament is leaving its partner list: a player who has
         withdrawn is not there to be asked, and an entry that outlived them
         only wastes somebody's invitation. */
      if (/^\/withdraw\b/i.test(t)) { seekers.delete(login.toLowerCase()); continue; }
      if ((m = /^\/invite\s+@?([^\s.,:;!]+)[.,:;!]*(?:\s+(.*))?$/i.exec(t))) {
        const to = m[1] as string;
        if (to.toLowerCase() === login.toLowerCase()) continue; // can't invite yourself
        const note = (m[2] as string | undefined)?.trim() || undefined;
        invitations.set(`${login.toLowerCase()}->${to.toLowerCase()}`, { from: login, to, note, status: 'pending', at: c.created_at });
        continue;
      }
      if ((m = /^\/invite-cancel\s+@?([^\s.,:;!]+)[.,:;!]*\s*$/i.exec(t))) {
        const key = `${login.toLowerCase()}->${(m[1] as string).toLowerCase()}`;
        const cur = invitations.get(key);
        if (cur && cur.status === 'pending') invitations.set(key, { ...cur, status: 'cancelled', at: c.created_at });
        continue;
      }
      if ((m = /^\/(accept|decline)\s+@?([^\s.,:;!]+)[.,:;!]*\s*$/i.exec(t))) {
        const key = `${(m[2] as string).toLowerCase()}->${login.toLowerCase()}`;
        const cur = invitations.get(key);
        if (cur && cur.status === 'pending') invitations.set(key, { ...cur, status: (m[1] as string).toLowerCase() === 'accept' ? 'accepted' : 'declined', at: c.created_at });
        continue;
      }
      // Either side of an accepted partnership can break it up; the invitation may have
      // been accepted in either direction, so check both keys for the one that's live.
      if ((m = /^\/unpair\s+@?([^\s.,:;!]+)[.,:;!]*\s*$/i.exec(t))) {
        const other = (m[1] as string).toLowerCase();
        const keyA = `${login.toLowerCase()}->${other}`;
        const keyB = `${other}->${login.toLowerCase()}`;
        const key = invitations.get(keyA)?.status === 'accepted' ? keyA : keyB;
        const cur = invitations.get(key);
        if (cur && cur.status === 'accepted') invitations.set(key, { ...cur, status: 'unpaired', at: c.created_at });
        continue;
      }
    }
  }
  /* Somebody who has a partner is no longer looking for one, so an accepted
     invitation takes both of them off the list without either having to say
     so. Breaking the partnership up puts them back, which is what they want:
     they are looking again. */
  for (const inv of invitations.values()) {
    if (inv.status !== 'accepted') continue;
    seekers.delete(inv.from.toLowerCase());
    seekers.delete(inv.to.toLowerCase());
  }
  return {
    seekers: [...seekers.values()].sort((a, b) => a.at.localeCompare(b.at)),
    invitations: [...invitations.values()].sort((a, b) => a.at.localeCompare(b.at)),
    notes,
  };
}

/** A deterministic partner code for a tournament, shared by exactly these two logins once they accept. */
export function inviteCode(issueNumber: number, loginA: string, loginB: string): string {
  const pair = [loginA, loginB].map((s) => s.toLowerCase()).sort().join('-');
  return `inv-${issueNumber}-${pair}`.replace(/[^a-z0-9-]/gi, '');
}

export function parseResults(comments: readonly RawComment[]): TournamentResults | null {
  for (const c of comments) {
    const m = RESULTS_RE.exec(c.body ?? '');
    if (!m) continue;
    try {
      const j = JSON.parse(m[1] as string) as TournamentResults;
      if (j.v === 1 && Array.isArray(j.rankings)) return j;
    } catch { /* keep looking */ }
  }
  return null;
}

/**
 * The hand records, as they go on the page: a sentence for a person reading
 * the issue, and the records themselves in a comment the site reads back.
 */
export function recordsBody(r: HandRecords): string {
  const boards = new Set(r.lines.map((l) => l.b)).size;
  return [
    `### Hand records \u2014 ${boards} board(s), ${r.tables} table(s)`,
    '',
    'Every board of this tournament: the deal, the bidding at each table and what it scored. '
      + 'Open the tournament on the site to read them.',
    '',
    `<!-- bridge-records\n${JSON.stringify(r)}\n-->`,
  ].join('\n');
}

/**
 * The records a tournament's page carries. Later ones win: a tournament may
 * be written down more than once if two browsers finish at the same moment,
 * and both say the same thing.
 */
export function parseRecords(comments: readonly RawComment[]): HandRecords | null {
  let found: HandRecords | null = null;
  for (const c of comments) {
    const m = RECORDS_RE.exec(c.body ?? '');
    if (!m) continue;
    try { found = readRecords(JSON.parse(m[1] as string)) ?? found; } catch { /* keep looking */ }
  }
  return found;
}

/** Whether a tournament has records, without the cost of reading them. */
export const hasRecords = (comments: readonly RawComment[]): boolean =>
  comments.some((c) => (c.body ?? '').includes(RECORDS_MARK));

export function resultsBody(r: TournamentResults): string {
  return [
    `### Final results — ${r.tables} table(s), ${r.boards} board(s)`,
    '',
    ...(r.scoring === 'imps' ? [
      '| Rank | Pair | Dir | IMPs |',
      '|---:|---|:-:|---:|',
      ...r.rankings.map((x) => `| ${x.rank} | ${x.players} | ${x.direction} | ${impsText(x.imps ?? 0)} |`),
    ] : [
      '| Rank | Pair | Dir | Score | MP |',
      '|---:|---|:-:|---:|---:|',
      ...r.rankings.map((x) => `| ${x.rank} | ${x.players} | ${x.direction} | ${x.percent.toFixed(2)}% | ${x.matchpoints}/${x.maxMatchpoints} |`),
    ]),
    '',
    `<!-- bridge-results\n${JSON.stringify(r)}\n-->`,
  ].join('\n');
}

/**
 * How long a tournament could plausibly still be running: a generous ten
 * minutes a board, plus an hour for a late start and slow play. Past that with
 * no results posted, nobody finished it.
 */
export function playingWindowMs(meta: TournamentMeta): number {
  const boards = Math.max(1, meta.rounds * meta.boardsPerRound);
  /* Ten minutes a board is already generous, and half an hour on top covers a
     slow table. Past that, a tournament with no result posted was left
     unfinished: everybody closed their page, and with no server there is
     nobody to carry it on. */
  return boards * 10 * 60 * 1000 + 30 * 60 * 1000;
}

/** How many hundreds of tournaments a list will hold. */
const LIST_PAGES = 4;
/** And at most this many more of open ones older than those, which is far more than a tidy list has. */
const OLDER_PAGES = 20;

/** How many tournaments are read at a time once the list is up. */
const READ_AT_ONCE = 6;

/**
 * How far ahead of a tournament its entry list is read. Far enough that a
 * player sees the numbers for the games they might enter today or tomorrow,
 * near enough that a week of hourly tournaments is not fetched in full every
 * time anybody opens the page. Opening a tournament always reads it.
 */
export const READ_AHEAD_MS = 2 * 24 * 3600 * 1000;

/** And how long after one, so a game being played shows who is at it. */
export const READ_BEHIND_MS = 6 * 3600 * 1000;

/** Whether a tournament's comments can still change what the list shows of it. */
export function worthReading(meta: TournamentMeta, now: number): boolean {
  const start = Date.parse(meta.startUtc);
  return now >= start - READ_AHEAD_MS && now <= start + playingWindowMs(meta) + READ_BEHIND_MS;
}

/** How many finished tournaments are read for their numbers, newest first. */
export const READ_PAST = 12;

/** How long a played-out tournament stays on the list before it is dropped. */
export const KEEP_FINISHED_MS = 7 * 24 * 3600 * 1000;

/** How long a cancelled or abandoned tournament stays on the list, so players can see what became of it. */
export const KEEP_CANCELLED_MS = 24 * 3600 * 1000;

/* ------------------------------------------------------- automatic start */

/**
 * Players enough to fill two tables between them. A tournament short of this
 * is not called off — robots make up the numbers — but entries stay open a
 * little longer first, to give the people who are coming time to arrive.
 */
export const MIN_PLAYERS = 8;
/** Fewest tables a field is dealt into, so every board is played twice and there is something to compare. */
export const MIN_TABLES = 2;
/** How long past the start time to wait for a full two tables of people. */
export const MIN_WAIT_MS = 60 * 1000;
/** What that wait was before each time it was shortened; see `rulesAt`. */
const MIN_WAIT_WAS = 5 * 60 * 1000;
const MIN_WAIT_TWO = 2 * 60 * 1000;
/** Short of a full field, entries stay open this much longer, again each time somebody joins. */
export const EXTEND_MS = 60 * 1000;
export const MAX_EXTENSIONS = 3;
/** What it was before the wait was shortened; see `rulesAt`. */
const MAX_EXTENSIONS_WAS = 5;
/**
 * A comment can take a few seconds to show up for everyone. Nobody acts on a
 * decision until it has been this long past its moment, so every browser has
 * seen the same comments by the time it does. Fifteen seconds: a player's
 * entry posted through the relay clears its cache as it is written, so the
 * rest see it on their next read; half a minute made the start feel stuck.
 */
export const SETTLE_MS = 15 * 1000;

/**
 * When robots began making up the numbers instead of a short field being
 * called off.
 *
 * Nothing about a start is written down: every browser works it out from the
 * comments, every time it looks. So changing the rule changes the past as
 * well as the future — tournaments that were called off for want of players
 * came back to life, hours late, and tried to seat whoever was still
 * registered. A tournament is judged by the rule in force when it was due to
 * start, which leaves what already happened as it was.
 */
export const ROBOT_FILL_FROM = Date.parse('2026-11-14T15:45:00Z');

/** When the extensions were cut from five to three; see `rulesAt`. */
export const SHORTER_WAIT_FROM = Date.parse('2026-11-14T17:10:00Z');

/** When the wait for a full field was cut from five minutes to two. */
export const SHORTER_GATHER_FROM = Date.parse('2026-11-15T20:15:00Z');

/** When it was cut again, from two minutes to one. */
export const SHORTEST_GATHER_FROM = Date.parse('2026-12-09T22:15:00Z');

/**
 * When the extra minutes went: from here a tournament starts on time, or at
 * the end of its one-minute wait for a full two tables, and does not hold
 * entries open longer for newcomers. Robots fill whatever seats are left.
 */
export const NO_EXTENSIONS_FROM = Date.parse('2026-12-10T11:45:00Z');

/**
 * When the last minute went too: from here entries close at the start time
 * whatever the field, and robots fill every seat nobody took. The one-minute
 * wait for a second table of people kept a lone player waiting, with a voice
 * counting it down, for players who in practice did not come.
 */
export const NO_WAIT_FROM = Date.parse('2026-12-11T21:45:00Z');

/**
 * The rules a tournament is judged by: those in force when it was due to
 * start. Nothing about a start is written down — every browser works it out
 * from the comments, every time it looks — so a rule changed today would
 * otherwise rewrite what happened yesterday.
 */
export function rulesAt(startUtc: number): { fewest: number; extensions: number; wait: number; extend: boolean } {
  return {
    extend: startUtc < NO_EXTENSIONS_FROM,
    fewest: startUtc >= ROBOT_FILL_FROM ? 1 : MIN_PLAYERS,
    extensions: startUtc >= SHORTER_WAIT_FROM ? MAX_EXTENSIONS : MAX_EXTENSIONS_WAS,
    wait: startUtc >= NO_WAIT_FROM ? 0
      : startUtc >= SHORTEST_GATHER_FROM ? MIN_WAIT_MS
      : startUtc >= SHORTER_GATHER_FROM ? MIN_WAIT_TWO : MIN_WAIT_WAS,
  };
}

/**
 * Where a tournament's start stands.
 *  - wait: entries are open; nothing can be decided before `until`.
 *  - start: entries closed at `at`; whoever was registered then plays.
 *  - cancel: at `at` nobody had registered at all.
 */
export type StartPlan =
  | { kind: 'wait'; until: number; extensions: number }
  | { kind: 'start'; at: number }
  | { kind: 'cancel'; at: number };

/**
 * Work out the start from the registration comments alone, the same way in
 * every browser, so there is nobody who has to press a button:
 *
 *  1. Full at the start time: it starts then.
 *  2. Short of two whole tables of people: wait a couple of minutes for them.
 *     If they come, carry on at 3. If they do not, it starts anyway with
 *     whoever is there and robots in the empty seats — nobody who turned up
 *     is sent away. Only an empty entry list is called off.
 *  3. Otherwise, short of full and with a table that would need robots to
 *     fill it: entries stay open one more minute. If anybody registers in
 *     that minute, another minute, up to three times. Whenever the players
 *     registered fill whole tables of four, the waiting ends at once — there
 *     is nobody left to wait for.
 *
 * Tournaments due from NO_EXTENSIONS_FROM skip 3: with two tables of people
 * at the start time they start then, and the wait in 2 is the only one.
 *
 * Times are GitHub's own comment times, not anybody's clock, so all agree.
 */
export function planStart(meta: TournamentMeta, comments: readonly RawComment[], now: number): StartPlan {
  const T0 = Date.parse(meta.startUtc);
  const cap = meta.capacity;
  const sorted = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const times = [...new Set(sorted.map((c) => Date.parse(c.created_at)))];
  const regsAt = (t: number): Registration[] => parseRegistrations(sorted.filter((c) => Date.parse(c.created_at) <= t));
  const count = (t: number): number => regsAt(t).length;
  /** The first comment in (from, to] after which `ok` holds. */
  const firstIn = (from: number, to: number, ok: (n: number) => boolean): number | null =>
    times.find((t) => t > from && t <= to && ok(count(t))) ?? null;
  const settled = (plan: StartPlan & { at: number }): StartPlan =>
    now >= plan.at + SETTLE_MS ? plan : { kind: 'wait', until: plan.at, extensions: 0 };

  /*
   * Nothing is gained by waiting once every table is full: the extra minutes
   * exist only to find the players who would otherwise leave a table short
   * and have robots make up the numbers.
   */
  const ready = (n: number): boolean => n >= cap || (n >= MIN_PLAYERS && n % 4 === 0);
  const { fewest, extensions, wait, extend } = rulesAt(T0);

  if (now < T0) return { kind: 'wait', until: T0, extensions: 0 };
  if (ready(count(T0))) return settled({ kind: 'start', at: T0 });

  if (!extend) {
    /* Two tables of people at the start time: it starts then, robots making
       up any table short. Fewer: entries stay open for the one-minute wait,
       ending early if the tables come out even, then it starts with whoever
       is there. Nobody is waited for beyond that. From NO_WAIT_FROM there is
       no wait at all: the close is the start time for every field. */
    const close = count(T0) >= MIN_PLAYERS ? T0 : T0 + wait;
    const done = firstIn(T0, close, ready);
    if (done !== null) return settled({ kind: 'start', at: done });
    if (now < close) return { kind: 'wait', until: close, extensions: 0 };
    return settled(count(close) >= fewest ? { kind: 'start', at: close } : { kind: 'cancel', at: close });
  }

  let from = T0;
  if (count(T0) < MIN_PLAYERS) {
    const reached = firstIn(T0, T0 + wait, (n) => n >= MIN_PLAYERS);
    if (reached === null) {
      const close = T0 + wait;
      /* The wait is up and they did not come. Whoever did is played with,
         robots filling the seats nobody took. */
      return now < close ? { kind: 'wait', until: close, extensions: 0 }
        : settled(count(close) >= fewest ? { kind: 'start', at: close } : { kind: 'cancel', at: close });
    }
    if (ready(count(reached))) return settled({ kind: 'start', at: reached });
    from = reached;
  }

  for (let ext = 0; ; ext++) {
    const to = from + EXTEND_MS;
    /* Filling the last table ends the wait, as does filling the tournament. */
    const done = firstIn(from, to, ready);
    if (done !== null) return settled({ kind: 'start', at: done });
    if (now < to) return { kind: 'wait', until: to, extensions: ext };
    const before = new Set(regsAt(from).map((r) => r.login));
    const joined = regsAt(to).some((r) => !before.has(r.login));
    if (joined && ext < extensions) { from = to; continue; }
    /* Withdrawals in the meantime can leave it short, which robots cover;
       only an empty list is nothing to play. */
    return settled(count(to) >= fewest ? { kind: 'start', at: to } : { kind: 'cancel', at: to });
  }
}

/* ---------------------------------------------------- repeating series */

/** Which series a tournament belongs to: the number of the first one. */
export const seriesOf = (meta: TournamentMeta, number: number): number => meta.seriesId ?? number;

/** Who directs a tournament: whoever made its page, or, where the owner's account made it for them, whoever it says. */
export const creatorOf = (author: string, meta: TournamentMeta, owner: string): string =>
  (author.toLowerCase() === owner.toLowerCase() && meta.by ? meta.by : author);

const STOP_RE = /^\s*\/stop-repeating\s*$/im;
/** A director whose tournament's page belongs to the owner's account cannot change it, so they say it there. */
export const saidStop = (comments: readonly RawComment[], director: string): boolean =>
  comments.some((c) => !!director && (c.user?.login ?? '').toLowerCase() === director.toLowerCase() && STOP_RE.test(c.body ?? ''));

/** The same tournament, held no more after this. */
export function withoutRepeat(meta: TournamentMeta): TournamentMeta {
  const { repeat: _r, every: _e, from: _f, to: _t, days: _d, ...rest } = meta;
  return rest;
}

/** The next tournament of the series: the same in every way but the date. */
export function nextInSeries(meta: TournamentMeta, number: number, now: number): TournamentMeta {
  return { ...meta, ...nextTime(meta, now), seriesId: seriesOf(meta, number) };
}

/**
 * Repeating tournaments whose latest occurrence has begun and has no successor
 * yet. A series stops when its latest is closed as not planned, or no longer
 * marked as repeating.
 */
/**
 * Whether two tournaments are, to their director, the same one: made in one
 * go (every hour and day of it), or a later week of either. Those made before
 * a batch was recorded are told by who made them, their name and their zone.
 */
export function sameTournament(a: SeriesEntry, b: SeriesEntry): boolean {
  if (a.number === b.number || seriesOf(a.meta, a.number) === seriesOf(b.meta, b.number)) return true;
  if (a.meta.batch || b.meta.batch) return a.meta.batch === b.meta.batch;
  return a.by.toLowerCase() === b.by.toLowerCase() && a.meta.name === b.meta.name && a.meta.timeZone === b.meta.timeZone;
}

/**
 * How far deleting a tournament has got: first every time of it is checked for
 * entries, then those already held are told not to repeat, then they go. With
 * how many each has left.
 */
export type DeleteProgress = (step: 'check' | 'stop' | 'delete', left: number) => void;

export interface SeriesEntry { number: number; meta: TournamentMeta; by: string }

/** How long after its start a tournament stays on GitHub before the Saturday tidy-up deletes it. */
export const CLEAN_AFTER_MS = 14 * 24 * 3600 * 1000;

/**
 * Which tournaments the Saturday tidy-up deletes from GitHub: every one that
 * started more than two weeks ago, whatever became of it, and every one called
 * off (closed as not planned) once its day is over. Never the latest week of a
 * tournament that still repeats: next week's is made from it, and without it
 * the series would stop. Anything that is not a tournament is not looked at.
 */
export function staleTournaments(
  found: readonly { issue: { number: number; state: string; state_reason?: string | null }; meta: TournamentMeta }[],
  now: number,
): number[] {
  const latest = new Map<number, number>();
  for (const f of found) {
    const k = seriesOf(f.meta, f.issue.number);
    const cur = found.find((x) => x.issue.number === latest.get(k));
    if (!cur || f.meta.startUtc > cur.meta.startUtc) latest.set(k, f.issue.number);
  }
  const keep = new Set<number>();
  for (const n of latest.values()) {
    const f = found.find((x) => x.issue.number === n)!;
    const stopped = f.issue.state === 'closed' && f.issue.state_reason !== 'completed';
    if (f.meta.repeat && !stopped) keep.add(n);
  }
  return found.filter((f) => {
    if (keep.has(f.issue.number)) return false;
    const since = now - Date.parse(f.meta.startUtc);
    const calledOff = f.issue.state === 'closed' && f.issue.state_reason !== 'completed';
    return since > CLEAN_AFTER_MS || (calledOff && since > playingWindowMs(f.meta) + KEEP_CANCELLED_MS);
  }).map((f) => f.issue.number);
}

/** A tournament somebody has entered is not deleted. */
export class EntrantsError extends Error {
  constructor(readonly count: number) {
    super(`A tournament with registered players cannot be deleted. ${count === 1 ? 'One player has' : `${count} players have`} entered this one.`);
  }
}

export function seriesDue(found: readonly { issue: { number: number; state: string; state_reason?: string | null }; meta: TournamentMeta }[], now: number): number[] {
  const latest = new Map<number, (typeof found)[number]>();
  for (const f of found) {
    const key = seriesOf(f.meta, f.issue.number);
    const cur = latest.get(key);
    if (!cur || f.meta.startUtc > cur.meta.startUtc) latest.set(key, f);
  }
  return [...latest.values()]
    .filter((f) => !!f.meta.repeat && now >= Date.parse(f.meta.startUtc)
      && !(f.issue.state === 'closed' && f.issue.state_reason !== 'completed'))
    .map((f) => f.issue.number);
}

/** Same deals in every browser, and nobody's to choose. */
export async function seedFor(issue: { number: number; node_id?: string }, at: number, field: readonly Registration[]): Promise<string> {
  const text = `bridgebreak-start:${issue.node_id ?? issue.number}:${at}:${field.map((r) => r.login).join(',')}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

/**
 * The order of the list: whatever is still to come first, the soonest at the
 * top, so a player's next game is the first thing they see. What is over
 * comes below it, most recent first, since nobody is waiting on those.
 */
export function byStart(a: Listing, b: Listing): number {
  const over = (l: Listing): number => (l.status === 'upcoming' || l.status === 'starting' || l.status === 'in progress' ? 0 : 1);
  if (over(a) !== over(b)) return over(a) - over(b);
  const d = Date.parse(a.meta.startUtc) - Date.parse(b.meta.startUtc);
  return over(a) ? -d : d;
}

/**
 * What belongs on the tournament list. One that was abandoned is of no use to
 * anybody and goes at once; one that was played stays a week so the results
 * can be read, then goes too. Nothing is deleted on GitHub: the issue is still
 * there to be opened directly, this only decides what the list shows.
 */
export function visibleInList(l: { status: Status; meta: TournamentMeta }, now: number): boolean {
  /* Abandoned ones stay a day, so the players who were in it can see why it
     never finished, rather than finding it gone. */
  if (l.status === 'abandoned') return now - Date.parse(l.meta.startUtc) < playingWindowMs(l.meta) + KEEP_CANCELLED_MS;
  if (l.status === 'finished') return now - Date.parse(l.meta.startUtc) < KEEP_FINISHED_MS;
  /* One that comes round within the hour and nobody entered has nothing to say to anybody: the next is already up. */
  if (l.status === 'cancelled' && l.meta.repeat === 'minutes') return false;
  if (l.status === 'cancelled') return now - Date.parse(l.meta.startUtc) < KEEP_CANCELLED_MS;
  return true;
}

export function deriveStatus(
  meta: TournamentMeta, issue: { state: string; state_reason?: string | null }, results: TournamentResults | null, now: number,
  entry: { started: boolean; plan: StartPlan | null; abandoned?: boolean } = { started: false, plan: null },
): Status {
  if (results) return 'finished';
  if (issue.state === 'closed') return issue.state_reason === 'completed' ? 'finished' : 'cancelled';
  const start = Date.parse(meta.startUtc);
  if (now < start) return 'upcoming';
  /* It began, but no result was ever posted: it ran out of players or was
     abandoned part-way. Either way it is not still in progress. */
  /* Called off for want of players: that is what it was, however long ago. */
  if (entry.plan?.kind === 'cancel') return 'cancelled';
  /* Somebody who was there says it was given up on, which settles it. */
  if (entry.abandoned) return 'abandoned';
  const over = now >= start + playingWindowMs(meta);
  if (entry.plan?.kind === 'wait' && !over) return 'starting';
  /* It began and no result was ever posted: it was left unfinished. */
  if (over) return 'abandoned';
  return 'in progress';
}

/* -------------------------------------------------------------------- API */

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; cache?: RequestCache }) => Promise<{
  ok: boolean; status: number; json(): Promise<unknown>; text?(): Promise<string>; headers: { get(name: string): string | null };
}>;

interface RawIssue {
  number: number; title: string; body: string | null; html_url: string; state: string; state_reason?: string | null;
  comments: number; user: { login: string } | null; pull_request?: unknown; created_at?: string;
  /** Needed to delete the issue, which only the GraphQL API can do. */
  node_id?: string;
}

/** How long a tournament just put up is shown on its maker's word, before the list has it. */
const FRESH_MS = 90_000;

export class GitHubError extends Error {
  constructor(message: string, readonly status: number, readonly resetAt: Date | null = null) { super(message); }
  /** Nothing is wrong except that we have asked too often. */
  get rateLimited(): boolean { return this.resetAt !== null; }
}

/**
 * What to tell somebody whose token the repository will not accept. It is the
 * commonest way to be shut out of a list that is otherwise open to everybody,
 * and the remedy is on GitHub rather than here.
 */
export const TOKEN_REFUSED = 'Your GitHub token does not reach this tournament list. '
  + 'A fine-grained token only works on the repositories it was made for: on GitHub, under '
  + 'Developer settings \u2192 Personal access tokens, give it this repository under '
  + '"Repository access" and Issues: Read and write. Clearing the token in Settings also works '
  + '\u2014 reading needs none, and the relay registers you.';

/** 'in 12 minutes', for telling somebody when the list will answer again. */
function inWords(until: Date): string {
  const mins = Math.max(1, Math.round((until.getTime() - Date.now()) / 60000));
  if (mins < 60) return `in ${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.round(mins / 60);
  return `in about ${hours} hour${hours === 1 ? '' : 's'}`;
}

export class Directory {
  readonly repo: Repo;
  constructor(
    repo: string | Repo,
    private token: string | null = null,
    private fetcher: FetchLike = (u, i) => fetch(u, i),
    private relay: Relay | null = null,
  ) {
    this.repo = typeof repo === 'string' ? parseRepo(repo) : repo;
  }

  /**
   * True once GitHub has refused this token for this repository. A token is
   * only as wide as the list of repositories it was made for, and one made
   * for somebody's own repositories cannot so much as read this one.
   */
  get tokenRefused(): boolean { return this.refusedToken; }
  set tokenRefused(v: boolean) {
    const news = v && !this.refusedToken;
    this.refusedToken = v;
    if (news) this.onTokenRefused?.();
  }
  private refusedToken = false;
  /**
   * Told the first time this token is refused, by a read or by a write. A
   * token that can read a public repository but not write to it is only
   * found out when it writes, and whoever made this reader for one action
   * needs to hear about it as much as the list does.
   */
  onTokenRefused?: () => void;

  /** Can write anything — create, start, publish. Only a token can. */
  get canWrite(): boolean { return !!this.token && !this.tokenRefused; }
  /** Can do what a player does — register, withdraw, find a partner. A token or the relay. */
  get canAct(): boolean { return (!!this.token && !this.tokenRefused) || !!this.relay; }
  /**
   * A token of one's own is used for everything; otherwise the relay, where
   * there is one. A token the repository has refused counts as no token: it
   * used to send reads straight to GitHub as a stranger, past the relay, where
   * a whole connection shares sixty requests an hour and one look at a long
   * list spends a third of them.
   */
  private get viaRelay(): boolean { return (!this.token || this.tokenRefused) && !!this.relay; }
  get slug(): string { return `${this.repo.owner}/${this.repo.repo}`; }
  private api(path: string): string {
    const base = this.viaRelay ? (this.relay as Relay).url.replace(/\/+$/, '') : 'https://api.github.com';
    return `${base}/repos/${this.repo.owner}/${this.repo.repo}${path}`;
  }
  roomId(number: number): string { return `${this.slug}#${number}`; }

  private async req<T>(url: string, method = 'GET', body?: unknown, bare = false): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    /* Once the repository has refused this token there is nothing to gain by
       offering it again, and a refusal costs a whole extra round trip; the
       token is still sent to GitHub's own /user, which every token reaches. */
    const hold = bare || (this.tokenRefused && url.includes('/repos/'));
    if (this.token && !hold) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    // GitHub's API responses are often cacheable for ~60s; without this, a refresh
    // run right after a write (e.g. registering) can be served a stale listing
    // straight from the browser's HTTP cache instead of hitting the network.
    const res = await this.fetcher(url, { method, headers, cache: 'no-store', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (!res.ok) {
      const limited = res.status === 403 || res.status === 429 ? res.headers.get('x-ratelimit-remaining') === '0' : false;
      const stamp = Number(res.headers.get('x-ratelimit-reset'));
      /* When the count starts again, so the player is told rather than left
         to guess. A missing header means we simply do not know. */
      const resetAt = limited && Number.isFinite(stamp) && stamp > 0 ? new Date(stamp * 1000) : null;
      let detail = '';
      try {
        const j = (await res.json()) as { message?: string; error?: string };
        detail = String(j.message ?? j.error ?? '');
      } catch { /* no body */ }
      /*
       * A token that does not cover this repository is refused even for a
       * read that anybody could have made without one: a fine-grained token
       * is a list of repositories, and a repository not on it is invisible
       * rather than public. So the token is dropped and the question asked
       * again as a stranger, which is how a player with no token reads the
       * list in the first place.
       */
      const refused = (res.status === 403 || res.status === 401) && !limited
        && (method === 'GET' || /not accessible by personal access token/i.test(detail));
      if (bare !== true && this.token && method === 'GET' && refused) {
        this.tokenRefused = true;
        /* Asked again without the token: through the relay where there is one. */
        const gh = 'https://api.github.com/repos/';
        const again = this.relay && url.startsWith(gh) ? `${this.relay.url.replace(/\/+$/, '')}/repos/${url.slice(gh.length)}` : url;
        return this.req<T>(again, method, body, true);
      }
      /* These reach the player as-is, so they say what to do rather than
         naming the service the tournament list happens to be kept on. */
      throw new GitHubError(
        limited ? `The tournament list has been asked for too often from this network${resetAt ? ` — it will answer again ${inWords(resetAt)}` : ''}. `
          + 'Without a token everyone sharing your connection shares one small allowance; adding your own in Settings raises it a long way.'
          : refused ? TOKEN_REFUSED
          : res.status === 404 ? `Tournament list not found (${this.slug}). Check the name in Settings, and that the list is public.`
          : `Could not reach the tournament list (error ${res.status})${detail ? `: ${detail}` : ''}`,
        res.status, resetAt,
      );
    }
    /* Not everything answers with something: deleting a comment replies 204
       and no body at all, and asking that for JSON is an error of our own. */
    if (res.status === 204) return undefined as T;
    if (!res.text) return (await res.json()) as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** GitHub login of the token owner. */
  async whoAmI(): Promise<string> {
    if (!this.token) throw new Error('No GitHub token set');
    return (await this.req<{ login: string }>('https://api.github.com/user')).login;
  }

  private async comments(number: number): Promise<RawComment[]> {
    const all: RawComment[] = [];
    for (let page = 1; page <= 5; page++) {
      const batch = await this.req<RawComment[]>(this.api(`/issues/${number}/comments?per_page=100&page=${page}`));
      all.push(...batch);
      if (batch.length < 100) break;
    }
    return all;
  }

  private async toListing(issue: RawIssue, meta: TournamentMeta, now: number, read = true, given?: RawComment[]): Promise<Listing> {
    const author = issue.user?.login ?? '';
    const director = creatorOf(author, meta, this.repo.owner);
    let registrations: Registration[] | null = [];
    let results: TournamentResults | null = null;
    let partners: PartnersData | null = { seekers: [], invitations: [], notes: {} };
    let pinned: PinnedStart | null = null;
    let boards: string[] | null = null;
    let abandoned = false;
    let records = false;
    let readError: string | undefined;
    let names: Record<string, string> = {};
    let cs: RawComment[] = [];
    let readable = true;
    /*
     * Who has entered, who is looking for a partner and what the result was
     * all live in the tournament's comments, which is a request each. A list
     * of a few is nothing; a list of a few hundred, asked again every minute
     * by every player, is more than the relay's allowance of GitHub will
     * bear. So they are read for the tournaments where the answer can still
     * change something — about to start, being played, lately finished — and
     * the rest are shown from the issue alone, with their numbers filled in
     * as their turn comes round. Opening one always reads it.
     */
    const skimmed = issue.comments > 0 && !read;
    if (skimmed) { registrations = null; partners = null; readable = false; }
    else if (issue.comments > 0) {
      try {
        const read = asActors(given ?? await this.comments(issue.number), this.relay?.login ?? '');
        cs = read.comments;
        names = read.names;
        registrations = entrants(parseRegistrations(cs), meta);
        // Only the director or a registered player can publish results.
        const trusted = new Set([author, director, ...registrations.map((r) => r.login)]);
        results = parseResults(cs.filter((c) => trusted.has(c.user?.login ?? '')));
        partners = parsePartners(cs);
        pinned = parseStart(cs, director);
        boards = parseBoards(cs, director);
        if (meta.repeat && director !== author && saidStop(cs, director)) meta = withoutRepeat(meta);
        abandoned = parseAbandoned(cs, trusted);
        records = hasRecords(cs);
      } catch (e) {
        registrations = null; partners = null; readable = false;
        readError = (e as Error).message || 'The entry list could not be read.';
      }
    }
    /* A director's /start, from before starts were automatic, still counts. */
    const plan = readable && !pinned && !results ? planStart(meta, cs, now) : null;
    let field: Registration[] | undefined;
    if (plan?.kind === 'start') {
      field = entrants(parseRegistrations(cs.filter((c) => Date.parse(c.created_at) <= plan.at)), meta);
      pinned = { seed: await seedFor(issue, plan.at, field), at: new Date(plan.at).toISOString() };
    } else if (pinned) {
      const at = pinned.at;
      field = entrants(parseRegistrations(cs.filter((c) => c.created_at <= at)), meta);
    }
    return {
      number: issue.number, url: issue.html_url, meta, initiatorLogin: director, ...(director !== author ? { author } : {}),
      status: deriveStatus(meta, issue, results, now, { started: !!pinned, plan, abandoned }),
      registrations, results, partners, roomId: this.roomId(issue.number),
      pinned, names, plan, ...(field ? { field } : {}), ...(boards ? { boards } : {}), ...(records ? { records } : {}),
      ...(issue.state === 'open' && !results && plan?.kind === 'cancel' ? { noPlayers: true } : {}),
      ...(skimmed ? { skimmed: true } : {}),
      ...(readError ? { readError } : {}),
      ...(issue.node_id ? { nodeId: issue.node_id } : {}),
    };
  }

  /**
   * Bring the comment stream up to date. Null where it cannot be read, and
   * the list then reads tournament by tournament as it always did.
   */
  private async syncStream(now: number): Promise<Stream | null> {
    const key = this.slug.toLowerCase();
    if ((streamOff.get(key) ?? 0) > now) return null;
    let s = streams.get(key);
    const full = !s || now - s.fullAt > STREAM_FULL_MS;
    /* On the hour for the full read, on the minute after: the same question from every player. */
    const since = full ? Math.floor((now - STREAM_DAYS * 24 * 3600 * 1000) / 3600_000) * 3600_000
      : Math.floor(((s as Stream).newest - STREAM_STEP_MS) / STREAM_STEP_MS) * STREAM_STEP_MS;
    const got: RawComment[] = [];
    let capped = true;
    try {
      for (let page = 1; page <= STREAM_PAGES; page++) {
        const q = `/issues/comments?sort=updated&direction=desc&since=${new Date(since).toISOString().replace('.000Z', 'Z')}&per_page=100${page === 1 ? '' : `&page=${page}`}`;
        const batch = await this.req<RawComment[]>(this.api(q));
        got.push(...batch);
        if (batch.length < 100) { capped = false; break; }
      }
    } catch {
      streamOff.set(key, now + STREAM_RETRY_MS);
      return null;
    }
    if (capped && !full) { streams.delete(key); return this.syncStream(now); }
    if (full) {
      /* Where the pages ran out before the start, what is held begins with the oldest one read. */
      const oldest = Math.min(...got.map((c) => Date.parse(c.updated_at ?? c.created_at)));
      s = { byIssue: new Map(), from: capped && got.length ? oldest : since, newest: since, fullAt: now };
      streams.set(key, s);
    }
    const st = s as Stream;
    for (const c of got) {
      const n = issueOf(c);
      if (n === null || c.id === undefined) continue;
      let m = st.byIssue.get(n);
      if (!m) st.byIssue.set(n, m = new Map());
      m.set(c.id, c);
      const t = Date.parse(c.updated_at ?? c.created_at);
      if (t > st.newest) st.newest = t;
    }
    return st;
  }

  /** A tournament's comments from the stream, in the order they were made — if the stream has them all. */
  private fromStream(st: Stream | null, issue: RawIssue & { created_at?: string }): RawComment[] | null {
    if (!st || !issue.created_at || Date.parse(issue.created_at) < st.from) return null;
    const m = st.byIssue.get(issue.number);
    const held = m ? [...m.values()] : [];
    if (held.length !== issue.comments) return null;
    return held.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  }

  /** Read one tournament's comments the old way, and put them in the stream in place of what it held. */
  private async readInto(st: Stream | null, number: number): Promise<RawComment[]> {
    const cs = await this.comments(number);
    if (st) st.byIssue.set(number, new Map(cs.filter((c) => c.id !== undefined).map((c) => [c.id as number, c])));
    return cs;
  }

  /**
   * Every open tournament made before the newest few hundred. What is coming
   * up must be on the list however many have been made since: one left out
   * would not only be missing, its next time would never be made. Oldest
   * first, so that it ends where the pages already read begin.
   */
  private async olderOpen(read: readonly RawIssue[]): Promise<RawIssue[]> {
    const have = new Set(read.map((x) => x.number));
    const from = Math.min(...have);
    const out: RawIssue[] = [];
    for (let page = 1; page <= OLDER_PAGES; page++) {
      const batch = await this.req<RawIssue[]>(this.api(`/issues?state=open&per_page=100&sort=created&direction=asc&page=${page}`));
      out.push(...batch.filter((x) => x.number < from && !have.has(x.number)));
      if (batch.length < 100 || batch.some((x) => x.number >= from)) break;
    }
    return out;
  }

  /** All tournaments in the repository, soonest upcoming first, then past ones newest first. */
  async list(now: number = Date.now(), onPartial?: (listings: Listing[]) => void): Promise<Listing[]> {
    /* A club that runs something every hour has hundreds of these, so the
       list is read a page at a time until it runs out or reaches the most a
       list is worth showing. */
    const issues: RawIssue[] = [];
    let older = true;
    for (let page = 1; page <= LIST_PAGES; page++) {
      /* The first page is asked for without a page number, which is the
         address the relay empties from its cache when somebody registers.
         Asking for the same page by another name would be served the list as
         it stood before they did. */
      const q = `/issues?state=all&per_page=100&sort=created&direction=desc${page === 1 ? '' : `&page=${page}`}`;
      const batch = await this.req<RawIssue[]>(this.api(q));
      issues.push(...batch);
      if (batch.length < 100) { older = false; break; }
    }
    if (older) issues.push(...await this.olderOpen(issues));
    this.addFresh(issues, now);
    const found: { issue: RawIssue; meta: TournamentMeta }[] = [];
    for (const issue of issues) {
      if (issue.pull_request) continue;
      const meta = parseMeta(issue.body);
      if (meta) found.push({ issue, meta });
    }
    /* Two visitors may have asked for next week's at the same moment: the first one counts. */
    const seen = new Set<string>();
    const unique = [...found].sort((a, b) => a.issue.number - b.issue.number).filter(({ issue, meta }) => {
      const k = `${seriesOf(meta, issue.number)}@${meta.startUtc}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    /* Kept here as well: the page may see to these while the entries are still
       being read, and none of them may be swept away meanwhile. */
    const due = seriesDue(unique, now);
    this.due = due;
    this.dueFrom = new Map(unique.filter((u) => due.includes(u.issue.number)).map((u) => [u.issue.number, u.issue]));
    this.series = unique.map(({ issue, meta }) => ({ number: issue.number, meta, by: creatorOf(issue.user?.login ?? '', meta, this.repo.owner) }));
    /*
     * The list first, then the numbers on it. Everything here can be read
     * from the issues alone — name, time, format, whether it is over — and
     * that is the page a player is waiting for. Who has entered lives in the
     * comments, a request per tournament, so those are fetched afterwards and
     * only for the games near enough to matter, a few at a time, with the
     * list redrawn as they come in.
     */
    const out = await Promise.all(unique.map(({ issue, meta }) => this.toListing(issue, meta, now, false)));
    this.pages = issues;
    this.promised = await this.promise(unique, due, now);
    /*
     * One that has begun is told apart from one called off or given up on only
     * by its comments, so until they are read here it is shown as it was last
     * known, and not at all if it never was: otherwise every read of the list
     * put a dead tournament up as running for a moment.
     */
    const settled = (l: Listing, k: number): Listing[] => {
      const { issue, meta } = unique[k]!;
      if (!l.skimmed || issue.state !== 'open' || Date.parse(meta.startUtc) > now) return [l];
      const was = Directory.known.get(this.freshKey(l.number));
      if (!was || was.startUtc !== meta.startUtc) return [];
      return was.status === 'upcoming' ? (was.players ? [l] : []) : [{ ...l, status: was.status }];
    };
    const show = (): void => onPartial?.(out.flatMap(settled).filter((l) => visibleInList(l, now)).sort(byStart));
    show();
    /*
     * The ones near enough to matter, and the last few that are over: a
     * tournament that has been played shows how many played it, which is in
     * its comments like everything else. Only a dozen of those, newest
     * first, so a repository with a tournament every hour does not turn its
     * history into hundreds of requests.
     */
    const over = unique
      .filter((u) => u.issue.comments > 0 && !worthReading(u.meta, now) && u.issue.state === 'closed')
      .sort((a, b) => b.meta.startUtc.localeCompare(a.meta.startUtc))
      .slice(0, READ_PAST);
    const wanted = new Set([...over.map((u) => u.issue.number)]);
    /*
     * First whatever the stream holds in full, which costs nothing more: every
     * tournament still to be played, however far off, and the recent past.
     * Then, the old way, those it does not — but only those near enough to
     * matter, as before.
     */
    /* Nothing to read where nobody has written anything. */
    const st = unique.some((u) => u.issue.comments > 0) ? await this.syncStream(now) : null;
    const later = (u: { meta: TournamentMeta }): boolean => Date.parse(u.meta.startUtc) + playingWindowMs(u.meta) + READ_BEHIND_MS >= now;
    const deep: { issue: RawIssue; meta: TournamentMeta; at: number }[] = [];
    unique.forEach((u, at) => {
      if (u.issue.comments === 0) return;
      const near = worthReading(u.meta, now) || wanted.has(u.issue.number);
      const held = (near || later(u)) ? this.fromStream(st, u.issue) : null;
      if (held) deep.push({ ...u, at, held } as never);
      else if (near) deep.push({ ...u, at });
    });
    const fromStream = deep.filter((u) => (u as { held?: RawComment[] }).held);
    if (fromStream.length) {
      const done = await Promise.all(fromStream.map((u) => this.toListing(u.issue, u.meta, now, true, (u as unknown as { held: RawComment[] }).held)));
      fromStream.forEach((b, k) => { out[b.at] = done[k] as Listing; });
      show();
    }
    const rest = deep.filter((u) => !(u as { held?: RawComment[] }).held);
    for (let i = 0; i < rest.length; i += READ_AT_ONCE) {
      const batch = rest.slice(i, i + READ_AT_ONCE);
      const done = await Promise.all(batch.map(async ({ issue, meta }) => {
        try { return await this.toListing(issue, meta, now, true, await this.readInto(st, issue.number)); }
        catch { return this.toListing(issue, meta, now, true); }
      }));
      batch.forEach((b, k) => { out[b.at] = done[k] as Listing; });
      show();
    }
    for (const l of out) {
      if (!l.skimmed && l.registrations) Directory.known.set(this.freshKey(l.number), { startUtc: l.meta.startUtc, status: l.status, players: l.registrations.length });
    }
    /* Remember what was left off the list so it can be swept away later; the
       caller decides whether to, and the next listing recomputes this anyway. */
    /* Whatever is over and left no result to keep — called off for want of
       players, or begun and never finished — once it has dropped off the
       list of its own accord. */
    /* Never from a tournament that was only skimmed: its result may be
       sitting in comments nobody read, and these are deleted for good. */
    /* Nor the latest of a series that is still to have its next one made: that
       one is made from it, and without it the series would end. */
    const awaited = new Set(due);
    this.abandoned = out.filter((l) => !l.skimmed && !awaited.has(l.number) && (l.status === 'abandoned' || l.status === 'cancelled') && !visibleInList(l, now));
    return out.filter((l) => visibleInList(l, now)).sort(byStart);
  }

  /** Abandoned tournaments found by the last `list()`, ready to be removed. */
  abandoned: Listing[] = [];

  /** What each was when its comments were last read, for the moment before they are read again. */
  private static known = new Map<string, { startUtc: string; status: Status; players: number }>();

  /** The issues the last `list()` read. */
  private pages: RawIssue[] = [];

  /** The coming ones of the series that are `due`, as they will be once put up. */
  promised: Listing[] = [];

  /** Repeating tournaments the last `list()` found in need of their next one. */
  due: number[] = [];

  /** One time of a series, for telling whether it has been dealt with: a phoenix can keep its number and move on. */
  timeOf(number: number): string {
    return `${number}@${this.series.find((o) => o.number === number)?.meta.startUtc ?? ''}`;
  }

  /** The pages those are on, as last read. */
  private dueFrom = new Map<number, RawIssue>();

  /**
   * The next of a series, just put up. GitHub's list, and the relay's copy of
   * it, can go on for up to a minute as if it were not there; the page that
   * asked for it knows better, and shows it at once. Dropped as soon as the
   * list has caught up.
   */
  private static fresh = new Map<string, { issue: RawIssue; at: number }>();
  private freshKey(number: number): string { return `${this.repo.owner}/${this.repo.repo}#${number}`.toLowerCase(); }

  private keepFresh(from: RawIssue, number: number, now: number): void {
    const meta = parseMeta(from.body);
    if (!meta) return;
    Directory.fresh.set(this.freshKey(number), { issue: this.nextIssue(from, meta, number, now), at: now });
  }

  /** The page of the next in a series, as whoever puts it up will write it. */
  private nextIssue(from: RawIssue, meta: TournamentMeta, number: number, now: number): RawIssue {
    const next = nextInSeries(meta, from.number, now);
    const director = creatorOf(from.user?.login ?? '', meta, this.repo.owner);
    const { by: _by, ...rest } = next;
    const own = director.toLowerCase() === this.repo.owner.toLowerCase();
    return number === from.number ? { ...from, body: issueBody(next) } : {
      number, title: from.title, body: issueBody(own ? rest as TournamentMeta : { ...next, by: director }), state: 'open', comments: 0,
      html_url: from.html_url.replace(/\d+$/, String(number)), user: { login: this.repo.owner }, created_at: new Date(now).toISOString(),
    };
  }

  /**
   * What the list will hold once the series that are due have moved on: the
   * same rule the relay goes by, so a visitor after a quiet night need not
   * wait for it. One nobody wrote on keeps its page and so its number; for
   * the others the number is not known yet, and a negative one stands in.
   */
  private promise(found: readonly { issue: RawIssue; meta: TournamentMeta }[], due: readonly number[], now: number): Promise<Listing[]> {
    return Promise.all(found.filter((f) => due.includes(f.issue.number)
      /* Only the owner's repeat within the day. */
      && (f.meta.repeat !== 'minutes' || creatorOf(f.issue.user?.login ?? '', f.meta, this.repo.owner).toLowerCase() === this.repo.owner.toLowerCase()))
      .map(async ({ issue, meta }) => {
        const number = issue.state === 'open' && issue.comments === 0 ? issue.number : -issue.number;
        const next = this.nextIssue(issue, meta, number, now);
        return { ...await this.toListing(next, parseMeta(next.body)!, now, false), promised: true as const };
      }));
  }

  /** The pages behind the last `list()`, for the ones given, cut down to what `recall` needs. */
  keepsake(numbers: ReadonlySet<number>): KeptIssue[] {
    return this.pages.filter((x) => numbers.has(x.number)).map((x) => ({
      number: x.number, title: x.title, body: META_RE.exec(x.body ?? '')?.[0] ?? '', html_url: x.html_url, state: x.state,
      state_reason: x.state_reason ?? null, comments: x.comments, user: x.user ? { login: x.user.login } : null,
    }));
  }

  /**
   * The list as it stood on the last visit, brought up to now without asking
   * anybody: what is still to come, the next of each series, and what was
   * over. One that was to come then and has begun since is left out, since
   * what became of it is not known here.
   */
  async recall(kept: readonly KeptIssue[], now: number = Date.now()): Promise<Listing[]> {
    const found = kept.flatMap((issue) => { const meta = parseMeta(issue.body); return meta ? [{ issue: issue as RawIssue, meta }] : []; })
      .sort((a, b) => a.issue.number - b.issue.number); // as the list has those that start together
    const known = found.filter((f) => f.issue.state === 'closed' || Date.parse(f.meta.startUtc) > now);
    const out = await Promise.all(known.map((f) => this.toListing(f.issue, f.meta, now, false)));
    return [...out, ...await this.promise(found, seriesDue(found, now), now)].filter((l) => visibleInList(l, now)).sort(byStart);
  }

  private addFresh(issues: RawIssue[], now: number): void {
    for (const [key, { issue, at }] of Directory.fresh) {
      if (key !== this.freshKey(issue.number)) continue;
      const k = issues.findIndex((x) => x.number === issue.number);
      const has = k < 0 ? '' : parseMeta(issues[k]!.body)?.startUtc ?? '';
      const start = parseMeta(issue.body)?.startUtc ?? '';
      if (now < at || now - at > FRESH_MS || has >= start) { Directory.fresh.delete(key); continue; }
      if (k < 0) issues.unshift(issue); else issues[k] = { ...issues[k]!, body: issue.body };
    }
  }

  /** Ask the relay to put up the next of a series. */
  private async relayRepeat(number: number, now: number): Promise<boolean> {
    if (!this.relay) return false;
    const res = await this.fetcher(`${this.relay.url.replace(/\/+$/, '')}/act`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ act: 'repeat', issue: number }),
    });
    if (!res.ok) return false;
    const said = await res.json().catch(() => ({})) as { number?: number; existed?: boolean; stopped?: boolean };
    const from = this.dueFrom.get(number);
    if (from && said.number && !said.stopped) this.keepFresh(from, said.number, now);
    return true;
  }

  /**
   * Put up the next of a series from here, as the relay does: the same page
   * moved on to its next time if nobody wrote on it, so that a quiet night
   * leaves nothing behind, and otherwise a copy. Only for the list's owner, or
   * the director where it is theirs to make: from anybody else's account it
   * would become theirs.
   */
  private async raise(issue: RawIssue, meta: TournamentMeta, now: number): Promise<boolean> {
    if (now < Date.parse(meta.startUtc)) return false;
    const me = (await this.whoAmI()).toLowerCase();
    const author = issue.user?.login ?? '';
    const director = creatorOf(author, meta, this.repo.owner);
    const owner = me === this.repo.owner.toLowerCase();
    if (!owner && (me !== author.toLowerCase() || meta.repeat === 'minutes')) return false;
    if (meta.repeat === 'minutes' && director.toLowerCase() !== this.repo.owner.toLowerCase()) return false;
    const cs = issue.comments > 0 ? await this.comments(issue.number) : [];
    if (saidStop(cs, director)) {
      await this.req(this.api(`/issues/${issue.number}`), 'PATCH', { body: issueBody(withoutRepeat(meta)) });
      return false;
    }
    const next = nextInSeries(meta, issue.number, now);
    if (issue.state === 'open' && issue.comments === 0 && (await this.comments(issue.number)).length === 0) {
      await this.req(this.api(`/issues/${issue.number}`), 'PATCH', { body: issueBody(next) });
      this.keepFresh(issue, issue.number, now);
    } else this.keepFresh(issue, await this.create(director.toLowerCase() === me ? next : { ...next, by: director }), now);
    return true;
  }

  /**
   * Put the next tournament on the list for every series that needs one. The
   * relay is asked first, token or not, since it sees what is there at that
   * moment and two pages asking do not make it twice; where it cannot, whoever
   * may makes it from here. Returns how many were asked for.
   */
  async continueSeries(now: number = Date.now()): Promise<number> {
    const due = this.due;
    this.due = [];
    let asked = 0;
    await Promise.all(due.map(async (number) => {
      try {
        if (!await this.relayRepeat(number, now).catch(() => false)) {
          if (!this.token) return;
          const issue = await this.req<RawIssue>(this.api(`/issues/${number}`));
          const meta = parseMeta(issue.body);
          if (!meta?.repeat || !await this.raise(issue, meta, now)) return;
        }
        asked++;
      } catch { /* somebody else's visit will try again */ }
    }));
    return asked;
  }

  /**
   * Every tournament the last reading of the list found, for following a
   * series and for knowing which times are one tournament. Kept per
   * repository rather than per reader: the page makes a fresh reader for
   * every request, and one that had not read the list itself took each
   * repeating tournament for a single time, so Delete removed only that one.
   */
  private static seen = new Map<string, SeriesEntry[]>();
  private get series(): SeriesEntry[] {
    return Directory.seen.get(`${this.repo.owner}/${this.repo.repo}`.toLowerCase()) ?? [];
  }
  private set series(v: SeriesEntry[]) {
    Directory.seen.set(`${this.repo.owner}/${this.repo.repo}`.toLowerCase(), v);
  }

  /**
   * Delete a tournament nobody has entered. One of a weekly series ends the
   * series: left repeating, last week's would simply make it again, so every
   * other one of the series stops repeating first. Refused while anybody is
   * entered — read afresh, not taken from a list that may be a minute old.
   */
  async deleteTournament(l: Listing): Promise<'deleted' | 'closed'> {
    if (!this.token) throw new Error('A token is needed to delete this tournament.');
    const full = await this.get(l.number);
    if (full.registrations === null) throw new Error('The entry list could not be read, so the tournament was not deleted. Try again in a minute.');
    if (full.registrations.length > 0) throw new EntrantsError(full.registrations.length);
    if (full.meta.repeat || full.meta.seriesId !== undefined) {
      const key = seriesOf(full.meta, full.number);
      for (const o of this.series) {
        if (o.number === full.number || seriesOf(o.meta, o.number) !== key || !o.meta.repeat) continue;
        const rest = withoutRepeat(o.meta);
        await this.req(this.api(`/issues/${o.number}`), 'PATCH', { body: issueBody(rest) });
      }
    }
    return this.remove(full);
  }

  /**
   * Everything deleting this tournament takes with it: this one, and every
   * time of it still to come — all the hours and days it was made with, and
   * the weeks those have reached. Soonest first. Read from the last listing.
   */
  /** Add every open tournament to what is known, however far back it was made. */
  async readAllOpen(): Promise<void> {
    const known = new Map(this.series.map((o) => [o.number, o]));
    for (let page = 1; page <= 50; page++) {
      const batch = await this.req<RawIssue[]>(this.api(`/issues?state=open&per_page=100&sort=created&direction=desc&page=${page}`));
      for (const issue of batch) {
        if (issue.pull_request || known.has(issue.number)) continue;
        const meta = parseMeta(issue.body);
        if (meta) known.set(issue.number, { number: issue.number, meta, by: issue.user?.login ?? '' });
      }
      if (batch.length < 100) break;
    }
    this.series = [...known.values()];
  }

  upcomingOf(l: Listing, now: number = Date.now()): SeriesEntry[] {
    const me: SeriesEntry = this.series.find((o) => o.number === l.number) ?? { number: l.number, meta: l.meta, by: l.initiatorLogin };
    const all = this.series.some((o) => o.number === l.number) ? this.series : [...this.series, me];
    return all.filter((o) => sameTournament(o, me) && (o.number === l.number || Date.parse(o.meta.startUtc) > now))
      .sort((a, b) => a.meta.startUtc.localeCompare(b.meta.startUtc));
  }

  /**
   * Delete a tournament and every time of it still to come, and stop it
   * repeating. As with one tournament, only while nobody has entered: every
   * one of them is read first, and if anybody is in any of them nothing at
   * all is deleted. A weekly series is stopped before anything goes, so that
   * a week already played cannot make the next one again in the meantime.
   */
  async deleteAll(l: Listing, onProgress?: DeleteProgress, now: number = Date.now()):
    Promise<{ deleted: number; closed: number }> {
    if (!this.token && !this.viaRelay) throw new Error('A token is needed to delete this tournament.');
    /* Which times are this tournament comes from the list, and the list the
       page reads stops at the newest few hundred: a tournament that runs
       every hour has times older than that. So every open one is read here,
       or the times past that point would stay behind. */
    await this.readAllOpen();
    const doomed = this.upcomingOf(l, now);
    const full: Listing[] = [];
    let entered = 0;
    /* A few at a time: a week of hours read one by one is minutes of nothing happening. */
    onProgress?.('check', doomed.length);
    for (let i = 0; i < doomed.length; i += READ_AT_ONCE) {
      for (const x of await Promise.all(doomed.slice(i, i + READ_AT_ONCE).map((o) => this.get(o.number, now)))) {
        if (x.registrations === null) throw new Error('An entry list could not be read, so nothing was deleted. Try again in a minute.');
        entered += x.registrations.length;
        if (x.results) throw new Error('One of them has been played, so nothing was deleted.');
        full.push(x);
      }
      onProgress?.('check', doomed.length - full.length);
    }
    if (entered > 0) throw new EntrantsError(entered);
    /* Each weekly series the tournament runs in: the week of it that stays —
       the latest already held — must not go on to make another. */
    const going = new Set(full.map((x) => x.number));
    const me = this.series.find((o) => o.number === l.number) ?? { number: l.number, meta: l.meta, by: l.initiatorLogin };
    const latest = new Map<number, SeriesEntry>();
    for (const o of this.series) {
      if (going.has(o.number) || !sameTournament(o, me)) continue;
      const k = seriesOf(o.meta, o.number);
      const c = latest.get(k);
      if (!c || o.meta.startUtc > c.meta.startUtc) latest.set(k, o);
    }
    const repeating = [...latest.values()].filter((o) => o.meta.repeat);
    for (const [i, o] of repeating.entries()) {
      onProgress?.('stop', repeating.length - i);
      if (this.viaRelay) { await this.ask({ act: 'stop', issue: o.number }); continue; }
      const rest = withoutRepeat(o.meta);
      await this.req(this.api(`/issues/${o.number}`), 'PATCH', { body: issueBody(rest) });
    }
    let deleted = 0, closed = 0;
    onProgress?.('delete', full.length);
    for (const [i, x] of full.entries()) {
      /* GitHub takes a quick run of changes for a flood, so a long one is paced. */
      if (i > 0 && full.length > 5) await new Promise((r) => setTimeout(r, 800));
      if ((await this.remove(x)) === 'deleted') deleted++; else closed++;
      onProgress?.('delete', full.length - i - 1);
    }
    return { deleted, closed };
  }

  /** Stop a tournament repeating after this one. Needs a token that may edit it. */
  async stopRepeating(l: Listing): Promise<void> {
    if (this.viaRelay) { await this.ask({ act: 'stop', issue: l.number }); return; }
    if (!this.token) throw new Error('A token is needed to change this tournament.');
    /* Read afresh: it may have moved on since the list was read, and must not
       be sent back to a time already gone. */
    const issue = await this.req<RawIssue>(this.api(`/issues/${l.number}`));
    const me = (await this.whoAmI()).toLowerCase();
    if (me !== this.repo.owner.toLowerCase() && me !== (issue.user?.login ?? '').toLowerCase()) {
      await this.req(this.api(`/issues/${l.number}/comments`), 'POST', { body: '/stop-repeating' });
      return;
    }
    await this.req(this.api(`/issues/${l.number}`), 'PATCH', { body: issueBody(withoutRepeat(parseMeta(issue.body) ?? l.meta)) });
  }

  /**
   * Remove an abandoned tournament for good. Deleting an issue is a GraphQL-only
   * operation and needs admin rights on the repository, so where that is refused
   * this falls back to closing the issue as not planned — which takes it off
   * GitHub's own default view as well as ours.
   */
  async remove(l: Listing): Promise<'deleted' | 'closed'> {
    if (this.viaRelay) {
      const { deleted } = await this.ask({ act: 'remove', issue: l.number }) as { deleted?: boolean };
      Directory.fresh.delete(this.freshKey(l.number));
      return deleted ? 'deleted' : 'closed';
    }
    if (!this.token) throw new Error('No GitHub token set');
    /* Read before destroying: a listing taken from a long list may never have
       had its comments read, and the result of a tournament somebody played
       would be in them. */
    const full = l.skimmed ? await this.get(l.number) : l;
    if (full.results) throw new Error('That tournament has results and will not be removed');
    if (l.nodeId) {
      try {
        const r = await this.req<{ errors?: { message: string }[] }>(
          'https://api.github.com/graphql', 'POST',
          { query: 'mutation($id:ID!){deleteIssue(input:{issueId:$id}){clientMutationId}}', variables: { id: l.nodeId } },
        );
        if (!r.errors?.length) return 'deleted';
      } catch { /* no admin rights, or GraphQL unavailable to this token */ }
    }
    await this.req(this.api(`/issues/${l.number}`), 'PATCH', { state: 'closed', state_reason: 'not_planned' });
    return 'closed';
  }

  /**
   * The Saturday tidy-up: read every issue in the repository, not just the
   * newest the list shows, and delete for good each tournament
   * staleTournaments picks. Deleting needs admin rights; where GitHub refuses
   * it stops at once rather than closing them instead, which would tidy
   * nothing. Paced, so a long first run is not taken for a flood.
   */
  async cleanUp(now: number = Date.now(), onProgress?: (done: number, of: number) => void): Promise<{ deleted: number }> {
    if (!this.token) throw new Error('A token is needed to tidy up.');
    const issues: RawIssue[] = [];
    for (let page = 1; page <= 100; page++) {
      const batch = await this.req<RawIssue[]>(this.api(`/issues?state=all&per_page=100&sort=created&direction=asc&page=${page}`));
      issues.push(...batch);
      if (batch.length < 100) break;
    }
    const found: { issue: RawIssue; meta: TournamentMeta }[] = [];
    for (const issue of issues) {
      if (issue.pull_request) continue;
      const meta = parseMeta(issue.body);
      if (meta) found.push({ issue, meta });
    }
    const doomed = new Set(staleTournaments(found, now));
    const go = issues.filter((x) => doomed.has(x.number) && x.node_id);
    let deleted = 0;
    for (const [i, x] of go.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, 800));
      const r = await this.req<{ errors?: { message: string }[] }>('https://api.github.com/graphql', 'POST',
        { query: 'mutation($id:ID!){deleteIssue(input:{issueId:$id}){clientMutationId}}', variables: { id: x.node_id } });
      if (r.errors?.length) throw new Error(`GitHub would not delete #${x.number}: ${r.errors[0]?.message ?? 'refused'}`);
      deleted++;
      onProgress?.(i + 1, go.length);
    }
    return { deleted };
  }

  /**
   * Clear away every abandoned tournament the last listing turned up. Returns
   * what became of each. A failure on one is reported and the rest go on, so a
   * single stubborn issue cannot block the sweep.
   */
  async sweepAbandoned(): Promise<{ number: number; name: string; outcome: 'deleted' | 'closed' | 'failed' }[]> {
    const done: { number: number; name: string; outcome: 'deleted' | 'closed' | 'failed' }[] = [];
    for (const l of this.abandoned) {
      try { done.push({ number: l.number, name: l.meta.name, outcome: await this.remove(l) }); }
      catch { done.push({ number: l.number, name: l.meta.name, outcome: 'failed' }); }
    }
    this.abandoned = [];
    return done;
  }

  async get(number: number, now: number = Date.now()): Promise<Listing> {
    const issue = await this.req<RawIssue>(this.api(`/issues/${number}`));
    const meta = parseMeta(issue.body);
    if (!meta) throw new Error('That issue is not a bridge tournament');
    return this.toListing(issue, meta, now);
  }

  /** Create a tournament with the API (needs a token). Returns the new issue number. */
  async create(meta: TournamentMeta): Promise<number> {
    if (this.viaRelay) {
      const { number, issue } = await this.ask({ act: 'create', code: this.relay?.code ?? '', meta }) as { number: number; issue?: RawIssue };
      if (issue) Directory.fresh.set(this.freshKey(number), { issue, at: Date.now() });
      return number;
    }
    if (!this.token) throw new Error('A Creator Code or a token is needed to create a tournament.');
    const issue = await this.req<RawIssue>(this.api('/issues'), 'POST', { title: `🂡 ${meta.name}`, body: issueBody(meta) });
    return issue.number;
  }

  /** Without a token: a github.com page with the tournament pre-filled; the user just presses "Submit". */
  /* ----------------------------------------------------------- pair cards */

  private pairsNumber: number | null = null;

  /** The issue pair cards are kept on, found by its label. */
  async pairsPage(): Promise<number | null> {
    if (this.pairsNumber !== null) return this.pairsNumber;
    const found = await this.req<{ number: number; body?: string | null }[]>(
      this.api(`/issues?state=open&labels=${PAIRS_LABEL}&per_page=5`));
    const one = found.find((x) => (x.body ?? '').includes(PAIRS_MARK)) ?? found[0];
    if (one) this.pairsNumber = one.number;
    return this.pairsNumber;
  }

  /** Start the page pair cards are kept on. Only a token can make the issue. */
  async openPairs(): Promise<number> {
    const had = await this.pairsPage();
    if (had !== null) return had;
    if (!this.token) throw new Error('Pair cards have not been set up yet.');
    const made = await this.req<{ number: number }>(this.api('/issues'), 'POST', {
      title: 'Pair cards',
      labels: [PAIRS_LABEL],
      body: [PAIRS_MARK, '', 'What each pair has agreed: the system they play and what they want the table to know.',
        'Written by the app when a pair save their card. The last line for a pair is the one that counts.'].join('\n'),
    });
    this.pairsNumber = made.number;
    return made.number;
  }

  /**
   * Every pair card, by the two ids that name it. A pair who save again write
   * a new line, and the last one is the card — the same rule as a player's
   * registration, and the reason neither partner has to wait for the other.
   */
  async pairCards(): Promise<Map<string, PairCard>> {
    const number = await this.pairsPage();
    if (number === null) return new Map();
    const { comments } = asActors(await this.comments(number), this.relay?.login ?? '');
    const out = new Map<string, PairCard>();
    for (const c of comments) {
      const body = (c.body ?? '').replace(TRAILER_RE, '').trim();
      const m = /^\/pair\s+(\S+)\s+sys:(\S+)\s*([\s\S]*)$/i.exec(body);
      if (!m) continue;
      const key = (m[1] as string).toLowerCase();
      /* Only the two it names may write it: a line from anybody else is
         somebody speaking for a pair they are not in. */
      const who = (c.user?.login ?? '').toLowerCase();
      if (!key.split('+').includes(who)) continue;
      const system = (m[2] as string).toLowerCase() === '21' ? '2/1' : 'SAYC';
      /* The rest is two pieces of their own prose, each under its own word.
         A card written before there was a second piece has only the note. */
      const rest = (m[3] ?? '') as string;
      const tidy = (x: string | undefined): string => (x ?? '').replace(/\s+/g, ' ').trim().slice(0, PAIR_NOTE_MAX);
      out.set(key, {
        system,
        vsNt: tidy(/(?:^|\s)vs:([\s\S]*?)(?=\s+note:|$)/i.exec(rest)?.[1]),
        note: tidy(/(?:^|\s)note:([\s\S]*)$/i.exec(rest)?.[1]),
      });
    }
    return out;
  }

  /** Save what a pair have agreed. */
  async savePairCard(key: string, system: string, vsNt: string, note: string): Promise<unknown> {
    const number = await this.pairsPage();
    if (number === null) throw new Error('Pair cards have not been set up yet.');
    const sys = system === '2/1' ? '21' : 'sayc';
    const tidy = (x: string): string => x.replace(/\s+/g, ' ').replace(/\b(vs|note):/gi, ' ').trim().slice(0, PAIR_NOTE_MAX);
    const over = tidy(vsNt);
    const said = tidy(note);
    return this.playerAct(number, `/pair ${key} sys:${sys}${over ? ` vs:${over}` : ''}${said ? ` note:${said}` : ''}`, 'pair',
      { pairKey: key, sys, vs: over, note: said });
  }

  /* --------------------------------------------------------------- lobby */

  private lobbyNumber: number | null = null;

  /**
   * The issue the lobby lives on, found by its label. Remembered for the life
   * of this directory: it does not move, and every reader needs it.
   */
  async lobby(): Promise<number | null> {
    if (this.lobbyNumber !== null) return this.lobbyNumber;
    const found = await this.req<{ number: number; body?: string | null }[]>(
      this.api(`/issues?state=open&labels=${LOBBY_LABEL}&per_page=5`));
    const one = found.find((x) => (x.body ?? '').includes(LOBBY_MARK)) ?? found[0];
    if (one) this.lobbyNumber = one.number;
    return this.lobbyNumber;
  }

  /** Open the lobby for the first time. Only a token can make the issue. */
  async openLobby(): Promise<number> {
    const had = await this.lobby();
    if (had !== null) return had;
    if (!this.token) throw new Error('The lobby has not been set up yet.');
    const made = await this.req<{ number: number }>(this.api('/issues'), 'POST', {
      title: 'Lobby',
      labels: [LOBBY_LABEL],
      body: [LOBBY_MARK, '', 'Messages players leave for each other between tournaments.',
        'Each comment below is one message. Post from the Lobby in the app rather than here,',
        'so that your message comes from you.'].join('\n'),
    });
    this.lobbyNumber = made.number;
    return made.number;
  }

  /**
   * The last few messages, newest last, with anything pinned ahead of them.
   * Only the final pages of comments are read: a lobby is a passing thing,
   * and reading all of it would cost more every day it is used.
   */
  async messages(): Promise<ChatMessage[]> {
    const number = await this.lobby();
    if (number === null) return [];
    const issue = await this.req<{ comments?: number }>(this.api(`/issues/${number}`));
    const last = Math.max(1, Math.ceil((issue.comments ?? 0) / 100));
    const raw: RawComment[] = [];
    for (const page of last > 1 ? [last - 1, last] : [1]) {
      raw.push(...await this.req<RawComment[]>(this.api(`/issues/${number}/comments?per_page=100&page=${page}`)));
    }
    const { comments, names } = asActors(raw, this.relay?.login ?? '');
    const all = comments.map((c) => {
      const body = (c.body ?? '').replace(TRAILER_RE, '').trim();
      const who = c.user?.login ?? '';
      return {
        id: c.id ?? 0,
        who,
        name: names[who] ?? who,
        text: body.replace(PIN_MARK, '').trim().slice(0, CHAT_MAX),
        at: c.created_at,
        pinned: body.includes(PIN_MARK),
      };
    }).filter((m) => m.id > 0 && m.text);
    const pinned = all.filter((m) => m.pinned);
    const rest = all.filter((m) => !m.pinned).slice(-CHAT_KEEP);
    return [...pinned, ...rest];
  }

  /**
   * Put a director's own boards on a tournament, or take them off again with
   * an empty list. Only a token can: it is the director's word that counts.
   */
  async setBoards(number: number, deals: readonly string[]): Promise<unknown> {
    if (this.viaRelay) return this.ask({ act: 'boards', issue: number, deals });
    if (!this.token) throw new Error('A GitHub token is needed for this');
    return this.comment(number, deals.length ? boardsBody(deals) : '/boards clear');
  }

  /** Say something in the lobby. */
  async say(text: string): Promise<unknown> {
    const number = await this.lobby();
    if (number === null) throw new Error('The lobby has not been set up yet.');
    const line = text.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
    if (!line) throw new Error('Nothing to say.');
    return this.playerAct(number, line, 'chat', { text: line });
  }

  /**
   * Take a message down. A token may take down anybody's; a player without
   * one may take down their own, which the relay checks for itself by the
   * mark their browser leaves on everything it says.
   */
  async removeMessage(id: number): Promise<unknown> {
    if (this.token) return this.req(this.api(`/issues/comments/${id}`), 'DELETE');
    const number = await this.lobby();
    if (number === null) throw new Error('The lobby has not been set up yet.');
    return this.playerAct(number, '', 'unsay', { comment: id });
  }

  /** Hold a message at the top of the lobby, or let it go again. */
  async pinMessage(id: number, pinned: boolean): Promise<unknown> {
    if (!this.token) throw new Error('A GitHub token is needed for this');
    const was = await this.req<{ body?: string | null }>(this.api(`/issues/comments/${id}`));
    const body = (was.body ?? '').replace(PIN_MARK, '').trimEnd();
    return this.req(this.api(`/issues/comments/${id}`), 'PATCH', { body: pinned ? `${body}\n${PIN_MARK}` : body });
  }

  issueUrl(number: number): string { return `https://github.com/${this.slug}/issues/${number}`; }

  // `async` here matters beyond style: it guarantees that throwing (e.g. "no
  // token set") always produces a rejected promise, even though register(),
  // withdraw() and the partner-list methods below are plain (non-async)
  // functions that just return this.comment(...)'s result — without this,
  // calling one of them with no token would throw synchronously instead.
  private async comment(number: number, body: string): Promise<unknown> {
    if (!this.token) throw new Error('A GitHub token is needed for this');
    return this.req(this.api(`/issues/${number}/comments`), 'POST', { body });
  }

  /**
   * Something a player does on a tournament's page. Where there is a relay it
   * posts it, for every player alike, building the same line itself from the
   * fields given here; a token of the player's own is not tried first. One
   * way of posting means one name per player — the one their key signs as —
   * and nothing to fall back from: a token that may read this repository but
   * not write to it is never asked to. Only with no relay does a token post
   * as written.
   */
  private async playerAct(number: number, line: string, act: string, fields: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.relay) {
      if (!this.token) throw new Error('A token is needed to do this from here.');
      return this.comment(number, line);
    }
    return this.ask({ issue: number, act, ...fields });
  }

  /** Whether this Creator Code is one the owner has put on the list. */
  async isCreator(code: string): Promise<boolean> {
    return ((await this.ask({ act: 'creator', code })) as { creator?: boolean }).creator === true;
  }

  /** The creators list, for the owner of the site: read it, or add or remove one, and get it as it then stands. */
  async creators(op: 'list' | 'add' | 'remove' = 'list', code = ''): Promise<string[]> {
    return ((await this.ask({ act: 'creators', op, code, token: this.token ?? '' })) as { codes?: string[] }).codes ?? [];
  }

  /** Ask the relay to do something in this player's name. */
  private async ask(what: Record<string, unknown>): Promise<unknown> {
    if (!this.relay) throw new Error('The site\u2019s own service is not answering just now. Try again in a minute.');
    const res = await this.fetcher(`${this.relay.url.replace(/\/+$/, '')}/act`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ key: this.relay.key, name: this.relay.name, ...what }),
    });
    if (!res.ok) {
      let msg = '';
      try { msg = String(((await res.json()) as { error?: string }).error ?? ''); } catch { /* no body */ }
      throw new GitHubError(msg || `That did not go through (error ${res.status}).`, res.status);
    }
    return res.json();
  }

  /**
   * Turn a password into the verifier a tournament carries. Only the relay
   * can: the secret that makes it worth anything is the relay's own.
   */
  async lockFor(password: string): Promise<string> {
    if (!this.relay) throw new Error('A password needs the relay, which this browser is not using.');
    const res = await this.fetcher(`${this.relay.url.replace(/\/+$/, '')}/lock`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ key: this.relay.key, name: this.relay.name, pw: password }),
    });
    if (!res.ok) {
      let msg = '';
      try { msg = String(((await res.json()) as { error?: string }).error ?? ''); } catch { /* no body */ }
      throw new GitHubError(msg || `The password could not be set (error ${res.status}).`, res.status);
    }
    const out = (await res.json()) as { lock?: string };
    if (!out.lock) throw new Error('The password could not be set.');
    return out.lock;
  }

  register(number: number, name: string, pairCode?: string, skill?: MaybeSkill, systems?: SystemPref, password?: string, note?: string): Promise<unknown> {
    const about = (note ?? '').replace(/\s+/g, ' ').trim();
    const clean = name.replace(/[\r\n]/g, ' ').trim();
    const code = pairCode?.trim().replace(/\s+/g, '-');
    const level = skill ? ` level:${skill}` : '';
    const sys = systemToken(systems ?? '');
    return this.noted(number, true, this.playerAct(number, `/register ${clean}${code ? ` pair:${code}` : ''}${level}${sys ? ` sys:${sys}` : ''}${about ? `\n/about ${about}` : ''}`, 'register',
      { name: clean, ...(code ? { pair: code } : {}), ...(skill ? { level: skill } : {}), ...(sys ? { sys } : {}),
        ...(password ? { pw: password } : {}), ...(about ? { note: about } : {}) }));
  }

  /** Change what a player already entered says about themselves. */
  describeSelf(number: number, note: string): Promise<unknown> {
    const about = note.replace(/\s+/g, ' ').trim();
    return this.playerAct(number, `/about${about ? ` ${about}` : ''}`, 'about', about ? { note: about } : {});
  }

  withdraw(number: number): Promise<unknown> { return this.noted(number, false, this.playerAct(number, '/withdraw', 'withdraw')); }

  /** Told of each entry made or withdrawn from here, once GitHub has it. */
  onEntry?: (number: number, entered: boolean) => void;

  private async noted<T>(number: number, entered: boolean, done: Promise<T>): Promise<T> {
    const r = await done;
    try { this.onEntry?.(number, entered); } catch { /* only a note */ }
    return r;
  }

  /**
   * Close the entry list and fix the deals. Only the director's own start
   * counts, and only the first one, so this cannot be re-run to redraw a
   * tournament that is already under way.
   */
  pinStart(number: number, seed: string = randomSeed()): Promise<unknown> {
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(seed)) throw new Error('Bad seed');
    return this.comment(number, `/start ${seed}`);
  }

  /** Join (or update your note on) the "looking for a partner" list for this tournament. */
  seekPartner(number: number, note?: string): Promise<unknown> {
    const clean = (note ?? '').replace(/[\r\n]/g, ' ').trim();
    return this.playerAct(number, `/seek-partner${clean ? ` ${clean}` : ''}`, 'seek', clean ? { note: clean } : {});
  }

  cancelSeekingPartner(number: number): Promise<unknown> {
    return this.playerAct(number, '/seek-partner cancel', 'seek-cancel');
  }

  invitePartner(number: number, toId: string, note?: string): Promise<unknown> {
    const clean = (note ?? '').replace(/[\r\n]/g, ' ').trim();
    return this.playerAct(number, `/invite @${toId}${clean ? ` ${clean}` : ''}`, 'invite', { target: toId, ...(clean ? { note: clean } : {}) });
  }

  cancelInvite(number: number, toId: string): Promise<unknown> {
    return this.playerAct(number, `/invite-cancel @${toId}`, 'invite-cancel', { target: toId });
  }

  /** Respond to an invitation you received from `fromId`. */
  respondToInvite(number: number, fromId: string, accept: boolean): Promise<unknown> {
    const done = this.playerAct(number, `${accept ? '/accept' : '/decline'} @${fromId}`, accept ? 'accept' : 'decline', { target: fromId });
    /* Accepting enters both of you. */
    return accept ? this.noted(number, true, done) : done;
  }

  /** Break up an already-accepted partnership with `otherId` (either side may call this). */
  unpair(number: number, otherId: string): Promise<unknown> {
    return this.playerAct(number, `/unpair @${otherId}`, 'unpair', { target: otherId });
  }

  /**
   * Put the hands up beside the result, so they outlive the session.
   *
   * It goes up before the result, and separately from it: the result closes
   * the issue for a token holder, and a closed issue is a worse place to be
   * adding to. If this one fails the tournament is still scored — the records
   * are a convenience, not the outcome.
   */
  async publishRecords(number: number, records: HandRecords): Promise<unknown> {
    let last: unknown = new Error('This tournament played more boards than its page will hold.');
    for (const offer of recordsToOffer(records)) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try { return await this.playerAct(number, recordsBody(offer), 'records', { records: offer }); } catch (e) {
          last = e;
          /* Refused as it is: offer less. Anything else may just have been a bad moment. */
          if (e instanceof GitHubError && e.status === 400) break;
          if (attempt === 0) await new Promise((r) => setTimeout(r, RECORDS_AGAIN_MS));
        }
      }
      if (!(last instanceof GitHubError && last.status === 400)) break;
    }
    throw last;
  }

  /**
   * The hands a finished tournament played, read from its page. Fetched when
   * somebody asks for them rather than with every listing: they are the
   * largest thing a tournament carries, and most of the time nobody looks.
   */
  async records(number: number): Promise<HandRecords | null> {
    const { comments } = asActors(await this.comments(number), this.relay?.login ?? '');
    return parseRecords(comments);
  }

  /** Post the final rankings and close the issue (closing only works for the director or a maintainer). */
  /**
   * Post the result. Any player may: whoever's browser sees the last board
   * scored puts it up, because nobody here is in charge of a tournament and
   * waiting for somebody in particular would mean results that never appear.
   * With a token of their own it also closes the issue, which is tidier; the
   * relay cannot close issues, and a result is a result either way.
   */
  async publishResults(number: number, results: TournamentResults): Promise<{ closed: boolean }> {
    await this.playerAct(number, resultsBody(results), 'results', { results });
    if (!this.token) return { closed: false };
    try {
      await this.req(this.api(`/issues/${number}`), 'PATCH', { state: 'closed', state_reason: 'completed' });
      return { closed: true };
    } catch { return { closed: false }; }
  }

  /** Say that the tournament was given up on, so the list stops calling it live. */
  async markAbandoned(number: number): Promise<void> {
    await this.playerAct(number, ABANDONED_BODY, 'abandoned');
  }

  async cancel(number: number): Promise<void> {
    await this.req(this.api(`/issues/${number}`), 'PATCH', { state: 'closed', state_reason: 'not_planned' });
  }
}
