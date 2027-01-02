import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { nextTime as relayNext } from '../relay/worker.js';
import { allowed, firstStart, nextTime, onAllowedDay, readRepeat, repeatShort, repeatText, type Repeat } from '../src/directory/repeat';
import { Directory, issueBody, makeMeta, nextInSeries, parseMeta, seriesDue, staleTournaments, visibleInList, type FetchLike } from '../src/directory/github';

const meta = makeMeta({
  name: 'Phoenix', director: 'Ido', start: '2027-01-05T13:15', timeZone: 'America/New_York',
  capacity: 16, rounds: 2, boardsPerRound: 2, levels: ['Beginner', 'Expert'], repeat: 'minutes', every: 30,
} as never);
const T = Date.parse(meta.startUtc);
const MIN = 60_000;
const at = (min: number): string => new Date(T + min * MIN).toISOString();

/** GitHub with the relay in front of it, both over the same tournaments. */
function world(owner = 'ixm7') {
  type Issue = { number: number; node_id: string; title: string; body: string; state: string; state_reason: string | null; comments: number; user: { login: string }; html_url: string; created_at: string };
  const issues: Issue[] = [];
  const said = new Map<number, unknown[]>();
  const log: string[] = [];
  const make = (login: string, title: string, body: string): Issue => {
    const n = issues.length + 1;
    const x = { number: n, node_id: `N${n}`, title, body, state: 'open', state_reason: null, comments: 0, user: { login }, html_url: '', created_at: new Date(T - 1e8 + n).toISOString() };
    issues.push(x);
    return x;
  };
  const github = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url); const method = init.method ?? 'GET';
    const token = /Bearer (\w+)/.exec(new Headers(init.headers).get('Authorization') ?? '')?.[1];
    const login = token === 'relay' ? owner : token;
    if (method !== 'GET') log.push(`${method} ${u.pathname}`);
    if (u.pathname === '/user') return Response.json({ login });
    if (u.pathname === '/graphql') { log.push(`delete ${JSON.parse(String(init.body)).variables.id}`); return Response.json({ data: {} }); }
    const one = /\/issues\/(\d+)(\/comments)?$/.exec(u.pathname);
    if (one?.[2]) {
      const n = Number(one[1]);
      if (method === 'POST') { said.set(n, [...(said.get(n) ?? []), { id: 99, user: { login }, body: JSON.parse(String(init.body)).body, created_at: new Date().toISOString() }]); issues[n - 1]!.comments++; return Response.json({}, { status: 201 }); }
      return Response.json(said.get(n) ?? []);
    }
    if (one) {
      const x = issues[Number(one[1]) - 1]!;
      if (method === 'PATCH' && login !== x.user.login && login !== owner) return Response.json({ message: 'no' }, { status: 403 });
      if (method === 'PATCH') Object.assign(x, JSON.parse(String(init.body)));
      return Response.json(x);
    }
    if (u.pathname.endsWith('/comments')) return Response.json([]);
    if (method === 'POST') { const b = JSON.parse(String(init.body)); return Response.json(make(login!, b.title, b.body), { status: 201 }); }
    return Response.json([...issues].reverse());
  };
  vi.stubGlobal('fetch', github);
  vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {}, delete: async () => true } });
  const relay = (issue: number): Promise<Response> => worker.fetch(new Request('https://api.bridgebreak.org/act', {
    method: 'POST', headers: { Origin: 'https://www.bridgebreak.org', 'Content-Type': 'application/json', 'CF-Connecting-IP': String(Math.random()) }, body: JSON.stringify({ act: 'repeat', issue }),
  }), { GITHUB_TOKEN: 'relay', REPO: 'ixm7/BTO', ALLOWED_ORIGINS: 'https://www.bridgebreak.org' }, { waitUntil: () => {} });
  const fetcher = async (url: string, init: RequestInit = {}): Promise<Response> => (url.endsWith('/act') ? relay(JSON.parse(String(init.body)).issue) : github(url.replace('https://api.bridgebreak.org', 'https://api.github.com'), init));
  const page = (token: string | null, viaRelay: boolean): Directory => new Directory('ixm7/BTO', token, fetcher as unknown as FetchLike,
    viaRelay ? { url: 'https://api.bridgebreak.org', login: 'ixm7', key: 'k'.repeat(40), name: 'P' } : null);
  const enter = (n: number): void => { said.set(n, [{ id: 1, user: { login: 'ann' }, body: '/register Ann', created_at: new Date(T - 5 * MIN).toISOString() }]); issues[n - 1]!.comments = 1; };
  const say = (n: number, body: string, when: number): void => { said.set(n, [...(said.get(n) ?? []), { id: 500 + n, user: { login: 'ann' }, body, created_at: new Date(when).toISOString() }]); issues[n - 1]!.comments++; };
  return { issues, log, make, relay, page, enter, fetcher, say };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const clock = (t: number): void => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(t); };

describe('a tournament that repeats by the minute', () => {
  it('comes back half an hour later, at its own minutes of the hour', () => {
    expect(nextTime(meta, T + 1000)).toEqual({ start: '2027-01-05T13:45', startUtc: at(30) });
    /* Nobody came all night: the first visitor finds the coming one, not a string of old ones. */
    expect(nextTime(meta, T + 700 * MIN).startUtc).toBe(at(720));
    /* With no more than a couple of minutes to go, the one after. */
    expect(nextTime(meta, T + 719 * MIN).startUtc).toBe(at(750));
    for (const m of [0, 1, 29, 30, 31, 95, 700, 719, 100_000]) expect(relayNext(meta, T + m * MIN)).toEqual(nextTime(meta, T + m * MIN));
  });

  it('keeps wall-clock and real time together across a change of clocks and past midnight', () => {
    const night = makeMeta({ ...meta, start: '2026-11-01T01:45' } as never);
    let m = night;
    for (let i = 0; i < 60; i++) {
      const n = nextInSeries(m, 9, Date.parse(m.startUtc) + 1000);
      expect(Date.parse(n.startUtc) - Date.parse(m.startUtc)).toBe(30 * MIN);
      expect(n.start.slice(14)).toMatch(/^(15|45)$/);
      m = n;
    }
    expect(m.start.slice(0, 10)).toBe('2026-11-02');
  });

  it('starts, unless told otherwise, at the coming quarter past or to', () => {
    const f = (utc: string, tz = 'America/New_York'): string => firstStart({ repeat: 'minutes', every: 30 }, tz, Date.parse(utc), 15);
    expect(f('2026-12-27T12:06:00Z')).toBe('2026-12-27T07:15');
    expect(f('2026-12-27T12:10:00Z')).toBe('2026-12-27T07:15');
    expect(f('2026-12-27T12:11:00Z')).toBe('2026-12-27T07:45');
    expect(f('2026-12-28T04:50:00Z')).toBe('2026-12-28T00:15'); // over midnight
    expect(f('2026-12-27T12:06:00Z', 'Asia/Kathmandu')).toBe('2026-12-27T18:15');
  });

  it('is written on the page and read back', () => {
    expect(parseMeta(issueBody(meta))!).toMatchObject({ repeat: 'minutes', every: 30 });
    expect(issueBody(meta)).toContain('| **Repeats** | Every 30 minutes |');
    /* As it was written before there was a choice. */
    expect(parseMeta(issueBody(meta).replace('"minutes"', '"phoenix"').replace(/ "every": 30,\n/, ''))).toMatchObject({ repeat: 'minutes', every: 30 });
  });

  it('is moved on by the relay if nobody entered, and copied if somebody did', async () => {
    const w = world(); w.make('ixm7', '🂡 Phoenix', issueBody(meta));
    clock(T - MIN); expect((await w.relay(1)).status).toBe(409);
    clock(T + 1000);
    expect(await (await w.relay(1)).json()).toMatchObject({ number: 1, moved: true });
    expect(w.issues).toHaveLength(1);
    expect(parseMeta(w.issues[0]!.body)!.startUtc).toBe(at(30));
    expect(w.issues[0]!.body).toContain('| **Start** | 2027-01-05 13:45');
    expect((await w.relay(1)).status).toBe(409); // not again before its time
    w.enter(1); clock(T + 30 * MIN + 1000);
    expect(await (await w.relay(1)).json()).toMatchObject({ number: 2 });
    expect(parseMeta(w.issues[1]!.body)).toMatchObject({ startUtc: at(60), seriesId: 1, repeat: 'minutes' });
    expect(parseMeta(w.issues[0]!.body)!.startUtc).toBe(at(30));
    expect(await (await w.relay(1)).json()).toMatchObject({ existed: true, number: 2 });
  });

  it('is only ever the owner\'s', async () => {
    const w = world(); w.make('someone', '🂡 Phoenix', issueBody(meta));
    clock(T + 1000); expect((await w.relay(1)).status).toBe(403);
    expect(w.issues).toHaveLength(1);
  });

  it('is kept going by any visitor through the relay, or by the owner\'s own page without it', async () => {
    const w = world(); w.make('ixm7', '🂡 Phoenix', issueBody(meta));
    clock(T + 1000);
    const visitor = w.page(null, true); await visitor.list();
    expect(await visitor.continueSeries()).toBe(1);
    expect(parseMeta(w.issues[0]!.body)!.startUtc).toBe(at(30));
    clock(T + 31 * MIN);
    const other = w.page('bob', false); await other.list();
    expect(await other.continueSeries()).toBe(0); // it would become theirs
    const owner = w.page('ixm7', false); await owner.list();
    const before = owner.timeOf(1);
    expect(await owner.continueSeries()).toBe(1);
    expect(parseMeta(w.issues[0]!.body)!.startUtc).toBe(at(60));
    await owner.list(); expect(owner.timeOf(1)).not.toBe(before);
    w.enter(1); clock(T + 61 * MIN); await owner.list();
    expect(await owner.continueSeries()).toBe(1);
    expect(w.issues.map((x) => parseMeta(x.body)!.startUtc)).toEqual([at(60), at(90)]);
  });

  it('is on the list at once, though the list GitHub gives is still the old one', async () => {
    for (const entered of [false, true]) {
      const w = world(); w.make('ixm7', '🂡 Phoenix', issueBody(meta));
      if (entered) w.enter(1);
      clock(T + (entered ? 10 * 24 * 60 : 0) * MIN + 1000);
      const old = JSON.stringify(w.issues);
      let stale = true;
      const d = new Directory('ixm7/BTO', null, (async (url: string, init?: RequestInit) => (stale && /\/issues\?/.test(url)
        ? Response.json(JSON.parse(old)) : w.fetcher(url, init))) as unknown as FetchLike, { url: 'https://api.bridgebreak.org', login: 'v', key: 'k'.repeat(40), name: 'V' });
      const soon = async (): Promise<string[]> => (await d.list()).filter((l) => Date.parse(l.meta.startUtc) > Date.now()).map((l) => `${l.number} ${l.meta.startUtc}`);
      expect(await soon()).toEqual([]);
      expect(await d.continueSeries()).toBe(1);
      const now = await soon();
      expect(now).toHaveLength(1);
      expect(now[0]!.split(' ')[0]).toBe(entered ? '2' : '1');
      stale = false;
      expect(await soon()).toEqual(now); // just as GitHub has it, and once
    }
  });

  it('is never swept away before its next one is up', async () => {
    const w = world(); w.make('ixm7', '🂡 Phoenix', issueBody(meta));
    clock(T + 3 * 24 * 60 * MIN);
    const d = w.page('ixm7', false);
    expect(await d.list()).toEqual([]); // nobody needs to see that nobody came
    expect(d.abandoned).toEqual([]);
    expect(d.due).toEqual([1]);
    const f = [{ issue: { number: 1, state: 'open' }, meta }];
    expect(staleTournaments(f, T + 30 * 24 * 60 * MIN)).toEqual([]);
    expect(visibleInList({ status: 'cancelled', meta }, T + MIN)).toBe(false);
  });

  it('stops when told to, without being sent back in time', async () => {
    const w = world(); w.make('ixm7', '🂡 Phoenix', issueBody(meta));
    clock(T - MIN);
    const d = w.page('ixm7', false); const old = (await d.list())[0]!;
    clock(T + 1000); await w.relay(1);
    await d.stopRepeating(old);
    const now = parseMeta(w.issues[0]!.body)!;
    expect(now.repeat).toBeUndefined();
    expect(now.startUtc).toBe(at(30));
    expect(seriesDue([{ issue: { number: 1, state: 'open' }, meta: now }], T + 40 * MIN)).toEqual([]);
  });

  it('is deleted for good, the one already played included', async () => {
    const w = world(); w.make('ixm7', '🂡 Phoenix', issueBody(meta)); w.enter(1);
    clock(T + 1000); await w.relay(1);
    const d = w.page('ixm7', false); const l = (await d.list()).find((x) => x.number === 2)!;
    expect(await d.deleteAll(l)).toEqual({ deleted: 1, closed: 0 });
    expect(w.log).toContain('delete N2');
    expect(parseMeta(w.issues[0]!.body)!.repeat).toBeUndefined(); // so it cannot rise again
  });
});

describe('hours and days', () => {
  const make = (r: Repeat, start: string, timeZone = 'America/New_York') => makeMeta({ ...base, ...r, start, timeZone } as never);
  const base = { name: 'X', director: 'Ido', capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Expert'] };
  const run = (r: Repeat, start: string, n: number): string[] => {
    const out: string[] = []; let m = make(r, start);
    for (let k = 0; k < n; k++) { const now = Date.parse(m.startUtc) + 1000; const next = nextTime(m, now); expect(relayNext(m, now)).toEqual(next); m = { ...m, ...next }; out.push(m.start); }
    return out;
  };

  it('stops for the night and starts again', () => {
    expect(run({ repeat: 'minutes', every: 60, from: '18:00', to: '20:00' }, '2027-01-05T18:00', 4)).toEqual(['2027-01-05T19:00', '2027-01-05T20:00', '2027-01-06T18:00', '2027-01-06T19:00']);
    /* A start at quarter past keeps to it, and the last is not after the last hour. */
    expect(run({ repeat: 'minutes', every: 30, from: '18:00', to: '19:00' }, '2027-01-05T18:15', 3)).toEqual(['2027-01-05T18:45', '2027-01-06T18:15', '2027-01-06T18:45']);
    expect(run({ repeat: 'minutes', every: 15 }, '2027-01-05T23:30', 3)).toEqual(['2027-01-05T23:45', '2027-01-06T00:00', '2027-01-06T00:15']);
  });

  it('every few hours keeps to the clock on the wall when the clocks change', () => {
    expect(run({ repeat: 'minutes', every: 120, from: '18:00', to: '23:00' }, '2027-01-05T18:00', 4)).toEqual(['2027-01-05T20:00', '2027-01-05T22:00', '2027-01-06T18:00', '2027-01-06T20:00']);
    expect(run({ repeat: 'minutes', every: 180, from: '18:00', to: '02:00' }, '2027-01-05T18:15', 3)).toEqual(['2027-01-05T21:15', '2027-01-06T00:15', '2027-01-06T18:15']);
    for (const start of ['2027-03-13T22:00', '2027-11-06T22:00']) {
      const got = run({ repeat: 'minutes', every: 240 }, start, 8);
      expect(got.map((x) => x.slice(11))).toEqual([2, 6, 10, 14, 18, 22, 2, 6].map((x) => `${String(x).padStart(2, '0')}:00`).filter((x, i) => !(start.includes('-03-') && i === 0)).concat(start.includes('-03-') ? ['10:00'] : []));
    }
    expect(run({ repeat: 'minutes', every: 120 }, '2027-04-03T22:30', 2).length).toBe(2);
  });

  it('has a mark for the list and a word for the page', () => {
    const f = (r: Repeat): string => Object.values(repeatShort(r)).join(' ');
    expect([15, 30, 60, 120, 180, 240].map((every) => f({ repeat: 'minutes', every } as Repeat))).toEqual(['15 15 min', '30 30 min', 'H Hourly', '2H 2 hours', '3H 3 hours', '4H 4 hours']);
    expect([f({ repeat: 'daily' }), f({ repeat: 'weekly' })]).toEqual(['D Daily', 'W Weekly']);
    expect(repeatText({ repeat: 'minutes', every: 120, from: '18:00', to: '23:00', start: '2027-01-08T19:30' })).toBe('every 2 hours from 6 PM to 11 PM');
  });

  it('runs past midnight as part of the evening it began', () => {
    /* Fridays (Jan 8), 10 PM to 1 AM. */
    expect(run({ repeat: 'minutes', every: 60, from: '22:00', to: '01:00', days: [5] }, '2027-01-08T22:00', 5))
      .toEqual(['2027-01-08T23:00', '2027-01-09T00:00', '2027-01-09T01:00', '2027-01-15T22:00', '2027-01-15T23:00']);
  });

  it('every day, or on the days asked for, by the clock on the wall', () => {
    expect(run({ repeat: 'daily' }, '2027-03-13T19:30', 2)).toEqual(['2027-03-14T19:30', '2027-03-15T19:30']);
    const m = make({ repeat: 'daily' }, '2027-03-13T19:30');
    expect(Date.parse(nextTime(m, Date.parse(m.startUtc) + 1).startUtc) - Date.parse(m.startUtc)).toBe(23 * 3600_000); // the clocks go forward
    expect(run({ repeat: 'daily', days: [1, 2, 3, 4, 5] }, '2027-01-07T19:30', 3)).toEqual(['2027-01-08T19:30', '2027-01-11T19:30', '2027-01-12T19:30']);
    expect(run({ repeat: 'weekly' }, '2027-01-07T19:30', 2)).toEqual(['2027-01-14T19:30', '2027-01-21T19:30']);
  });

  it('agrees between the site and the relay whatever is asked for', () => {
    let seed = 7; const rnd = (n: number): number => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let k = 0; k < 800; k++) {
      const hh = (): string => `${String(rnd(24)).padStart(2, '0')}:00`;
      const r = readRepeat({ repeat: ['minutes', 'daily', 'weekly'][rnd(3)], every: [15, 30, 60, 120, 180, 240][rnd(6)], days: [0, 1, 2, 3, 4, 5, 6].filter(() => rnd(2)), ...(rnd(2) ? { from: hh(), to: hh() } : {}) });
      const m = make(r, `2027-0${1 + rnd(9)}-1${rnd(10)}T${hh().slice(0, 2)}:${['00', '15', '30', '45'][rnd(4)]}`, ['America/New_York', 'Asia/Kathmandu', 'Australia/Sydney', 'UTC'][rnd(4)]);
      const now = Date.parse(m.startUtc) + rnd(20 * 24 * 3600) * 1000;
      const next = nextTime(m, now);
      expect(relayNext(m, now)).toEqual(next);
      expect(Date.parse(next.startUtc)).toBeGreaterThan(now);
      expect(allowed(m, next.start)).toBe(true);
      expect(makeMeta({ ...m, start: next.start } as never).startUtc).toBe(next.startUtc);
      expect(parseMeta(issueBody(m))).toMatchObject(r);
    }
  });

  it('opens the form on a time the rule allows', () => {
    const now = Date.parse('2026-12-27T12:06:00Z'); // Sunday, 7:06 AM in New York
    const f = (r: Repeat, minute: number): string => firstStart({ repeat: 'minutes', ...r }, 'America/New_York', now, minute);
    expect(f({ every: 60 }, 0)).toBe('2026-12-27T08:00');
    expect(f({ every: 15 }, 15)).toBe('2026-12-27T07:15');
    expect(f({ every: 30, from: '18:00', to: '23:00' }, 15)).toBe('2026-12-27T18:15');
    expect(f({ every: 60, from: '18:00', to: '23:00', days: [1] }, 0)).toBe('2026-12-28T18:00');
    expect(onAllowedDay({ repeat: 'daily', days: [2] }, '2026-12-27T19:30')).toBe('2026-12-29T19:30');
  });

  it('says it in words', () => {
    const t = (r: Repeat): string => repeatText({ ...r, start: '2027-01-08T19:30' });
    expect(t({ repeat: 'weekly' })).toBe('every Friday at the same time');
    expect(t({ repeat: 'daily' })).toBe('every day at the same time');
    expect(t({ repeat: 'daily', days: [1, 2, 3, 4, 5] })).toBe('on weekdays at the same time');
    expect(t({ repeat: 'daily', days: [0, 3, 6] })).toBe('on Wednesdays, Saturdays and Sundays at the same time');
    expect(t({ repeat: 'minutes', every: 60 })).toBe('every hour');
    expect(t({ repeat: 'minutes', every: 15, from: '18:00', to: '23:00', days: [0, 6] })).toBe('every 15 minutes from 6 PM to 11 PM, on weekends');
  });
});

describe('another director\'s', () => {
  const daily = makeMeta({ name: 'Ann\'s', director: 'Ann', start: '2027-01-05T13:15', timeZone: 'America/New_York', capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Expert'], repeat: 'daily' } as never);

  it('stays theirs when the relay makes the next, and stops when they say', async () => {
    const w = world(); w.make('ann', '🂡 Ann\'s', issueBody(daily)); w.enter(1);
    clock(T + 1000);
    expect(await (await w.relay(1)).json()).toMatchObject({ number: 2 });
    expect(w.issues[1]!.user.login).toBe('ixm7');
    const ann = w.page('ann', true);
    const l = (await ann.list()).find((x) => x.number === 2)!;
    expect(l).toMatchObject({ initiatorLogin: 'ann', author: 'ixm7' });
    await ann.stopRepeating(l);
    expect((await ann.get(2)).meta.repeat).toBeUndefined();
    clock(T + 24 * 60 * MIN + 1000);
    expect(await (await w.relay(2)).json()).toMatchObject({ stopped: true });
    expect(parseMeta(w.issues[1]!.body)!.repeat).toBeUndefined();
    expect(w.issues).toHaveLength(2);
  });

  it('cannot be stopped by a stranger, nor made to look like the owner\'s', async () => {
    const w = world(); w.make('ixm7', '🂡 Ann\'s', issueBody({ ...daily, by: 'ann' }));
    clock(T - MIN);
    const bob = w.page('bob', true); await bob.stopRepeating((await bob.list())[0]!);
    clock(T + 1000);
    expect(await (await w.relay(1)).json()).toMatchObject({ number: 2 });
    expect(parseMeta(w.issues[1]!.body)).toMatchObject({ repeat: 'daily', by: 'ann' });
    w.make('bob', '🂡 Fast', issueBody({ ...meta, by: 'ixm7' }));
    expect((await w.relay(3)).status).toBe(403);
  });
});

describe('the coming one of a series, shown before it is put up', () => {
  it('is what the relay then makes, on the same page or on a new one, and is taken for neither', async () => {
    for (const entered of [false, true]) {
      const w = world(); clock(T + 95 * MIN);
      w.make('ixm7', 'Phoenix', issueBody(meta));
      if (entered) w.enter(1);
      const d = w.page(null, true);
      const listed = await d.list();
      expect(listed.some((l) => l.promised)).toBe(false);
      expect(d.promised).toHaveLength(1);
      const p = d.promised[0]!;
      expect(p).toMatchObject({ promised: true, status: 'upcoming', number: entered ? -1 : 1, registrations: [] });
      expect(await d.continueSeries()).toBe(1);
      const real = (await d.list()).find((l) => l.status === 'upcoming')!;
      expect(real.meta).toEqual(p.meta);
      expect(real.number).toBe(entered ? 2 : 1);
      expect(d.promised).toHaveLength(0);
      vi.useRealTimers(); vi.unstubAllGlobals();
    }
  });

  it('is not promised once the series is stopped or deleted', async () => {
    const w = world(); clock(T + 95 * MIN);
    const { repeat: _r, every: _e, ...once } = meta;
    w.make('ixm7', 'Stopped', issueBody(once as never));
    Object.assign(w.make('ixm7', 'Closed', issueBody(meta)), { state: 'closed', state_reason: 'not_planned' });
    const d = w.page(null, true);
    await d.list();
    expect(d.promised).toHaveLength(0);
  });

  it('is on the list of the last visit, brought up to now without asking anybody', async () => {
    const w = world(); clock(T - 10 * MIN);
    w.make('ixm7', 'Phoenix', issueBody(meta));
    const { repeat: _r, every: _e, ...once } = meta;
    w.make('ixm7', 'Later', issueBody({ ...once, name: 'Later', startUtc: at(3000) } as never));
    w.make('ixm7', 'Soon', issueBody({ ...once, name: 'Soon', startUtc: at(5) } as never));
    const d = w.page(null, true);
    const seen = await d.list();
    const kept = JSON.parse(JSON.stringify(d.keepsake(new Set(seen.map((l) => l.number)))));
    expect((await d.recall(kept)).map((l) => [l.meta.name, l.meta.startUtc, !!l.promised])).toEqual([
      ['Phoenix', at(0), false], ['Soon', at(5), false], ['Later', at(3000), false]]);
    clock(T + 95 * MIN); // "Soon" has begun: what became of it is not known
    expect((await d.recall(kept)).map((l) => [l.meta.name, l.meta.startUtc, !!l.promised])).toEqual([
      ['Phoenix', at(120), true], ['Later', at(3000), false]]);
    expect(await d.recall([])).toEqual([]);
  });
});

describe('the list, while its entries are still being read', () => {
  it('does not put up a tournament that was given up on, however often it is read, and keeps one being played', async () => {
    const w = world(); clock(T + 5 * MIN);
    const { repeat: _r, every: _e, ...once } = meta;
    for (const name of ['Given Up', 'Playing']) { w.make('ixm7', name, issueBody({ ...once, name } as never)); }
    w.enter(1); w.enter(2);
    w.say(1, '/abandoned', T + 2 * MIN);
    const seen: string[][] = [];
    const running = (ls: { status: string; meta: { name: string } }[]): string[] => ls.filter((l) => l.status === 'in progress').map((l) => l.meta.name);
    for (let k = 0; k < 3; k++) expect(running(await w.page(null, true).list(Date.now(), (ls) => { seen.push(running(ls)); }))).toEqual(['Playing']);
    expect(seen.flat()).not.toContain('Given Up');
    /* The first read of all does not know yet; after that it never leaves the page. */
    expect(seen.filter((x) => !x.length)).toHaveLength(1);
  });
});
