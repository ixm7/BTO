/**
 * What an alert sounds like. A bid and its explanation are written for the
 * eye — "3♣", "6–10 points" — and a voice given those reads them badly or
 * not at all, so they are put into words first.
 */
import type { Call } from '../engine/bidding';
import type { Seat } from '../engine/cards';

export const VOICE_ALERTS = ['never', 'mobile', 'mobile-all', 'always', 'always-all'] as const;
export type VoiceAlerts = typeof VOICE_ALERTS[number];
export const VOICE_WORDS: Record<VoiceAlerts, string> = {
  'never': 'Never',
  'mobile': 'On Mobile (except obvious robot explanations)',
  'mobile-all': 'On Mobile (including obvious robot explanations)',
  'always': 'Always (except obvious robot explanations)',
  'always-all': 'Always (including obvious robot explanations)',
};
export const voiceAlertsOf = (v: unknown): VoiceAlerts => (VOICE_ALERTS.includes(v as VoiceAlerts) ? (v as VoiceAlerts) : 'mobile');

/** Whether to speak on this device, and whether the obvious ones too. */
export function voicePlan(v: VoiceAlerts, mobile: boolean): { on: boolean; all: boolean } {
  return { on: v.startsWith('always') || (v.startsWith('mobile') && mobile), all: v.endsWith('-all') };
}

const SEATS_SAID: Record<Seat, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
const SUIT = { C: 'club', D: 'diamond', H: 'heart', S: 'spade' } as const;
const SIGN: Record<string, keyof typeof SUIT> = { '\u2663': 'C', '\u2666': 'D', '\u2665': 'H', '\u2660': 'S' };

const bidWords = (level: number, strain: string): string =>
  `${NUMBERS[level]} ${strain === 'N' ? 'no-trump' : SUIT[strain as keyof typeof SUIT] + (level === 1 ? '' : 's')}`;

export function callSaid(c: Call): string {
  return c.type === 'bid' ? bidWords(c.level, c.strain) : c.type;
}

export function textSaid(text: string): string {
  return text
    .replace(/\uFE0F/g, '')
    .replace(/([1-7])\s*([\u2663\u2666\u2665\u2660])/g, (_, n: string, s: string) => bidWords(Number(n), SIGN[s]!))
    .replace(/([1-7])\s*NT\b/gi, (_, n: string) => bidWords(Number(n), 'N'))
    .replace(/[\u2663\u2666\u2665\u2660]/g, (s) => ` ${SUIT[SIGN[s]!]}s `)
    .replace(/\bNT\b/g, 'no-trump')
    .replace(/(\d)\s*[-\u2013]\s*(\d)/g, '$1 to $2')
    .replace(/(\d)\s*\+/g, '$1 or more')
    .replace(/\b2\/1\b/g, 'two over one')
    .replace(/\bvs\./g, 'versus')
    .replace(/\s+/g, ' ').replace(/ ([,.;:])/g, '$1').trim();
}

/** A tournament's name for the ear: "IMP" letter by letter, not the little devil, and "MP", "Bds" and "Interm." in full. */
export function nameSaid(name: string): string {
  return name
    .replace(/\bIMP(s?)\b/gi, (_, s: string) => (s ? "I M P's" : 'I M P'))
    .replace(/\bMPs?\b/gi, 'Match Points')
    .replace(/\bBd(s?)\b\.?/gi, 'Board$1')
    .replace(/\bInterm\b\.?/gi, 'Intermediate');
}

/**
 * A robot's explanation, cut to what the bid itself does not say. The whole
 * of it is there to read; an ear wants the name of a convention, not its
 * definition, and no counts that everybody at the table knows already.
 */
export function shortSaid(call: Call, says: string): string {
  let out = gist(call, says);
  /* "Three spades. Invites game in spades": the second one says nothing. */
  if (call.type === 'bid') {
    const own = call.strain === 'N' ? 'no-trump' : `${SUIT[call.strain]}s`;
    out = out.replace(new RegExp(`^((?:Invites|Chooses) game) in ${own}.*`), '$1').replace(new RegExp(`^(Competing|To play) in ${own}$`), '$1');
  }
  return out.replace(/, nothing more to show$/, '');
}

function gist(call: Call, says: string): string {
  if (/^Can be short/.test(says)) return 'Can be short';
  const cut = says.indexOf(': ');
  if (cut < 0) {
    /* A suit bid at the one level: its points are what they always are. */
    if (call.type === 'bid' && call.level === 1 && call.strain !== 'N') says = says.replace(/, \d+(\u2013\d+| or more) points$/, '');
    return says.replace(/, (balanced|no suit to show at the one level|best suit \w+)$/, '');
  }
  const head = says.slice(0, cut), rest = says.slice(cut + 2);
  const suits = rest.match(/clubs|diamonds|hearts|spades/g) ?? [];
  const points = /\d+(\u2013\d+| or more) points|fewer than \d+ points/.exec(rest)?.[0];
  const maybe = /may be only .*/.exec(rest)?.[0];
  if (head === 'Transfer' && suits[0]) return `Transfer to ${suits[0]}`;
  if (/^(Michaels|Unusual)$/.test(head)) return `${head}: ${suits.join(' and ')}${/minor/.test(rest) ? ' and a minor' : ''}`;
  if (head === 'Negative double') return `Negative: ${suits.join(' and ')}`;
  if (/^(Raise|Jump)$/.test(head)) return points ? `${head}, ${points}` : head;
  if (head === 'Three no-trump') return rest[0]!.toUpperCase() + rest.slice(1);
  if (head === 'Cue bid') return rest[0]!.toUpperCase() + rest.slice(1).replace(/ for no-trump$/, '');
  if (/: (a strong hand|invites game)$/.test(says)) return says;
  if (head === 'Invites game' && /^exactly/.test(rest)) return says;
  if (/^(Strong|Ingberman)$/.test(head)) return says.replace(/;.*/, '');
  return maybe ? `${head}, ${maybe}` : head;
}

/** "West, two clubs. Stayman: asks for a four-card major." */
export function alertSaid(seat: Seat, call: Call, alert: string): string {
  const what = textSaid(alert);
  return `${SEATS_SAID[seat]}, ${callSaid(call)}. ${what}${/[.!?]$/.test(what) ? '' : '.'}`;
}
