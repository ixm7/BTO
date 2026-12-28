import { describe, expect, it } from 'vitest';
import { benchSystem } from '../src/tournament/benchSystem';

const card = (system: string) => ({ system, vsNt: '', note: '' });

describe('the system bidding is compared with', () => {
  it('is the robots\u2019 own beside a robot partner, whatever the player prefers', () => {
    expect(benchSystem({ id: 'a', systems: '2/1, SAYC' }, { id: 'bot:1', bot: true }, undefined, 'sayc')).toBe('sayc');
    expect(benchSystem({ id: 'a', systems: 'SAYC' }, { id: 'bot:1', bot: true }, undefined, '2/1')).toBe('2/1');
  });
  it('is what the pair agreed, over what either of them lists', () => {
    expect(benchSystem({ id: 'a', systems: 'SAYC' }, { id: 'b', systems: 'SAYC' }, card('2/1'), 'sayc')).toBe('2/1');
  });
  it('is one they both play, the same for both of them', () => {
    const a = { id: 'a', systems: '2/1, SAYC' as const };
    const b = { id: 'b', systems: 'SAYC, 2/1' as const };
    expect(benchSystem(a, b, undefined, 'sayc')).toBe('2/1');
    expect(benchSystem(b, a, undefined, 'sayc')).toBe('2/1');
    expect(benchSystem(a, { id: 'b', systems: 'SAYC' }, undefined, '2/1')).toBe('sayc');
  });
  it('is the player\u2019s first choice with nothing in common, and the robots\u2019 with nothing said', () => {
    expect(benchSystem({ id: 'a', systems: '2/1' }, { id: 'b', systems: 'SAYC' }, undefined, 'sayc')).toBe('2/1');
    expect(benchSystem({ id: 'a', systems: '2/1, SAYC' }, { id: 'b' }, undefined, 'sayc')).toBe('2/1');
    expect(benchSystem({ id: 'a' }, null, undefined, '2/1')).toBe('2/1');
  });
});
