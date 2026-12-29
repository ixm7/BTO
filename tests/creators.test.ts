import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { _test } from '../relay/worker.js';
import { Directory, issueBody, makeMeta, parseMeta, playerTag, type FetchLike } from '../src/directory/github';

const NOW = Date.parse('2027-01-04T15:00:00Z');
const OWNER = 'github_pat_owner000000000000000', OTHER = 'github_pat_other000000000000000';
const ANN = 'ann@example.com||482915';
const meta = (over = {}): ReturnType<typeof makeMeta> => makeMeta({
  name: 'Ann\u2019s Club', director: 'Whoever', start: '2027-01-05T19:30', timeZone: 'America/New_York', levels: ['Beginner', 'Expert'],
  capacity: 16, boardsPerRound: 2, rounds: 4, idleTimeoutSec: 60, scoring: 'imps', batch: 'abcdef12', ...over,
} as never);

interface Issue { number: number; node_id: string; title: string; body: string; state: string; state_reason: string | null; comments: number; labels: { name: string }[]; user: { login: string }; html_url: string; created_at: string }
/** GitHub, as far as the relay sees it, with the relay in front of it. */
function world(secret = 's'.repeat(32)) {
  const issues: Issue[] = [], said = new Map<number, { user: { login: string }; body: string; created_at: string }[]>();
  const github = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url), method = init.method ?? 'GET', b = init.body ? JSON.parse(String(init.body)) : {};
    const auth = new Headers(init.headers).get('Authorization') ?? '';
    if (u.pathname === '/user') return auth.endsWith(OWNER) ? Response.json({ login: 'ixm7' }) : auth.endsWith(OTHER) ? Response.json({ login: 'mallory' }) : Response.json({}, { status: 401 });
    if (u.pathname === '/graphql') return Response.json({ errors: [{ message: 'no' }] });
    const one = /\/issues\/(\d+)(\/comments)?$/.exec(u.pathname);
    if (one) {
      const x = issues[Number(one[1]) - 1]!;
      if (one[2]) {
        if (method === 'GET') return Response.json(said.get(x.number) ?? []);
        said.set(x.number, [...(said.get(x.number) ?? []), { user: { login: 'ixm7' }, body: b.body, created_at: new Date().toISOString() }]); x.comments++;
        return Response.json({}, { status: 201 });
      }
      if (method === 'PATCH') Object.assign(x, b);
      return Response.json(x);
    }
    if (u.pathname.endsWith('/comments')) return Response.json([]);
    if (method === 'POST') {
      const n = issues.length + 1;
      const x: Issue = { number: n, node_id: `N${n}`, title: b.title, body: b.body, state: 'open', state_reason: null, comments: 0, labels: (b.labels ?? []).map((name: string) => ({ name })), user: { login: 'ixm7' }, html_url: `https://github.com/ixm7/BTO/issues/${n}`, created_at: new Date().toISOString() };
      issues.push(x); return Response.json(x, { status: 201 });
    }
    const label = u.searchParams.get('labels');
    return Response.json([...issues].reverse().filter((x) => (!label || x.labels.some((l) => l.name === label)) && (u.searchParams.get('state') === 'all' || x.state === 'open')));
  };
  vi.stubGlobal('fetch', github);
  vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {}, delete: async () => true } });
  let ip = 0;
  const fetcher = ((url: string, init: RequestInit = {}) => (url.startsWith('https://api.bridgebreak.org')
    ? worker.fetch(new Request(url, { ...init, headers: { ...init.headers as object, Origin: 'https://www.bridgebreak.org', 'CF-Connecting-IP': `ip${ip++}` } }),
      { GITHUB_TOKEN: 'relay', REPO: 'ixm7/BTO', LOCK_SECRET: secret }, { waitUntil: () => {} })
    : github(url, init))) as unknown as FetchLike;
  const page = (key: string, code = '', token: string | null = null): Directory => new Directory('ixm7/BTO', token, fetcher,
    { url: 'https://api.bridgebreak.org', login: 'ixm7', key: key.repeat(43).slice(0, 43), name: `Player ${key}`, code });
  return { issues, said, page, owner: page('o', '', OWNER) };
}
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the creators list', () => {
  it('is the owner\u2019s alone to see and change', async () => {
    const w = world();
    for (const d of [w.page('m', '', OTHER), w.page('m'), w.page('m', ANN)]) {
      await expect(d.creators()).rejects.toThrow('Only the owner');
      await expect(d.creators('add', ANN)).rejects.toThrow('Only the owner');
    }
    expect(w.issues).toHaveLength(0);
    expect(await w.owner.creators('add', ' Ann@Example.com || 482915 ')).toEqual([ANN]);
    expect(await w.owner.creators('add', 'bob@example.com||111222')).toEqual([ANN, 'bob@example.com||111222']);
    expect(await w.owner.creators('add', 'ann@example.com||999999')).toEqual(['ann@example.com||999999', 'bob@example.com||111222']); // in place of the old one
    expect(await w.owner.creators('remove', 'bob@example.com||111222')).toEqual(['ann@example.com||999999']);
    expect(w.issues).toHaveLength(1);
  });
  it('gives nothing away on the public page', async () => {
    const w = world(); await w.owner.creators('add', ANN);
    const size = w.issues[0]!.body.length;
    expect(JSON.stringify(w.issues)).not.toMatch(/ann|example|482915/i);
    await w.owner.creators('add', 'bob@example.com||111222');
    expect(w.issues[0]!.body).toHaveLength(size);
    expect(parseMeta(w.issues[0]!.body)).toBeNull(); // and is no tournament
  });
  it('is not taken for empty, nor written over, when it cannot be read', async () => {
    const w = world(); await w.owner.creators('add', ANN);
    const body = w.issues[0]!.body;
    const issues = w.issues.slice();
    const other = world('t'.repeat(32)); other.issues.push(...issues);
    await expect(other.owner.creators('add', 'bob@example.com||111222')).rejects.toThrow('LOCK_SECRET');
    expect(other.issues[0]!.body).toBe(body);
  });
  it('does not tire of somebody waiting for approval, who then gets in', async () => {
    const w = world(), dan = w.page('d');
    for (let k = 0; k < 12; k++) expect(await dan.isCreator('dan@example.com||123123')).toBe(false);
    for (let k = 0; k < 7; k++) await dan.isCreator(`dan@example.com||00000${k}`);
    await expect(dan.isCreator('dan@example.com||000009')).rejects.toThrow('Too many');
    expect(await dan.isCreator('dan@example.com||123123')).toBe(false); // still heard
    await w.owner.creators('add', 'dan@example.com||123123');
    expect(await dan.isCreator('dan@example.com||123123')).toBe(true);
  });
  it('wants the whole code, and tires of wrong ones', async () => {
    const w = world(); await w.owner.creators('add', 'cat@example.com||482915');
    expect(await w.page('c').isCreator('cat@example.com||482915')).toBe(true);
    await expect(w.page('c').isCreator('cat@example.com')).rejects.toThrow('six digits');
    for (let k = 0; k < 8; k++) expect(await w.page('c').isCreator(`cat@example.com||00000${k}`)).toBe(false);
    await expect(w.page('c').isCreator('cat@example.com||000009')).rejects.toThrow('Too many');
  });
});

describe('a creator without a GitHub account', () => {
  it('creates, stops, sets boards on and deletes their own, and nobody else\u2019s', async () => {
    const w = world(); await w.owner.creators('add', ANN);
    await expect(w.page('x', 'ann@example.com||482916').create(meta())).rejects.toThrow('not on the list');
    const ann = w.page('a', ANN), eve = w.page('e', ANN);
    const n = await ann.create(meta({ repeat: 'daily', days: [1, 2, 3, 4, 5] }));
    const tag = `~${await playerTag('a'.repeat(43))}`;
    const l = (await ann.list()).find((x) => x.number === n)!;
    expect(l).toMatchObject({ initiatorLogin: tag, status: 'upcoming', meta: { name: 'Ann\u2019s Club', director: 'Player a', by: tag, repeat: 'daily', days: [1, 2, 3, 4, 5], scoring: 'imps', startUtc: '2027-01-06T00:30:00.000Z' } });
    expect(JSON.stringify(w.issues.slice(1))).not.toMatch(/example\.com|482915/);
    for (const act of [(d: Directory) => d.stopRepeating(l), (d: Directory) => d.remove(l), (d: Directory) => d.setBoards(n, [])]) await expect(act(eve)).rejects.toThrow('Only whoever created');
    await ann.stopRepeating(l);
    expect(parseMeta(w.issues[n - 1]!.body)!.repeat).toBeUndefined();
    expect(w.issues[n - 1]!.body).not.toContain('**Repeats**');
    const deal = 'N:AKQJ.T98.765.432 T987.765.432.AKQ 654.432.AKQ.JT98 32.AKQJ.JT98.765';
    await ann.setBoards(n, [deal, deal]);
    expect((await ann.get(n)).boards).toHaveLength(2);
    await expect(ann.setBoards(n, ['--> /start x'])).rejects.toThrow('could not be read');
    expect(await ann.deleteAll(l)).toEqual({ deleted: 0, closed: 1 });
    expect((await ann.list()).some((x) => x.number === n)).toBe(false);
  });
  it('cannot delete one that has been played', async () => {
    const w = world(); await w.owner.creators('add', ANN);
    const ann = w.page('a', ANN), n = await ann.create(meta());
    w.said.set(n, [{ user: { login: 'ixm7' }, body: '<!-- bridge-results\n{}\n-->', created_at: new Date().toISOString() }]); w.issues[n - 1]!.comments = 1;
    await expect(ann.remove({ number: n } as never)).rejects.toThrow('played');
  });
  it('is held to what the form allows', async () => {
    const w = world(); await w.owner.creators('add', ANN);
    const ann = w.page('a', ANN), bad = (over: object): Promise<unknown> => expect(ann.create({ ...meta(), ...over } as never)).rejects.toThrow();
    await bad({ repeat: 'minutes', every: 15 }); await bad({ capacity: 9999 }); await bad({ start: '2026-01-01T10:00' }); await bad({ start: '2031-01-01T10:00' });
    await bad({ timeZone: 'Nowhere/x' }); await bad({ levels: [] }); await bad({ lock: 'x' }); await bad({ name: ' ' });
    const n = await ann.create({ ...meta(), name: 'A --> <!-- x @ixm7', by: 'ixm7', seriesId: 5 } as never);
    const m = parseMeta(w.issues[n - 1]!.body)!;
    expect(m.name).not.toMatch(/[<>@]/); expect(m.by).toMatch(/^~/); expect(m.seriesId).toBeUndefined();
    for (let k = 0; k < 19; k++) await ann.create(meta());
    await expect(ann.create(meta())).rejects.toThrow('already have 20');
  });
  it('gets a page word for word as the app writes one', () => {
    for (const over of [{}, { repeat: 'weekly' }, { repeat: 'daily' }, { repeat: 'daily', days: [0, 6] }, { repeat: 'daily', days: [1, 3] }, { robots: '2/1', scoring: 'matchpoints', levels: ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'World Class'] }, { lock: `v1.${'a'.repeat(32)}.${'b'.repeat(43)}` }]) {
      const body = _test.issueBody(_test.newMeta(meta(over), 'Ann', 'a'.repeat(20), NOW));
      expect(body).toBe(issueBody(parseMeta(body)!));
    }
  });
});
