/*
 * Alert sentences: the explanations a player has written before, offered
 * back as they start typing a new one — after the BBOtext extension.
 *
 * Kept in this browser. Seeded with a starter list the first time; from then
 * on it is the player's own: what they type into an alert and send is added,
 * what they strike out goes, and the editor in Settings changes the rest.
 * Each sentence remembers how often and how lately it was used, which decides
 * the order of the matches.
 */

export const DEFAULT_SENTENCES: readonly string[] = [
  '15-17, Balanced',
  '3-card support',
  '4-card support',
  '4-card support, 10-12 hcp',
  '4-card support, 13+ hcp',
  '4-card support, 6-9 hcp',
  '4-card support, less than 6 hcp',
  'blackwood: Ace-Asking',
  'cappelletti: one-suited hand',
  'cappelletti: penalty',
  'cappelletti: Hearts(\u2665\uFE0F) and a minor',
  'cappelletti: Spades(\u2660\uFE0F) and a minor',
  'cappelletti: Majors',
  'dont: Clubs(\u2663\uFE0F) and a higher Suit',
  'dont: Diamonds(\u2666\uFE0F) and a higher Suit',
  'dont: Hearts(\u2665\uFE0F) and Spades(\u2660\uFE0F)',
  'dont: long Suit; relay to clubs.',
  'drury: game-invitational major suit raise by a passed hand',
  'reverse drury: game-invitational major suit raise by a passed hand',
  'flannery: 4\u2665\uFE0F and 5\u2660\uFE0F 11-15hcp',
  'forcing',
  'forcing 1 round',
  'ghestem: 2 lowest unbid suits',
  'ghestem: 2 highest unbid suits',
  'ghestem: highest and lowest unbid suits',
  'invitational',
  'limit Raise Plus',
  'negative double',
  'new minor forcing',
  'preemptive; Weak',
  'responsive double',
  'rkc 03-14',
  'rkc 14-30',
  'smolen: 4 cards in this major; 5 cards in other major',
  'splinter: void or singleton in bid suit.',
  'stayman',
  'strong',
  'support double; shows 3-card support',
  'support redouble; shows 3-card support',
  'texas transfers',
  'transfer to Clubs(\u2663\uFE0F)',
  'transfer to Diamonds(\u2666\uFE0F)',
  'transfer to Hearts(\u2665\uFE0F)',
  'transfer to Spades(\u2660\uFE0F)',
  'unusual 2NT for the Minors.',
  'unusual 2NT for two lowest suits.',
];

export interface Sentence {
  t: string;
  /** Times sent with a call. */
  n: number;
  /** When last sent (ms), 0 if never. */
  at: number;
}

/** Where the list is kept: localStorage in the page, a map in tests. */
export interface SentenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SENTENCES_KEY = 'bridgebreak-sentences-v1';
/** A sentence shorter than this is not worth remembering. */
export const MIN_SENTENCE = 3;
export const MAX_MATCHES = 8;

/** One sentence, tidied: no surrounding or doubled spaces. */
export const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** For comparing: case, the emoji form of a suit symbol, and spacing all ignored. */
export const fold = (s: string): string => tidy(s).replace(/\uFE0F/g, '').toLowerCase();

export class SentenceList {
  private list: Sentence[];

  constructor(private readonly store: SentenceStorage | null, private readonly now: () => number = Date.now) {
    this.list = this.load();
  }

  private load(): Sentence[] {
    try {
      const raw = this.store?.getItem(SENTENCES_KEY);
      if (raw) {
        const got = JSON.parse(raw) as unknown;
        if (Array.isArray(got)) {
          return got.filter((x): x is Sentence => !!x && typeof (x as Sentence).t === 'string')
            .map((x) => ({ t: tidy(x.t), n: Number(x.n) || 0, at: Number(x.at) || 0 }))
            .filter((x) => x.t.length > 0);
        }
      }
    } catch { /* unreadable: start again from the defaults */ }
    return DEFAULT_SENTENCES.map((t) => ({ t, n: 0, at: 0 }));
  }

  private save(): void {
    try { this.store?.setItem(SENTENCES_KEY, JSON.stringify(this.list)); } catch { /* full, or private mode: kept for this visit */ }
  }

  all(): readonly Sentence[] { return this.list; }

  /** The texts in the order the editor shows them: alphabetical, as a list to read through. */
  texts(): string[] {
    return this.list.map((s) => s.t).sort((a, b) => fold(a).localeCompare(fold(b)));
  }

  /**
   * The sentences containing what has been typed, best first: those that
   * start with it, then those with a word that starts with it, then the rest;
   * within each, the most used, then the most lately used, then the shortest.
   */
  matches(typed: string, max = MAX_MATCHES): Sentence[] {
    const q = fold(typed);
    if (!q) return [];
    const scored: { s: Sentence; rank: number }[] = [];
    for (const s of this.list) {
      const f = fold(s.t);
      if (f === q) continue; // already typed in full: nothing to offer
      const at = f.indexOf(q);
      if (at < 0) continue;
      const rank = at === 0 ? 0 : /[\s(:;,.\-/]/.test(f[at - 1] ?? '') ? 1 : 2;
      scored.push({ s, rank });
    }
    scored.sort((a, b) => a.rank - b.rank || b.s.n - a.s.n || b.s.at - a.s.at || a.s.t.length - b.s.t.length
      || a.s.t.localeCompare(b.s.t));
    return scored.slice(0, max).map((x) => x.s);
  }

  /** Sent with a call: remembered, or counted again if already known. */
  use(text: string): void {
    const t = tidy(text);
    if (t.length < MIN_SENTENCE) return;
    const f = fold(t);
    const had = this.list.find((s) => fold(s.t) === f);
    if (had) { had.n++; had.at = this.now(); had.t = t; }
    else this.list.push({ t, n: 1, at: this.now() });
    this.save();
  }

  /** Struck out from the matches, or in the editor. */
  remove(text: string): void {
    const f = fold(text);
    const before = this.list.length;
    this.list = this.list.filter((s) => fold(s.t) !== f);
    if (this.list.length !== before) this.save();
  }

  /**
   * The editor's whole list, one sentence a line. Sentences kept keep their
   * history; new ones start fresh; duplicates and blank lines go.
   */
  replaceAll(lines: readonly string[]): void {
    const old = new Map(this.list.map((s) => [fold(s.t), s]));
    const seen = new Set<string>();
    const next: Sentence[] = [];
    for (const line of lines) {
      const t = tidy(line);
      const f = fold(t);
      if (!t || seen.has(f)) continue;
      seen.add(f);
      const was = old.get(f);
      next.push(was ? { ...was, t } : { t, n: 0, at: 0 });
    }
    this.list = next;
    this.save();
  }

  /** Back to the starter list, forgetting everything else. */
  resetToDefaults(): void {
    this.list = DEFAULT_SENTENCES.map((t) => ({ t, n: 0, at: 0 }));
    this.save();
  }
}
