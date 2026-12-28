import { expect, it } from 'vitest';
import { clashing, type Listing, type Status } from '../src/directory/github';

const at = (number: number, startUtc: string, status: Status, me = true): Listing => ({
  number, status, meta: { startUtc, rounds: 2, boardsPerRound: 2 }, registrations: me ? [{ login: 'Me', name: 'Me' }] : [],
} as unknown as Listing);

it('warns of an overlap only with a tournament that is still on', () => {
  const next = at(2, '2026-12-28T13:53:00Z', 'starting', false);
  const other = (s: Status): number => clashing(next, [at(1, '2026-12-28T13:45:00Z', s), next], 'me').length;
  for (const s of ['upcoming', 'starting', 'in progress'] as const) expect(other(s), s).toBe(1);
  for (const s of ['finished', 'cancelled', 'abandoned'] as const) expect(other(s), s).toBe(0);
  expect(clashing(next, [at(1, '2026-12-28T10:00:00Z', 'in progress')], 'me')).toEqual([]);
});
