import { expect, it } from 'vitest';
import { arrivals } from '../src/ui/arrivals';

it('tells of somebody coming where there was only the owner, and not of a connection that dropped', () => {
  const S = 1000, M = 60 * S;
  const f = arrivals(0);
  expect(f(2, 5 * S)).toBe(false); // here before the page opened
  expect(f(1, 10 * M)).toBe(false);
  expect(f(2, 11 * M)).toBe(false); // back within the three minutes
  expect(f(3, 12 * M)).toBe(false); // not the first
  expect(f(2, 13 * M)).toBe(false);
  expect(f(1, 14 * M)).toBe(false);
  expect(f(2, 18 * M)).toBe(true);
  const g = arrivals(0);
  expect(g(2, M)).toBe(true);
  expect(arrivals(0)(3, M)).toBe(true); // two at once
});
