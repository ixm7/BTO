import { describe, expect, it } from 'vitest';
import { EXTEND_MS, READ_AHEAD_MS, rulesAt, MAX_EXTENSIONS, MIN_PLAYERS, MIN_WAIT_MS, ROBOT_FILL_FROM, SETTLE_MS, SHORTEST_GATHER_FROM, NO_EXTENSIONS_FROM, NO_WAIT_FROM, Directory, makeMeta, issueBody, pinnedRoster, planStart, type RawComment, type TournamentMeta } from '../src/directory/github';

/* Due before the extra minutes went, so the extension rule these tests set out
   is the one it is judged by; see the block on starting on time below. */
const meta: TournamentMeta = makeMeta({
  name: 'Auto', director: 'Ido', start: '2026-12-10T00:00', timeZone: 'UTC',
  capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'World Class'],
} as never);
const T0 = Date.parse(meta.startUtc);
const S = 1000;
const M = 60 * S;
const reg = (who: string, at: number): RawComment => ({ user: { login: who }, body: `/register ${who}`, created_at: new Date(at).toISOString() });
const wd = (who: string, at: number): RawComment => ({ user: { login: who }, body: '/withdraw', created_at: new Date(at).toISOString() });
const players = (n: number, at: number): RawComment[] => Array.from({ length: n }, (_, i) => reg(`p${i}`, at + i));
const later = (at: number) => at + SETTLE_MS;

describe('automatic start', () => {
  it('waits for the start time', () => {
    expect(planStart(meta, players(16, T0 - M), T0 - 1)).toEqual({ kind: 'wait', until: T0, extensions: 0 });
  });

  it('1. starts on time when full — once everyone has had time to see the same comments', () => {
    const cs = players(16, T0 - 10 * M);
    expect(planStart(meta, cs, T0 + 1).kind).toBe('wait');
    expect(planStart(meta, cs, later(T0))).toEqual({ kind: 'start', at: T0 });
  });

  it('2. with fewer than eight, waits a minute, then plays with robots in the empty seats', () => {
    expect(MIN_WAIT_MS).toBe(M);
    expect(planStart(meta, [], T0 + M)).toEqual({ kind: 'wait', until: T0 + MIN_WAIT_MS, extensions: 0 });
    /* Nobody is sent away for being too few — one player is enough to play. */
    for (const n of [1, 2, MIN_PLAYERS - 1]) {
      expect(planStart(meta, players(n, T0 - M), later(T0 + MIN_WAIT_MS))).toEqual({ kind: 'start', at: T0 + MIN_WAIT_MS });
    }
    /* Only an empty entry list is nothing to play. */
    expect(planStart(meta, [], later(T0 + MIN_WAIT_MS))).toEqual({ kind: 'cancel', at: T0 + MIN_WAIT_MS });
    /* And everyone withdrawing is an empty list too. */
    const gone = [...players(3, T0 - M), wd('p0', T0 + M), wd('p1', T0 + M), wd('p2', T0 + M)];
    expect(planStart(meta, gone, later(T0 + MIN_WAIT_MS))).toEqual({ kind: 'cancel', at: T0 + MIN_WAIT_MS });
  });

  it('2→3. reaching the minimum starts it at once when the tables come out even', () => {
    const eighth = T0 + 30 * S;
    const cs = [...players(7, T0 - M), reg('late', eighth)];
    expect(planStart(meta, cs, eighth + 10 * S).kind).toBe('wait');       // still settling
    expect(planStart(meta, cs, later(eighth))).toEqual({ kind: 'start', at: eighth });
  });

  it('2→3. reaching it with an odd number opens the one-minute window from then', () => {
    const when = T0 + 30 * S;
    /* Two arrive together: nine players, so a table would need robots. */
    const cs = [...players(7, T0 - M), reg('x', when), reg('y', when)];
    expect(planStart(meta, cs, when + 30 * S)).toEqual({ kind: 'wait', until: when + EXTEND_MS, extensions: 0 });
    expect(planStart(meta, cs, later(when + EXTEND_MS))).toEqual({ kind: 'start', at: when + EXTEND_MS });
  });

  it('3. short of full: one minute, then starts if nobody else came', () => {
    const cs = players(10, T0 - M);
    expect(planStart(meta, cs, T0 + 30 * S)).toEqual({ kind: 'wait', until: T0 + EXTEND_MS, extensions: 0 });
    expect(planStart(meta, cs, later(T0 + EXTEND_MS))).toEqual({ kind: 'start', at: T0 + EXTEND_MS });
  });

  it('3. each newcomer buys another minute, at most three times', () => {
    /* Nine players throughout: somebody new arrives each minute as somebody
       else drops out, so the tables never come out even and the waiting is
       only ever ended by the cap on extensions. */
    const cs = players(9, T0 - M);
    for (let k = 0; k < 7; k++) {
      const at = T0 + k * M + 30 * S;
      cs.push(reg(`x${k}`, at), wd(k === 0 ? 'p0' : `x${k - 1}`, at));
    }
    const big = { ...meta, capacity: 100 };
    expect(planStart(big, cs, T0 + 2 * M + 10 * S)).toEqual({ kind: 'wait', until: T0 + 3 * M, extensions: 2 });
    const end = T0 + (MAX_EXTENSIONS + 1) * EXTEND_MS;
    expect(MAX_EXTENSIONS).toBe(3);
    expect(planStart(big, cs, later(end))).toEqual({ kind: 'start', at: end });
  });

  it('3. filling up during a window starts it at that moment', () => {
    const cs = [...players(14, T0 - M), reg('a', T0 + 20 * S), reg('b', T0 + 40 * S)];
    expect(planStart(meta, cs, later(T0 + 40 * S))).toEqual({ kind: 'start', at: T0 + 40 * S });
  });

  it('3. withdrawals that leave it short at the close are covered by robots', () => {
    /* Nine, then two leave at once: seven play on, with a robot each side. */
    const cs = [...players(9, T0 - M), wd('p0', T0 + 10 * S), wd('p1', T0 + 10 * S)];
    expect(planStart(meta, cs, later(T0 + EXTEND_MS))).toEqual({ kind: 'start', at: T0 + EXTEND_MS });
  });

  it('waits only for a tournament that would need robots', () => {
    /* Whole tables of four: nobody to wait for, whatever the capacity. */
    for (const n of [8, 12, 16]) {
      expect(planStart({ ...meta, capacity: 20 }, players(n, T0 - M), later(T0))).toEqual({ kind: 'start', at: T0 });
    }
    /* Ten would leave a table of two, so entries stay open … */
    const ten = players(10, T0 - M);
    expect(planStart(meta, ten, T0 + 20 * S)).toEqual({ kind: 'wait', until: T0 + EXTEND_MS, extensions: 0 });
    /* … an eleventh still leaves a table short, so it keeps waiting … */
    const eleven = [...ten, reg('k', T0 + 20 * S)];
    expect(planStart(meta, eleven, T0 + 30 * S)).toEqual({ kind: 'wait', until: T0 + EXTEND_MS, extensions: 0 });
    /* … and a twelfth makes three full tables, which ends it at that moment. */
    const twelve = [...eleven, reg('l', T0 + 40 * S)];
    expect(planStart(meta, twelve, later(T0 + 40 * S))).toEqual({ kind: 'start', at: T0 + 40 * S });
    /* A withdrawal can even them out, which also ends the wait. */
    const nine = [...players(9, T0 - M), wd('p0', T0 + 25 * S)];
    expect(planStart(meta, nine, later(T0 + 25 * S))).toEqual({ kind: 'start', at: T0 + 25 * S });
  });
});

/* ---------------------------------------------------------- through the directory */

function fakeGitHub(comments: RawComment[]) {
  const issue = { number: 7, node_id: 'I_7', html_url: 'u', title: 't', body: issueBody(meta), state: 'open', user: { login: 'ixm7' }, comments: comments.length };
  return async (url: string): Promise<Response> => {
    const body = url.includes('/comments') ? comments : url.endsWith('/issues/7') ? issue : [issue];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

describe('the listing every browser sees', () => {
  it('starts with the field as it stood at the close, the same seed everywhere, latecomers left out', async () => {
    const cs = [...players(10, T0 - M), reg('late', T0 + 2 * M), wd('p1', T0 + 3 * M)];
    const now = later(T0 + EXTEND_MS) + 5 * M;
    const a = await new Directory('ixm7/BTO', null, fakeGitHub(cs) as never).get(7, now);
    const b = await new Directory('ixm7/BTO', null, fakeGitHub(cs) as never).get(7, now + 9 * M);
    expect(a.status).toBe('in progress');
    expect(a.pinned?.at).toBe(new Date(T0 + EXTEND_MS).toISOString());
    expect(a.pinned?.seed).toMatch(/^[0-9a-f]{24}$/);
    expect(b.pinned?.seed).toBe(a.pinned?.seed);
    /* p1 withdrew after the close and is still in; "late" came after it and is not. */
    expect(pinnedRoster(a).map((r) => r.login)).toEqual(Array.from({ length: 10 }, (_, i) => `p${i}`));
  });

  it('shows "starting" while entries are open, then plays a short field rather than calling it off', async () => {
    const d = new Directory('ixm7/BTO', null, fakeGitHub(players(7, T0 - M)) as never);
    expect((await d.get(7, T0 + M)).status).toBe('starting');
    const on = await d.get(7, later(T0 + MIN_WAIT_MS));
    expect(on.status).toBe('in progress');
    expect(on.noPlayers).toBeUndefined();
    expect(pinnedRoster(on)).toHaveLength(7);
  });

  it('shows a tournament that was given up on as abandoned at once', async () => {
    const cs = players(8, T0 - M);
    const live = await new Directory('ixm7/BTO', null, fakeGitHub(cs) as never).get(7, later(T0) + M);
    expect(live.status).toBe('in progress');

    /* Whoever was last at a dead table is the one who knows, so any player
       who was in it may say so, and it does not wait for the playing time to
       run out. Nobody is in charge of a tournament here. */
    const said = (who: string) => [...cs, { user: { login: who }, body: '/abandoned', created_at: new Date(T0 + 2 * M).toISOString() }];
    for (const who of ['p3', 'ixm7']) {
      expect((await new Directory('ixm7/BTO', null, fakeGitHub(said(who)) as never).get(7, later(T0) + 3 * M)).status, who).toBe('abandoned');
    }

    /* A word from somebody who was not in it counts for nothing. */
    expect((await new Directory('ixm7/BTO', null, fakeGitHub(said('passer-by')) as never).get(7, later(T0) + 3 * M)).status).toBe('in progress');
  });

  it('calls off a tournament nobody entered', async () => {
    const d = new Directory('ixm7/BTO', null, fakeGitHub([]) as never);
    const off = await d.get(7, later(T0 + MIN_WAIT_MS));
    expect(off.status).toBe('cancelled');
    expect(off.noPlayers).toBe(true);
    expect(off.pinned).toBeNull();
  });
});

/* ------------------------------------------------------------- weekly series */

import { nextInSeries, parseMeta, seriesDue } from '../src/directory/github';
import { READ_PAST, SKILLS } from '../src/directory/github';
import { nextTime } from '../src/directory/repeat';
import worker, { nextTime as relayNextTime } from '../relay/worker.js';

describe('weekly tournaments', () => {
  const ny = makeMeta({
    name: 'Thursday', director: 'Ido', start: '2026-10-29T19:30', timeZone: 'America/New_York',
    capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Expert'], repeat: 'weekly',
  } as never);

  it('keeps the wall-clock time across a change of clocks', () => {
    /* Clocks went back on Nov 1, 2026: 19:30 EDT is 23:30 UTC, 19:30 EST is 00:30 UTC. */
    expect(ny.startUtc).toBe('2026-10-29T23:30:00.000Z');
    const next = nextTime(ny, Date.parse(ny.startUtc) + 1);
    expect(next).toEqual({ start: '2026-11-05T19:30', startUtc: '2026-11-06T00:30:00.000Z' });
    expect(relayNextTime(ny, Date.parse(ny.startUtc) + 1)).toEqual(next);
  });

  it('skips weeks already gone, and remembers the series', () => {
    const now = Date.parse('2026-11-20T12:00:00Z');
    const n = nextInSeries(ny, 41, now);
    expect(n.start).toBe('2026-11-26T19:30');
    expect(n.seriesId).toBe(41);
    expect(parseMeta(issueBody(n))).toMatchObject({ repeat: 'weekly', seriesId: 41, start: '2026-11-26T19:30' });
  });

  it('asks only for series whose latest has begun, and that have not been stopped', () => {
    const at = Date.parse(ny.startUtc);
    const one = { issue: { number: 1, state: 'open' }, meta: ny };
    const next = { issue: { number: 2, state: 'open' }, meta: nextInSeries(ny, 1, at + 1) };
    expect(seriesDue([one], at - 1)).toEqual([]);
    expect(seriesDue([one], at + 1)).toEqual([1]);
    expect(seriesDue([one, next], at + 1)).toEqual([]); // next week's is already there
    expect(seriesDue([{ ...one, issue: { number: 1, state: 'closed', state_reason: 'not_planned' } }], at + 1)).toEqual([]);
    expect(seriesDue([{ ...one, issue: { number: 1, state: 'closed', state_reason: 'completed' } }], at + 1)).toEqual([1]);
    expect(seriesDue([{ ...one, meta: { ...ny, repeat: undefined } }], at + 1)).toEqual([]);
  });

  it('the relay creates next week\'s once, and refuses what is not due', async () => {
    const issues: { number: number; title: string; body: string; state: string; user: { login: string } }[] = [
      { number: 5, title: '🂡 Thursday', body: issueBody(ny), state: 'open', user: { login: 'ixm7' } },
      { number: 6, title: '🂡 Other', body: issueBody({ ...ny, repeat: undefined }), state: 'open', user: { login: 'ixm7' } },
    ];
    const real = globalThis.fetch;
    const store = new Map<string, Response>();
    (globalThis as { caches?: unknown }).caches = { default: { match: async () => undefined, put: async (r: Request, res: Response) => { store.set(r.url, res); }, delete: async () => true } };
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      const m = /\/issues\/(\d+)$/.exec(u.pathname);
      if (init.method === 'POST' && u.pathname.endsWith('/issues')) {
        const b = JSON.parse(String(init.body));
        const made = { number: issues.length + 5, title: b.title, body: b.body, state: 'open', user: { login: 'ixm7' } };
        issues.push(made);
        return Response.json(made, { status: 201 });
      }
      if (m) return Response.json(issues.find((i) => i.number === Number(m[1])) ?? {}, { status: issues.some((i) => i.number === Number(m[1])) ? 200 : 404 });
      return Response.json([...issues].reverse());
    }) as typeof fetch;
    const ask = (issue: number) => worker.fetch(new Request('https://api.bridgebreak.org/act', {
      method: 'POST', headers: { Origin: 'https://www.bridgebreak.org', 'Content-Type': 'application/json' }, body: JSON.stringify({ act: 'repeat', issue }),
    }), { GITHUB_TOKEN: 't', REPO: 'ixm7/BTO', ALLOWED_ORIGINS: 'https://www.bridgebreak.org' }, { waitUntil: () => {} });
    try {
      const first = await ask(5);
      expect(first.status).toBe(200);
      const made = issues.at(-1)!;
      const meta = parseMeta(made.body)!;
      expect(meta.seriesId).toBe(5);
      expect(Date.parse(meta.startUtc)).toBeGreaterThan(Date.now());
      expect(made.body).toContain(`| **Start** | ${meta.start.replace('T', ' ')} (America/New_York)`);
      expect(made.title).toBe('🂡 Thursday');
      /* Asking again changes nothing. */
      const again = await ask(5);
      expect(await again.json()).toMatchObject({ existed: true });
      expect(issues).toHaveLength(3);
      /* The new one is not due until its own start; a one-off never is. */
      expect((await ask(made.number)).status).toBe(409);
      expect((await ask(6)).status).toBe(409);
    } finally { globalThis.fetch = real; }
  });
});

describe('a rule that changed', () => {
  /* Nothing about a start is written down, so every browser works it out
     afresh every time it looks — and a tournament called off under the old
     rule must stay called off, rather than coming back to life hours later
     and trying to seat whoever was still registered. */
  const old = makeMeta({
    name: 'Before', director: 'Ido', start: '2026-11-14T10:00', timeZone: 'UTC',
    capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'World Class'],
  } as never);
  const O = Date.parse(old.startUtc);

  it('judges a tournament by the rule in force when it was due to start', () => {
    expect(O).toBeLessThan(ROBOT_FILL_FROM);
    /* Two players, five minutes gone: called off then, called off now. */
    const was = rulesAt(O).wait;
    expect(was).toBe(5 * M);
    expect(planStart(old, players(2, O - M), later(O + was))).toEqual({ kind: 'cancel', at: O + was });
    /* Long afterwards, it is still called off and not suddenly under way. */
    expect(planStart(old, players(2, O - M), O + 6 * 3600 * 1000)).toEqual({ kind: 'cancel', at: O + was });
    /* The extensions it was cut to do not reach back either: this one was
       due when five were still on offer, so five it had. */
    const many = [...players(9, O - M)];
    for (let k = 0; k < 7; k++) {
      const t = O + k * M + 30 * S;
      many.push(reg(`x${k}`, t), wd(k === 0 ? 'p0' : `x${k - 1}`, t));
    }
    const old100 = { ...old, capacity: 100 };
    expect(planStart(old100, many, later(O + 6 * EXTEND_MS))).toEqual({ kind: 'start', at: O + 6 * EXTEND_MS });

    /* And one due after the change plays with robots, as it should. */
    const now = makeMeta({ ...old, start: '2026-11-20T19:30' } as never);
    const N = Date.parse(now.startUtc);
    expect(N).toBeGreaterThan(ROBOT_FILL_FROM);
    expect(rulesAt(N).wait).toBe(2 * M);
    expect(planStart(now, players(2, N - M), later(N + 2 * M))).toEqual({ kind: 'start', at: N + 2 * M });
    expect(planStart(now, players(2, N - M), later(N + M)).kind).toBe('wait');
  });

  it('waits one minute for tournaments due from the second cut on, two before it', () => {
    expect(rulesAt(SHORTEST_GATHER_FROM - 1).wait).toBe(2 * M);
    expect(rulesAt(SHORTEST_GATHER_FROM).wait).toBe(M);
  });
});

describe('a list of hundreds', () => {
  /* A club that runs something every hour has a tournament for every hour of
     the week. Reading every one of their entry lists, over and over, for
     every player looking at the page, is more than the relay's allowance of
     GitHub will bear — so a long list is read where it matters. */
  const many = (count: number, now: number) => {
    const issues = Array.from({ length: count }, (_, i) => {
      const start = new Date(now + (i - 2) * 3600 * 1000).toISOString();
      const m = { ...meta, name: `Hour ${i}`, startUtc: start, start: start.slice(0, 16), rounds: 1, boardsPerRound: 1 };
      return { number: 100 + i, node_id: `I_${i}`, html_url: 'u', title: m.name, body: issueBody(m), state: 'open', user: { login: 'ixm7' }, comments: 3 };
    });
    let reads = 0;
    const fetcher = async (url: string): Promise<Response> => {
      const asked = /\/issues\/(\d+)\/comments/.exec(url);
      if (asked) {
        reads++;
        return new Response(JSON.stringify(players(4, now - 3600 * 1000)), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const one = /\/issues\/(\d+)$/.exec(url);
      if (one) return new Response(JSON.stringify(issues.find((x) => x.number === Number(one[1]))), { status: 200, headers: { 'content-type': 'application/json' } });
      /* The list, a page at a time. */
      const page = Number(/[?&]page=(\d+)/.exec(url)?.[1] ?? 1);
      return new Response(JSON.stringify(issues.slice((page - 1) * 100, page * 100)), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    return { fetcher, reads: () => reads };
  };

  it('reads every tournament near enough to matter', async () => {
    const now = Date.parse('2030-01-01T12:00:00Z');
    const { fetcher, reads } = many(12, now);
    const list = await new Directory('ixm7/BTO', null, fetcher as never).list(now);
    expect(list).toHaveLength(12);
    expect(reads()).toBe(12);
    expect(list.every((l) => l.registrations !== null)).toBe(true);
  });

  it('puts the list up before it reads the entry lists', async () => {
    const now = Date.parse('2030-01-01T12:00:00Z');
    const { fetcher } = many(60, now);
    const drawn: { names: number; withNumbers: number }[] = [];
    const list = await new Directory('ixm7/BTO', null, fetcher as never)
      .list(now, (partial) => drawn.push({ names: partial.length, withNumbers: partial.filter((l) => l.registrations !== null).length }));
    /* Drawn first with every tournament on it and no numbers at all, then
       again as the entry lists come in, a few at a time. */
    expect(drawn.length).toBeGreaterThan(2);
    expect(drawn[0]!.names).toBe(list.length);
    expect(drawn[0]!.withNumbers).toBe(0);
    expect(drawn[drawn.length - 1]!.withNumbers).toBeGreaterThan(0);
    /* Never fewer tournaments than the draw before: the list does not flicker. */
    for (let i = 1; i < drawn.length; i++) {
      expect(drawn[i]!.names).toBe(drawn[0]!.names);
      expect(drawn[i]!.withNumbers).toBeGreaterThanOrEqual(drawn[i - 1]!.withNumbers);
    }
  });

  it('reads the ones that matter when there are hundreds, and still lists them all', async () => {
    const now = Date.parse('2030-01-01T12:00:00Z');
    const { fetcher, reads } = many(168, now);
    const list = await new Directory('ixm7/BTO', null, fetcher as never).list(now);
    /* Every one of them is on the list — not just the first hundred. */
    expect(list).toHaveLength(168);
    /* But only the ones near enough to matter were read: two days of hourly
       tournaments, not the week of them. */
    expect(reads()).toBeLessThan(60);
    expect(reads()).toBeGreaterThan(40);
    const read = list.filter((l) => l.registrations !== null);
    expect(read.length).toBe(reads());
    for (const l of read) expect(Date.parse(l.meta.startUtc) - now).toBeLessThanOrEqual(READ_AHEAD_MS);
    /* The rest say plainly that the numbers are not known yet. */
    expect(list.filter((l) => l.registrations === null).length).toBe(168 - read.length);
    expect(list.every((l) => (l.registrations === null) === (l.skimmed === true))).toBe(true);
  });
});


describe('the numbers on finished tournaments', () => {
  it('reads the last few that are over, so they show how many played', async () => {
    const now = Date.parse('2026-11-17T12:00:00Z');
    const asked: string[] = [];
    const made = (n: number, daysAgo: number) => ({
      number: n, html_url: `u${n}`, state: 'closed', comments: 3,
      created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', user: { login: 'ida' },
      body: `<!-- bridge-tournament\n${JSON.stringify(makeMeta({
        name: `T${n}`, director: 'Ida', start: '2026-11-10T19:00', timeZone: 'UTC',
        levels: [...SKILLS], capacity: 8, boardsPerRound: 2, rounds: 2,
      })).replace(/"startUtc":"[^"]*"/, `"startUtc":"${new Date(now - daysAgo * 86400_000).toISOString()}"`)}\n-->`,
    });
    const issues = Array.from({ length: 20 }, (_, i) => made(i + 1, 1 + i * 0.1));
    const fetcher = (async (url: string) => {
      asked.push(url);
      const json = (x: unknown): Response => new Response(JSON.stringify(x), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (/\/issues\?/.test(url)) return json(issues);
      return json([]);
    }) as never;
    await new Directory('ixm7/BTO', null, fetcher).list(now);
    const reads = asked.filter((u) => /\/issues\/\d+\/comments/.test(u));
    expect(reads.length).toBeLessThanOrEqual(READ_PAST);
    expect(reads.length).toBeGreaterThan(0);
  });
});

describe('starting on time, without extra minutes', () => {
  /* Due after the extensions went, and before the last minute did. */
  const now = makeMeta({
    name: 'On time', director: 'Ido', start: '2026-12-11T19:00', timeZone: 'UTC',
    capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'World Class'],
  } as never);
  const N = Date.parse(now.startUtc);

  it('is the rule for tournaments due from the cut on', () => {
    expect(rulesAt(NO_EXTENSIONS_FROM - 1).extend).toBe(true);
    expect(rulesAt(NO_EXTENSIONS_FROM).extend).toBe(false);
  });

  it('two tables of people, even or not: starts at the start time', () => {
    for (const n of [9, 10, 11]) {
      const cs = players(n, N - M);
      expect(planStart(now, cs, N + 1).kind).toBe('wait');            // settling, not extending
      expect(planStart(now, cs, later(N))).toEqual({ kind: 'start', at: N });
    }
  });

  it('a newcomer in the first minute does not hold it open', () => {
    const cs = [...players(10, N - M), reg('late', N + 20 * S)];
    expect(planStart(now, cs, later(N))).toEqual({ kind: 'start', at: N });
  });

  it('fewer: waits the minute, ending early if the tables come out even, then plays with robots', () => {
    expect(planStart(now, players(5, N - M), N + 30 * S)).toEqual({ kind: 'wait', until: N + M, extensions: 0 });
    expect(planStart(now, players(5, N - M), later(N + M))).toEqual({ kind: 'start', at: N + M });
    /* Reaching nine in the minute is not a reason to wait any longer. */
    const nine = [...players(7, N - M), reg('x', N + 20 * S), reg('y', N + 20 * S)];
    expect(planStart(now, nine, later(N + M))).toEqual({ kind: 'start', at: N + M });
    /* Reaching eight starts it there and then. */
    const eight = [...players(7, N - M), reg('x', N + 20 * S)];
    expect(planStart(now, eight, later(N + 20 * S))).toEqual({ kind: 'start', at: N + 20 * S });
    /* And nobody at all is still nothing to play. */
    expect(planStart(now, [], later(N + M))).toEqual({ kind: 'cancel', at: N + M });
  });
});

describe('starting at the start time, whatever the field', () => {
  /* Due after the last minute went. */
  const now = makeMeta({
    name: 'No wait', director: 'Ido', start: '2030-01-01T19:30', timeZone: 'UTC',
    capacity: 16, rounds: 1, boardsPerRound: 2, levels: ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'World Class'],
  } as never);
  const N = Date.parse(now.startUtc);

  it('is the rule for tournaments due from the cut on, and earlier ones keep their minute', () => {
    expect(rulesAt(NO_WAIT_FROM - 1).wait).toBe(MIN_WAIT_MS);
    expect(rulesAt(NO_WAIT_FROM).wait).toBe(0);
  });

  it('one player, or a few: entries close at the start time and robots fill the rest', () => {
    for (const n of [1, 3, 5, 7]) {
      const cs = players(n, N - M);
      /* Before then nothing is decided; just after, it is only settling. */
      expect(planStart(now, cs, N - 1)).toEqual({ kind: 'wait', until: N, extensions: 0 });
      expect(planStart(now, cs, N + 1)).toEqual({ kind: 'wait', until: N, extensions: 0 });
      expect(planStart(now, cs, later(N))).toEqual({ kind: 'start', at: N });
    }
  });

  it('somebody arriving after the start time is not in it', () => {
    const cs = [...players(1, N - M), reg('late', N + 10 * S)];
    expect(planStart(now, cs, later(N + M))).toEqual({ kind: 'start', at: N });
    expect(pinnedRoster({ meta: now, comments: cs } as never).length).toBeLessThanOrEqual(1);
  });

  it('nobody at all is still nothing to play', () => {
    expect(planStart(now, [], later(N))).toEqual({ kind: 'cancel', at: N });
  });
});
