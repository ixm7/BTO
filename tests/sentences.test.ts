import { describe, expect, it } from 'vitest';
import { DEFAULT_SENTENCES, SENTENCES_KEY, SentenceList, type SentenceStorage } from '../src/ui/sentences';

const memory = (): SentenceStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
};

/* The list as it was asked for, copied from the request. */
const ASKED = `15-17, Balanced
3-card support
4-card support
4-card support, 10-12 hcp
4-card support, 13+ hcp
4-card support, 6-9 hcp
4-card support, less than 6 hcp
blackwood: Ace-Asking
cappelletti: one-suited hand
cappelletti: penalty
cappelletti: Hearts(♥️) and a minor
cappelletti: Spades(♠️) and a minor
cappelletti: Majors
dont: Clubs(♣️) and a higher Suit
dont: Diamonds(♦️) and a higher Suit
dont: Hearts(♥️) and Spades(♠️)
dont: long Suit; relay to clubs.
drury: game-invitational major suit raise by a passed hand
reverse drury: game-invitational major suit raise by a passed hand
flannery: 4♥️ and 5♠️ 11-15hcp
forcing
forcing 1 round
ghestem: 2 lowest unbid suits
ghestem: 2 highest unbid suits
ghestem: highest and lowest unbid suits
invitational
limit Raise Plus
negative double
new minor forcing
preemptive; Weak
responsive double
rkc 03-14
rkc 14-30
smolen: 4 cards in this major; 5 cards in other major
splinter: void or singleton in bid suit.
stayman
strong
support double; shows 3-card support
support redouble; shows 3-card support
texas transfers
transfer to Clubs(♣️)
transfer to Diamonds(♦️)
transfer to Hearts(♥️)
transfer to Spades(♠️)
unusual 2NT for the Minors.
unusual 2NT for two lowest suits.`.split('\n');

describe('alert sentences', () => {
  it('start with exactly the requested list', () => {
    expect(DEFAULT_SENTENCES).toEqual(ASKED);
    expect(new SentenceList(memory()).all().map((s) => s.t)).toEqual(ASKED);
  });

  it('match anywhere, starts first, then word starts, then the rest', () => {
    const l = new SentenceList(memory());
    const m = l.matches('sup').map((s) => s.t);
    /* Every one contains it, and those starting with it ("support double") lead. */
    expect(m.every((t) => t.toLowerCase().includes('sup'))).toBe(true);
    expect(m[0]).toMatch(/^support/);
    expect(l.matches('xyz')).toEqual([]);
    expect(l.matches('')).toEqual([]);
    /* Case, spacing and the emoji form of a suit do not matter. */
    expect(l.matches('TRANSFER TO  hearts(♥').map((s) => s.t)).toEqual(['transfer to Hearts(♥️)']);
    /* What has been typed in full is not offered back. */
    expect(l.matches('stayman').map((s) => s.t)).not.toContain('stayman');
  });

  it('put the most used first, and remember what is sent', () => {
    let t = 1000;
    const store = memory();
    const l = new SentenceList(store, () => t);
    l.use('4-card support, 10-12 hcp'); t++;
    l.use('4-card support, 10-12 hcp'); t++;
    expect(l.matches('4-card')[0]!.t).toBe('4-card support, 10-12 hcp');
    l.use('  my own   gadget  '); // tidied, then remembered
    expect(l.matches('gadg').map((s) => s.t)).toEqual(['my own gadget']);
    l.use('ok'); // too short to keep
    expect(l.all().some((s) => s.t === 'ok')).toBe(false);
    /* And it is all still there next visit. */
    const again = new SentenceList(store);
    expect(again.matches('gadg').map((s) => s.t)).toEqual(['my own gadget']);
    expect(again.all().find((s) => s.t === '4-card support, 10-12 hcp')!.n).toBe(2);
  });

  it('forget what is struck out, for good', () => {
    const store = memory();
    const l = new SentenceList(store);
    l.remove('STAYMAN');
    expect(l.all().some((s) => s.t === 'stayman')).toBe(false);
    expect(new SentenceList(store).all().some((s) => s.t === 'stayman')).toBe(false);
  });

  it('take the editor\'s list whole, keeping the history of those kept', () => {
    const store = memory();
    const l = new SentenceList(store);
    l.use('forcing');
    l.replaceAll(['forcing', '', 'Forcing', 'brand new one', '  spaced   out  ']);
    expect(l.all().map((s) => s.t)).toEqual(['forcing', 'brand new one', 'spaced out']);
    expect(l.all()[0]!.n).toBe(1);
    l.resetToDefaults();
    expect(l.all().map((s) => s.t)).toEqual(ASKED);
  });

  it('survive storage that is broken or missing', () => {
    const store = memory();
    store.data.set(SENTENCES_KEY, '{not json');
    expect(new SentenceList(store).all()).toHaveLength(ASKED.length);
    const l = new SentenceList(null);
    l.use('works without storage');
    expect(l.matches('without').length).toBe(1);
  });
});
