import { afterEach, describe, expect, it } from 'vitest';
import { applyCall, currentBidder, newAuction, parseCall, type AuctionState, type Call } from '../src/engine/bidding';
import { isObvious } from '../src/engine/sayc';
import { MemoryHub } from '../src/net/transport';
import { TournamentNode, type RobotBrain } from '../src/tournament/node';
import * as simple from '../src/engine/bot';
import { alertSaid, textSaid, voiceAlertsOf, voicePlan } from '../src/ui/spoken';

const bid = (s: string): Call => parseCall(s)!;
const auction = (...calls: string[]): AuctionState => calls.reduce((a, c) => applyCall(a, currentBidder(a)!, bid(c)), newAuction('N'));

describe('an alert, spoken', () => {
  it('says who bid what, and then what it means', () => {
    expect(alertSaid('W', bid('2C'), 'Stayman: asks for a four-card major')).toBe('West, two clubs. Stayman: asks for a four-card major.');
    expect(alertSaid('N', bid('1C'), 'Can be short!')).toBe('North, one club. Can be short!');
    expect(alertSaid('E', bid('3N'), 'To play')).toBe('East, three no-trump. To play.');
  });
  it('puts signs into words', () => {
    expect(textSaid('6\u201310 points, bids 3\u2663 over 1NT')).toBe('6 to 10 points, bids three clubs over one no-trump');
    expect(textSaid('5+ \u2665\uFE0F, 2/1')).toBe('5 or more hearts, two over one');
  });
  it('is on by default for phones only, without the obvious', () => {
    const v = voiceAlertsOf(undefined);
    expect(voicePlan(v, true)).toEqual({ on: true, all: false });
    expect(voicePlan(v, false).on).toBe(false);
    expect(voicePlan('never', true).on).toBe(false);
    expect(voicePlan('always-all', false)).toEqual({ on: true, all: true });
  });
});

describe('what is obvious', () => {
  it('is what the bid looks like, and not a convention, nor anything a person typed', () => {
    const nt = auction('1N', 'P');
    expect(isObvious(nt, 'S', bid('2C'), 'Stayman: asks for a four-card major')).toBe(false);
    expect(isObvious(nt, 'S', bid('3N'), 'To play: game in no-trump')).toBe(true);
    expect(isObvious(auction(), 'N', bid('1C'), 'Can be short: two or more clubs, 12\u201321 points')).toBe(false);
    expect(isObvious(nt, 'S', bid('2C'), 'We play this as natural')).toBeUndefined();
  });
});

describe('a robot, while an alert is being read out', () => {
  const nodes: TournamentNode[] = [];
  afterEach(() => { for (const n of nodes.splice(0)) n.close(); });
  const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
  const start = async (): Promise<TournamentNode> => {
    const robot: RobotBrain = {
      call: (_h, a) => (a.calls.some((e) => e.call.type === 'bid') ? { call: { type: 'pass' } } : { call: bid('1C'), alert: 'Strong and artificial' }),
      card: async (play, seat) => simple.chooseCard(play, seat),
    };
    const n = new TournamentNode(new MemoryHub().connect(), { playerId: 'solo', name: 'Solo', deviceScore: 50, isDirector: true }, { botDelayMs: 5, tickMs: 20, idleTimeoutMs: 0, robot });
    nodes.push(n);
    return n;
  };
  const bids = (n: TournamentNode): number => n.mySeat()!.table.auction!.calls.filter((e) => e.call.type === 'bid').length;
  const passIfMine = (n: TournamentNode): void => { const at = n.mySeat()!; if (currentBidder(at.table.auction!) === at.seat) n.call({ type: 'pass' }); };

  it('holds the next call that would be read out too, and makes it once the voice is done', async () => {
    const n = await start();
    n.voice(5000, true);
    n.start({ id: 't', name: 'T', boardsPerRound: 1, rounds: 1, seed: 'v' });
    await sleep(60); passIfMine(n); await sleep(150);
    expect(bids(n)).toBe(0);
    n.voice(0, true);
    await sleep(150); passIfMine(n); await sleep(60);
    expect(bids(n)).toBe(1);
  });
  it('does not wait for ever', async () => {
    const n = await start();
    n.voice(120, true);
    n.start({ id: 't', name: 'T', boardsPerRound: 1, rounds: 1, seed: 'v' });
    await sleep(300); passIfMine(n); await sleep(60);
    expect(bids(n)).toBe(1);
  });
});
