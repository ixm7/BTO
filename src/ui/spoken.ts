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

/** "West, two clubs. Stayman: asks for a four-card major." */
export function alertSaid(seat: Seat, call: Call, alert: string): string {
  const what = textSaid(alert);
  return `${SEATS_SAID[seat]}, ${callSaid(call)}. ${what}${/[.!?]$/.test(what) ? '' : '.'}`;
}
