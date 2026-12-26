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
    { id: 'evaluation', name: 'Hand Evaluation', also: ['Rule of 20', 'Counting Points'] },
    { id: 'stayman', name: 'Stayman' },
    { id: 'transfers', name: 'Transfers', also: ['Jacoby Transfers'] },
    { id: 'twoone', name: '2/1 Game Forcing', also: ['Two over One', 'Forcing 1NT', 'Fast Arrival'] },
    { id: 'jacoby', name: 'Jacoby 2NT' },
    { id: 'bergen', name: 'Bergen Raises' },
    { id: 'splinters', name: 'Splinters' },
    { id: 'rkc', name: 'RKC (Roman Key Card)', also: ['Roman Key Card', 'Key Card Blackwood', 'Blackwood', '1430', '3014'] },
    { id: 'gerber', name: 'Gerber', also: ['Asking for Aces'] },
    { id: 'reverses', name: 'Reverses', also: ['Ingberman', 'Lebensohl over Reverses'] },
    { id: 'preempts', name: 'Preempts', also: ['Weak Two Bids'] },
    { id: 'negative', name: 'Negative Doubles', also: ['Sputnik'] },
    { id: 'support', name: 'Support Doubles' },
    { id: 'michaels', name: 'Michaels', also: ['Cue Bid'] },
    { id: 'unusual', name: 'Unusual 2NT' },
    { id: 'dont', name: 'DONT', also: ['Defense to 1NT', 'Disturb Opponents\u2019 Notrump'] },
    { id: 'cappelletti', name: 'Cappelletti', also: ['Hamilton', 'Defense to 1NT'] }] },
  { id: 'discards', name: 'Discard Conventions', topics: [
    { id: 'natural', name: 'Natural', also: ['Standard Discards', 'Attitude Signals'] },
    { id: 'oddeven', name: 'Odd/Even', also: ['Odd-Even Discards', 'Even', 'Roman Discards'] },
    { id: 'udca', name: 'UDCA (Upside-Down)', also: ['Upside-Down Count and Attitude'] }] },
  { id: 'leading', name: 'Leading', topics: [
    { id: 'leadcard', name: 'Which Card to Lead', also: ['Fourth Best', 'Opening Leads', 'Top of a Sequence'] },
    { id: 'leadnt', name: 'Against Notrump', also: ['Leads against Notrump', 'Opening Leads'] },
    { id: 'leadsuit', name: 'Against Suit Contracts', also: ['Leads against Suit Contracts', 'Opening Leads'] },
    { id: 'leadlisten', name: 'Listening to the Bidding', also: ['Leading Partner\u2019s Suit', 'Lead-Directing Doubles', 'Trump Leads', 'Opening Leads'] }] },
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
