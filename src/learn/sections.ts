/**
 * What the Learn menu offers. Kept apart from the lessons themselves, so that
 * the menu can be drawn without fetching them.
 */
export interface Section {
  name: string;
  /** A topic without an id has no lesson yet. */
  topics: { id?: string; name: string }[];
}

export const SECTIONS: Section[] = [
  { name: 'Bidding Conventions', topics: [
    { id: 'michaels', name: 'Michaels' },
    { id: 'unusual', name: 'Unusual 2NT' },
    { id: 'jacoby', name: 'Jacoby 2NT' },
    { id: 'bergen', name: 'Bergen Raises' }] },
  { name: 'Discard Conventions', topics: [
    { name: 'Natural' }, { name: 'Odd/Even' }, { name: 'UDCA (Upside-Down)' }] },
  { name: 'Leading', topics: [] },
];

/** Whether anything in the section can be opened yet. */
export const isReady = (s: Section): boolean => s.topics.some((t) => t.id);
