/**
 * Which system a player's own bidding is compared with, before they choose
 * for themselves. The nearest thing to what the pair were really playing
 * comes first: a robot partner bid the robots' system whatever its human
 * prefers; two people play what they agreed, or else what both play; and
 * only then does one player's own preference decide.
 */
import { systemBetween, type PairCard, type SystemPref } from '../directory/github';
import type { System } from '../engine/sayc';

export interface Bidder { id: string; systems?: SystemPref | undefined; bot?: boolean | undefined }

const listed = (s: SystemPref | undefined): string[] => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const asSystem = (s: string | undefined): System => (s === '2/1' ? '2/1' : 'sayc');

export function benchSystem(me: Bidder, partner: Bidder | null, card: PairCard | undefined, robots: string | undefined): System {
  if (partner?.bot) return asSystem(robots);
  if (partner && card) return asSystem(card.system);
  if (partner && listed(me.systems).some((x) => listed(partner.systems).includes(x))) {
    return asSystem(systemBetween({ id: me.id, systems: me.systems ?? '' }, { id: partner.id, systems: partner.systems ?? '' }));
  }
  return asSystem(listed(me.systems)[0] ?? robots);
}
