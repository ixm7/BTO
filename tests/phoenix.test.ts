import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { nextPhoenix as relayNext } from '../relay/worker.js';
import { Directory, firstPhoenix, issueBody, makeMeta, nextInSeries, nextPhoenix, parseMeta, seriesDue, staleTournaments, visibleInList, type FetchLike } from '../src/directory/github';

const meta = makeMeta({
  name: 'Phoenix', director: 'Ido', start: '2027-01-05T13:15', timeZone: 'America/New_York',
  capacity: 16, rounds: 2, boardsPerRound: 2, levels: ['Beginner', 'Expert'], repeat: 'phoenix',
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
    if (one?.[2]) return Response.json(said.get(Number(one[1])) ?? []);
    if (one) {
      const x = issues[Number(one[1]) - 1]!;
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
  const page = (token: string | null, viaRelay: boolean): Directory => new Directory('ixm7/BTO', token,
    (async (url: string, init: RequestInit) => (url.endsWith('/act') ? relay(JSON.parse(String(init.body)).issue) : github(url.replace('https://api.bridgebreak.org', 'https://api.github.com'), init))) as unknown as FetchLike,
    viaRelay ? { url: 'https://api.bridgebreak.org', login: 'ixm7', key: 'k'.repeat(40), name: 'P' } : null);
  const enter = (n: number): void => { said.set(n, [{ id: 1, user: { login: 'ann' }, body: '/register Ann', created_at: new Date(T - 5 * MIN).toISOString() }]); issues[n - 1]!.comments = 1; };
  return { issues, log, make, relay, page, enter };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const clock = (t: number): void => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(t); };

describe('a phoenix tournament', () => {
  it('comes back half an hour later, at its own minutes of the hour', () => {
    expect(nextPhoenix(meta, T + 1000)).toEqual({ start: '2027-01-05T13:45', startUtc: at(30) });
    /* Nobody came all night: the first visitor finds the coming one, not a string of old ones. */
    expect(nextPhoenix(meta, T + 700 * MIN).startUtc).toBe(at(720));
    /* With no more than a couple of minutes to go, the one after. */
    expect(nextPhoenix(meta, T + 719 * MIN).startUtc).toBe(at(750));
    for (const m of [0, 1, 29, 30, 31, 95, 700, 719, 100_000]) expect(relayNext(meta, T + m * MIN)).toEqual(nextPhoenix(meta, T + m * MIN));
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
    const f = (utc: string, tz = 'America/New_York'): string => firstPhoenix(tz, Date.parse(utc));
    expect(f('2026-12-27T12:06:00Z')).toBe('2026-12-27T07:15');
    expect(f('2026-12-27T12:10:00Z')).toBe('2026-12-27T07:15');
    expect(f('2026-12-27T12:11:00Z')).toBe('2026-12-27T07:45');
    expect(f('2026-12-28T04:50:00Z')).toBe('2026-12-28T00:15'); // over midnight
    expect(f('2026-12-27T12:06:00Z', 'Asia/Kathmandu')).toBe('2026-12-27T18:15');
  });

  it('is written on the page and read back', () => {
    expect(parseMeta(issueBody(meta))!.repeat).toBe('phoenix');
    expect(issueBody(meta)).toContain('| **Repeats** | Every half hour |');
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
    expect(parseMeta(w.issues[1]!.body)).toMatchObject({ startUtc: at(60), seriesId: 1, repeat: 'phoenix' });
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
