import { afterEach, describe, expect, it } from 'vitest';
import { MemoryHub } from '../src/net/transport';
import { TournamentNode, type Me } from '../src/tournament/node';
import { turnAt } from '../src/tournament/state';
import { chooseCall, chooseCard } from '../src/engine/bot';

/*
 * One player in a room twice: a second tab, another computer they carried
 * their settings to, a page left open in the background. Only one copy of a
 * player may host, and it is the page in front of them.
 */

const nodes: TournamentNode[] = [];
afterEach(() => { for (const n of nodes.splice(0)) n.close(); });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 20000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await sleep(5);
  }
}

function join(hub: MemoryHub, me: Partial<Me> & { playerId: string }, peerId: string): TournamentNode {
  const n = new TournamentNode(hub.connect(peerId), {
    name: me.playerId, deviceScore: 50, isDirector: false, ...me,
  }, { botDelayMs: 0, tickMs: 30, absentGraceMs: 60, settleInMs: 60, peerTimeoutMs: 100000 });
  nodes.push(n);
  return n;
}

const sees = (n: TournamentNode, count: number) => (n as unknown as { peerMap: Map<string, unknown> }).peerMap.size === count;

describe('the same player in a room twice', () => {
  it('lets the copy on screen host, however much stronger the one in the background', async () => {
    const hub = new MemoryHub();
    const background = join(hub, { playerId: 'ida', deviceScore: 95, visible: false }, 'a');
    await sleep(5);
    const front = join(hub, { playerId: 'ida', deviceScore: 20, visible: true }, 'b');
    await until(() => sees(background, 1) && sees(front, 1));

    expect(front.isCoordinator).toBe(true);
    expect(background.isCoordinator).toBe(false);
    /* Both say so, and both know there is another copy. */
    expect(background.coordinatorName).toBe('ida');
    expect(front.elsewhereToo && background.elsewhereToo).toBe(true);
    /* Still one player, as far as the room is concerned. */
    expect(front.lobby()).toHaveLength(1);
  });

  it('moves the table to the page the player asks for, and not to one that merely comes on screen', async () => {
    const hub = new MemoryHub();
    const a = join(hub, { playerId: 'ida', visible: true }, 'a');
    await sleep(5);
    const b = join(hub, { playerId: 'ida', visible: false }, 'b');
    await until(() => sees(a, 1) && sees(b, 1));
    expect(a.isCoordinator).toBe(true);

    a.setVisible(false);
    b.setVisible(true);
    await sleep(100);
    expect(a.isCoordinator).toBe(true);
    b.playHere();
    await until(() => b.isCoordinator && !a.isCoordinator);
  });

  it('prefers the newer of two copies both on screen, or both from before pages said', async () => {
    for (const visible of [true, undefined]) {
      const hub = new MemoryHub();
      const older = join(hub, { playerId: 'ida', deviceScore: 95, ...(visible === undefined ? {} : { visible }) }, 'a');
      await sleep(5);
      const newer = join(hub, { playerId: 'ida', deviceScore: 20, ...(visible === undefined ? {} : { visible }) }, 'b');
      await until(() => sees(older, 1) && sees(newer, 1));
      expect(newer.isCoordinator).toBe(true);
      expect(older.isCoordinator).toBe(false);
      for (const n of nodes.splice(0)) n.close();
    }
  });

  it('changes nothing between different players: the stronger device hosts, on screen or not', async () => {
    const hub = new MemoryHub();
    const strong = join(hub, { playerId: 'ann', deviceScore: 95, visible: false }, 'a');
    const weak = join(hub, { playerId: 'bob', deviceScore: 20, visible: true }, 'b');
    const third = join(hub, { playerId: 'cal', deviceScore: 10, visible: true }, 'c');
    await until(() => sees(strong, 2) && sees(weak, 2) && sees(third, 2));
    expect(strong.isCoordinator && !weak.isCoordinator && !third.isCoordinator).toBe(true);
    /* And the director still outranks everybody once there is one. */
    const real = join(hub, { playerId: 'dee', deviceScore: 1, isDirector: true, visible: false }, 'd');
    await until(() => real.isCoordinator && strong.coordinatorName === 'dee');
  });

  it('plays a tournament from the page in front, with a stronger copy left open behind it', async () => {
    const hub = new MemoryHub();
    const behind = join(hub, { playerId: 'ida', deviceScore: 95, visible: false }, 'a');
    await sleep(5);
    const front = join(hub, { playerId: 'ida', deviceScore: 20, visible: true }, 'b');
    await until(() => sees(behind, 1) && sees(front, 1));
    front.start({ id: 'copies', name: 'Copies', boardsPerRound: 1, rounds: 1, seed: 'fixed' });

    /* Only the page in front is played; what it plays has to land. */
    let played = 0;
    const tick = setInterval(() => {
      const at = front.mySeat();
      if (!at) return;
      const turn = turnAt(at.table);
      if (!turn || at.table.seats[turn.controller].id !== 'ida') return;
      if (turn.phase === 'auction') front.call(chooseCall(at.table.deal![turn.seat], at.table.auction!, turn.seat));
      else { front.play(turn.seat, chooseCard(at.table.play!, turn.seat)); played++; }
    }, 5);
    try {
      await until(() => !!front.state?.finished && !!behind.state?.finished);
    } finally { clearInterval(tick); }
    expect(played).toBeGreaterThan(0);
    expect(front.state!.aborted).toBe(false);
    expect(front.state!.results).toEqual(behind.state!.results);
  });

  it('plays on one device at a time: the first keeps the seat until the player moves', async () => {
    const hub = new MemoryHub();
    const desk = join(hub, { playerId: 'ida', deviceScore: 20 }, 'a');
    const bob = join(hub, { playerId: 'bob', deviceScore: 90 }, 'b');
    await until(() => (desk.me.grip ?? 0) === 1);
    bob.start({ id: 'one', name: 'One', boardsPerRound: 1, rounds: 1, seed: 'fixed', idleTimeoutMs: 0 });
    await until(() => !!desk.state);
    /* Newer and stronger, but the desk is already in use. */
    const phone = join(hub, { playerId: 'ida', deviceScore: 95 }, 'c');
    await until(() => !!phone.me.aside && phone.log.length === bob.log.length);
    expect(desk.me.aside).toBeFalsy();
    expect(phone.inUseElsewhere).toBe(true);

    /* Standing by, it cannot act: standing down would lose the seat. */
    phone.withdraw();
    await sleep(100);
    expect(bob.state!.retired).toEqual([]);

    /* Moved over, and back again. */
    phone.playHere();
    await until(() => !!desk.me.aside && !phone.me.aside);
    expect(bob.isPresent('ida')).toBe(true);
    desk.playHere();
    await until(() => !!phone.me.aside && !desk.me.aside);
    expect(bob.state!.retired).toEqual([]);

    /* The one standing by does not count as the player being here, nor does
       it take over by itself, but it is there to be asked. */
    desk.close();
    await until(() => !bob.isPresent('ida'));
    await sleep(100);
    expect(phone.me.aside).toBe(true);
    expect(phone.inUseElsewhere).toBe(false);
    phone.playHere();
    await until(() => bob.isPresent('ida'));
  });

  it('gives the seat to a robot when the device in use leaves, though another stands by', async () => {
    for (const leaver of ['in use', 'standing by']) {
      const hub = new MemoryHub();
      const desk = join(hub, { playerId: 'ida' }, 'a');
      const bob = join(hub, { playerId: 'bob', deviceScore: 90 }, 'b');
      await until(() => desk.me.grip === 1);
      bob.start({ id: 'out', name: 'Out', boardsPerRound: 1, rounds: 1, seed: 'fixed', idleTimeoutMs: 0 });
      const phone = join(hub, { playerId: 'ida' }, 'c');
      await until(() => !!phone.me.aside);
      (leaver === 'in use' ? desk : phone).close(true);
      await sleep(200);
      expect(bob.state!.retired).toEqual(leaver === 'in use' ? ['ida'] : []);
      for (const n of nodes.splice(0)) n.close();
    }
  });
});
