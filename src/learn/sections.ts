/**
 * What the Learn menu offers, by category. Kept apart from the lessons
 * themselves, so that the menu and its search need not fetch them.
 */
export interface Entry {
  /** The lesson's id; a topic without one has no lesson yet. */
  id?: string;
  name: string;
  /** Other names people look for it by. */
  also?: string[];
}
export interface Section { id: string; name: string; topics: Entry[] }

export const SECTIONS: Section[] = [
  { id: 'bidding', name: 'Bidding Conventions', topics: [
    { id: 'jacoby', name: 'Jacoby 2NT' },
    { id: 'bergen', name: 'Bergen Raises' },
    { id: 'splinters', name: 'Splinters' },
    { id: 'rkc', name: 'RKC (Roman Key Card)', also: ['Roman Key Card', 'Key Card Blackwood', 'Blackwood', '1430', '3014'] },
    { id: 'gerber', name: 'Gerber', also: ['Asking for Aces'] },
    { id: 'reverses', name: 'Reverses', also: ['Ingberman', 'Lebensohl over Reverses'] },
    { id: 'preempts', name: 'Preempts', also: ['Weak Two Bids'] },
    { id: 'support', name: 'Support Doubles' },
    { id: 'michaels', name: 'Michaels', also: ['Cue Bid'] },
    { id: 'unusual', name: 'Unusual 2NT' },
    { id: 'dont', name: 'DONT', also: ['Defense to 1NT', 'Disturb Opponents\u2019 Notrump'] },
    { id: 'cappelletti', name: 'Cappelletti', also: ['Hamilton', 'Defense to 1NT'] }] },
  { id: 'discards', name: 'Discard Conventions', topics: [
    { name: 'Natural' }, { name: 'Odd/Even' }, { name: 'UDCA (Upside-Down)' }] },
  { id: 'leading', name: 'Leading', topics: [
    { name: 'Against Notrump' }, { name: 'Against Suit Contracts' }, { name: 'Which Card to Lead' }, { name: 'Listening to the Bidding' }] },
];

/** Whether anything in the section can be opened yet. */
export const isReady = (s: Section): boolean => s.topics.some((t) => t.id);

/**
 * The lessons a few typed letters may mean: those with a word starting that
 * way, by name before by another name. `via` is the other name that matched.
 */
export function findLessons(typed: string): { id: string; name: string; via?: string }[] {
  const q = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return [];
  const hit = (name: string): boolean => (` ${name.toLowerCase()}`).includes(` ${q}`);
  const all = SECTIONS.flatMap((s) => s.topics).filter((t): t is Entry & { id: string } => !!t.id);
  return [
    ...all.filter((t) => hit(t.name)).sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q))).map(({ id, name }) => ({ id, name })),
    ...all.filter((t) => !hit(t.name)).flatMap((t) => { const via = t.also?.find(hit); return via ? [{ id: t.id, name: t.name, via }] : []; }),
  ];
}
