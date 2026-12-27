import { describe, expect, it } from 'vitest';
import { Directory, issueBody, makeMeta, type FetchLike } from '../src/directory/github';

const base = { name: 'Club', director: 'Ido', timeZone: 'UTC', capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Expert'] };
const NOW = Date.parse('2027-03-01T12:00:00Z');

/** GitHub's list of issues, in pages, by state and either way round. */
function github(bodies: { body: string; state?: string }[]) {
  const issues = bodies.map((b, k) => ({ number: k + 1, node_id: `N${k + 1}`, title: '', state: 'open', state_reason: null, comments: 0, user: { login: 'ido' }, html_url: '', ...b }));
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    const u = new URL(url); calls.push(u.search);
    const q = u.searchParams; const page = Number(q.get('page') ?? 1);
    const all = issues.filter((i) => q.get('state') !== 'open' || i.state === 'open');
    if (q.get('direction') !== 'asc') all.reverse();
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => (u.pathname.endsWith('/issues') ? all.slice((page - 1) * 100, page * 100) : []) };
  };
  return { fetcher: fetcher as unknown as FetchLike, calls };
}
const at = (start: string, more = {}): { body: string } => ({ body: issueBody(makeMeta({ ...base, start, ...more } as never)) });

describe('a tournament made long before many others', () => {
  const crowd = Array.from({ length: 650 }, () => at('2027-03-05T10:00', { name: 'Crowd' }));

  it('is still on the list, once', async () => {
    const gh = github([at('2027-03-01T18:00', { name: 'Friday Club' }), ...crowd]);
    const l = await new Directory('club/bridge', null, gh.fetcher).list(NOW);
    expect(l.filter((x) => x.meta.name === 'Friday Club')).toHaveLength(1);
    expect(l[0]!.meta.name).toBe('Friday Club'); // soonest first, whenever it was made
    expect(new Set(l.map((x) => x.number)).size).toBe(651);
  });

  it('still has its next week made', async () => {
    const gh = github([at('2027-03-01T09:00', { repeat: 'weekly' }), ...crowd]);
    const d = new Directory('club/bridge', null, gh.fetcher);
    await d.list(NOW);
    expect(d.due).toEqual([1]);
  });

  it('costs one more look when what is over has been closed, and none on a short list', async () => {
    const closed = { body: at('2027-02-01T10:00').body, state: 'closed' };
    const gh = github([...Array.from({ length: 900 }, () => closed), ...crowd.slice(0, 300)]);
    await new Directory('club/bridge', null, gh.fetcher).list(NOW);
    expect(gh.calls.filter((c) => c.includes('state=open')).length).toBe(1);
    const small = github(crowd.slice(0, 250));
    await new Directory('club/bridge', null, small.fetcher).list(NOW);
    expect(small.calls.some((c) => c.includes('state=open'))).toBe(false);
  });
});
