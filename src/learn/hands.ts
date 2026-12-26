/** What the lessons share: the shape of a topic, and ways to describe a hand. */
import type { Suit } from '../engine/cards';
import type { Call } from '../engine/bidding';
import type { AnySpot, Hand, Kind } from './quiz';

export interface Topic {
  id: string;
  name: string;
  /** One line for the list of topics. */
  gist: string;
  lesson: {
    lead: string;
    /** Headed blocks: a table of calls, or points to remember. */
    blocks: ({ head: string; calls: [string, string][]; note?: string } | { head: string; points: string[] })[];
    example: { cards: string; auction: string; call: string; why: string; /** What to do with it: "Bid" unless said. */ verb?: string };
    /** The version taught, and what the robots do. */
    version: string;
    more: { text: string; href: string };
  };
  spots: AnySpot[];
}

export const NAME: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
export const ALL: Suit[] = ['S', 'H', 'D', 'C'];
export const major = (s: Suit): boolean => s === 'S' || s === 'H';
export const order = (s: Suit): number => 3 - ALL.indexOf(s);
export const between = (n: number, lo: number, hi: number): boolean => n >= lo && n <= hi;
export const longest = (v: Hand): number => Math.max(...ALL.map((s) => v.len[s]));
export const shortest = (v: Hand): number => Math.min(...ALL.map((s) => v.len[s]));
/** Two of the ace, king and queen. */
export const good = (v: Hand, s: Suit): boolean => v.top(s, 3) >= 2;
/** An honour in each suit, and most of the points in the two of them. */
export const working = (v: Hand, a: Suit, b: Suit): boolean =>
  v.top(a, 4) >= 1 && v.top(b, 4) >= 1 && v.top(a, 5) + v.top(b, 5) >= 3 && v.pts(a) + v.pts(b) >= v.hcp * 0.6;
export const kind = (id: string, weight: number, call: Call, fits: Kind['fits'], why: string): Kind => ({ id, weight, call, fits, why });
export const isBid = (c: Call): c is Call & { type: 'bid' } => c.type === 'bid';

export const flat = (v: Hand): boolean => shortest(v) >= 2;
/** No short suit, and no notrump opening either: balanced hands of 15–17 and 20–21 don't open a major. */
export const opensMajor = (v: Hand): boolean => v.semi && !(v.balanced && (between(v.hcp, 15, 17) || v.hcp >= 20));
