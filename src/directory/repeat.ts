/**
 * How a tournament repeats. There is only ever one time of it still to come:
 * as each one starts, the next is put up. The relay works out the same times
 * from the same page (relay/worker.js), and the tests hold the two together.
 */
import { zonedToUtc, zoneOffsetMinutes } from './time';

/** Every so many minutes, for the list's owner alone; every day and every week, for anybody. */
export const EVERY = [15, 30, 60, 120, 180, 240] as const;
export type Every = (typeof EVERY)[number];

export interface Repeat {
  repeat?: 'weekly' | 'daily' | 'minutes';
  /** With 'minutes': how many. */
  every?: Every;
  /** With 'minutes': the first and last start of the day, "18:00", on the tournament's own clock. Absent: all day. */
  from?: string;
  to?: string;
  /** With 'minutes' and 'daily': the days it is held, 0 for Sunday. Absent: every day. */
  days?: number[];
}

interface Held extends Repeat { start: string; startUtc: string; timeZone: string }

const MINUTE = 60_000;
/** The least notice given: one put up later than this before a start would be missed by everybody. */
export const NOTICE_MS = 2 * MINUTE;
/** And of a new one, for somebody to see it. */
const FIRST_NOTICE_MS = 5 * MINUTE;

const minutesOf = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const dayOf = (wall: string): number => new Date(`${wall.slice(0, 10)}T12:00:00Z`).getUTCDay();
const onDay = (r: Repeat, day: number): boolean => !r.days?.length || r.days.includes((day + 7) % 7);
const wallAt = (utc: number, timeZone: string): string =>
  new Date(utc + zoneOffsetMinutes(new Date(utc), timeZone) * MINUTE).toISOString().slice(0, 16);

/**
 * Whether a start is within the hours and days asked for. Hours may run past
 * midnight, 8 PM to 2 AM: the small hours then belong to the evening before.
 */
export function allowed(r: Repeat, wall: string): boolean {
  const day = dayOf(wall);
  if (r.repeat !== 'minutes' || !r.from || !r.to || r.from === r.to) return onDay(r, day);
  const at = minutesOf(wall.slice(11)), from = minutesOf(r.from), to = minutesOf(r.to);
  if (from < to) return at >= from && at <= to && onDay(r, day);
  return at >= from ? onDay(r, day) : at <= to && onDay(r, day - 1);
}

/** The next time after `now`, however long ago the last one was: a quiet spell leaves no string of old ones. */
export function nextTime(m: Held, now: number): { start: string; startUtc: string } {
  if (m.repeat === 'minutes') {
    /* Every few hours goes by the clock on the wall, as daily does: 6, 8 and
       10 PM stay so when the clocks change, and keep within the hours asked for. */
    const every = m.every ?? 30, slots = every > 60;
    const last = Date.parse(m.startUtc), step = (slots ? 30 : every) * MINUTE;
    const first = Math.max(1, Math.floor((now + NOTICE_MS - last) / step) + 1);
    for (let k = first; k < first + 9 * 96; k++) {
      const at = last + k * step;
      const wall = wallAt(at, m.timeZone);
      if (slots && (minutesOf(wall.slice(11)) - minutesOf(m.start.slice(11))) % every !== 0) continue;
      if (allowed(m, wall)) return { start: wall, startUtc: new Date(at).toISOString() };
    }
    throw new Error('No next time');
  }
  /* By the clock on the wall: 7:30 PM stays 7:30 PM when the clocks change. */
  const p = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(m.start);
  if (!p) throw new Error(`Bad start: ${m.start}`);
  const by = m.repeat === 'daily' ? 1 : 7;
  for (let k = 1; ; k++) {
    const day = new Date(Date.UTC(Number(p[1]), Number(p[2]) - 1, Number(p[3]) + by * k));
    const start = `${day.toISOString().slice(0, 10)}T${p[4]}`;
    const at = zonedToUtc(start, m.timeZone);
    if (at.getTime() > now && (by === 7 || allowed(m, start))) return { start, startUtc: at.toISOString() };
  }
}

/** Where the form starts one that repeats by the minute: the coming start at `minute` past midnight, or a whole number of steps from it. */
export function firstStart(r: Repeat, timeZone: string, now: number, minute: number): string {
  const every = r.every ?? 30;
  const soon = Math.ceil((now + FIRST_NOTICE_MS) / MINUTE) * MINUTE;
  const past = minutesOf(wallAt(soon, timeZone).slice(11));
  const wait = (((minute - past) % every) + every) % every;
  for (let k = 0; k < 9 * 96; k++) {
    const wall = wallAt(soon + (wait + k * every) * MINUTE, timeZone);
    if (allowed(r, wall)) return wall;
  }
  return wallAt(soon, timeZone);
}

/** The first day from this start on that is one of the days asked for, at the same time. */
export function onAllowedDay(r: Repeat, start: string): string {
  for (let k = 0; k < 7; k++) {
    const d = new Date(`${start.slice(0, 10)}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + k);
    const at = d.toISOString().slice(0, 10) + start.slice(10);
    if (onDay(r, dayOf(at))) return at;
  }
  return start;
}

/** What a page says about repeating, taken only as far as it makes sense. "phoenix" was every half hour, before there was a choice. */
export function readRepeat(j: Record<string, unknown>): Repeat {
  const kind = j.repeat === 'phoenix' ? 'minutes' : j.repeat;
  if (kind !== 'weekly' && kind !== 'daily' && kind !== 'minutes') return {};
  const out: Repeat = { repeat: kind };
  if (kind === 'weekly') return out;
  const days = Array.isArray(j.days) ? [...new Set(j.days.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
  if (days.length > 0 && days.length < 7) out.days = days;
  if (kind === 'daily') return out;
  out.every = EVERY.find((x) => x === j.every) ?? 30;
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (typeof j.from === 'string' && typeof j.to === 'string' && time.test(j.from) && time.test(j.to) && j.from !== j.to) { out.from = j.from; out.to = j.to; }
  return out;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const clock = (t: string): string => {
  const h = Number(t.slice(0, 2)), m = t.slice(3, 5);
  return `${h % 12 || 12}${m === '00' ? '' : `:${m}`} ${h < 12 ? 'AM' : 'PM'}`;
};
function daysText(days: readonly number[]): string {
  const key = [...days].sort().join('');
  if (key === '12345') return 'on weekdays';
  if (key === '06') return 'on weekends';
  const names = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => `${DAY_NAMES[d]}s`);
  return `on ${names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`}`;
}

/** In words: "every 30 minutes from 6 PM to 11 PM, on weekdays". */
export function repeatText(r: Repeat & { start: string }): string {
  if (r.repeat === 'weekly') return `every ${DAY_NAMES[dayOf(r.start)]} at the same time`;
  const on = r.days?.length ? daysText(r.days) : '';
  if (r.repeat === 'daily') return `${on || 'every day'} at the same time`;
  if (r.repeat !== 'minutes') return '';
  const every = r.every ?? 30;
  return `every ${every === 60 ? 'hour' : every > 60 ? `${every / 60} hours` : `${every} minutes`}${r.from && r.to ? ` from ${clock(r.from)} to ${clock(r.to)}` : ''}${on ? `, ${on}` : ''}`;
}

/** In no more than a word: "2H" for the mark in the list, where a bare number is minutes, and "2 hours" for the pill on its page. */
export function repeatShort(r: Repeat): { mark: string; words: string } {
  if (r.repeat === 'weekly') return { mark: 'W', words: 'Weekly' };
  if (r.repeat === 'daily') return { mark: 'D', words: 'Daily' };
  const every = r.every ?? 30;
  if (every < 60) return { mark: String(every), words: `${every} min` };
  return every === 60 ? { mark: 'H', words: 'Hourly' } : { mark: `${every / 60}H`, words: `${every / 60} hours` };
}
