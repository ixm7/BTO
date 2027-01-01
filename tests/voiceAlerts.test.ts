import { afterEach, describe, expect, it } from 'vitest';
import { applyCall, currentBidder, newAuction, parseCall, type AuctionState, type Call } from '../src/engine/bidding';
import { isObvious, readAuction } from '../src/engine/sayc';
import { MemoryHub } from '../src/net/transport';
import { TournamentNode, type RobotBrain } from '../src/tournament/node';
import * as simple from '../src/engine/bot';
import { alertSaid, nameSaid, shortSaid, textSaid, voiceAlertsOf, voicePlan } from '../src/ui/spoken';

const bid = (s: string): Call => parseCall(s)!;
/** What the system says of a call made next. */
const rulesSaid = (a: AuctionState, call: string): string => readAuction(applyCall(a, currentBidder(a)!, bid(call))).says.at(-1) ?? '';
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
  it('spells IMP and says MP in full in the name of a tournament', () => {
    expect(nameSaid('IMP 6 Boards')).toBe('I M P 6 Boards');
    expect(nameSaid('MP 4 Boards')).toBe('Match Points 4 Boards');
    expect(nameSaid('\u00BD Hourly IMP 4 Boards')).toBe('\u00BD Hourly I M P 4 Boards');
    expect(nameSaid('Beginner-Interm. 4 Bds')).toBe('Beginner-Intermediate 4 Boards');
    expect(nameSaid('Intermediate IMP 8 Bds')).toBe('Intermediate I M P 8 Boards');
    expect(nameSaid('Improvers, Champs and IMPs')).toBe("Improvers, Champs and I M P's");
  });
  it('is short for a robot: what the bid does not say itself', () => {
    const cut = (c: string, t: string): string => shortSaid(bid(c), t);
    expect(cut('1C', 'Can be short: two or more clubs, 12\u201321 points')).toBe('Can be short');
    expect(cut('1S', 'Five or more spades, 12\u201321 points')).toBe('Five or more spades');
    expect(cut('1N', '15\u201317 points, balanced')).toBe('15\u201317 points');
    expect(cut('2C', 'Stayman: asks for a four-card major')).toBe('Stayman');
    expect(cut('2H', 'Transfer: five or more spades')).toBe('Transfer to spades');
    expect(cut('2D', 'Michaels: five hearts and five cards in a minor')).toBe('Michaels: hearts and a minor');
    expect(cut('2S', 'Raise: three or more spades, 6\u201310 points')).toBe('Raise, 6\u201310 points');
    expect(cut('3S', 'Invites game in spades')).toBe('Invites game');
    expect(cut('3H', 'Cue bid: asks for a stopper in hearts for no-trump')).toBe('Asks for a stopper in hearts');
    expect(cut('2C', 'Forcing: 10 or more points; may be only three clubs')).toBe('Forcing, may be only three clubs');
    expect(cut('X', 'Take-out: a strong hand')).toBe('Take-out: a strong hand');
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
    /* Stayman is one, but everybody knows it. A transfer is still said, and so is Stayman by a double. */
    expect(isObvious(nt, 'S', bid('2C'), 'Stayman: asks for a four-card major')).toBe(true);
    const transfer = rulesSaid(nt, '2H');
    expect(transfer).toMatch(/transfer/i);
    expect(isObvious(nt, 'S', bid('2H'), transfer)).toBe(false);
    expect(isObvious(auction('1N', '2C'), 'S', bid('X'), 'Stayman: asks for a four-card major, made by doubling their bid')).toBe(false);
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
  it('waits for the last alert before the opening lead, and then leads', async () => {
    const n = await start();
    n.start({ id: 't', name: 'T', boardsPerRound: 1, rounds: 1, seed: 'v' });
    for (let i = 0; i < 100 && !n.mySeat()!.table.play; i++) {
      const at = n.mySeat()!;
      if (at.table.auction!.calls.length === 3) n.voice(5000, true);
      passIfMine(n); await sleep(5);
    }
    const table = (): ReturnType<TournamentNode['mySeat']> => n.mySeat();
    n.voice(5000, true);
    await sleep(200);
    expect(table()!.table.play!.cardsPlayed).toBe(0);
    expect(n.leadHeld(table()!.table)).toBe(true);
    n.voice(0, true);
    expect(n.leadHeld(table()!.table)).toBe(false);
  });
});
