/**
 * The lessons page: a list of topics, a lesson for each, and its quiz.
 *
 * Nothing is kept. A quiz lives as long as the page does, and the hands
 * missed in it come round again at its end and are then forgotten.
 */
import { cardSuit, makeCard, sortForDisplay, type Card, type Suit } from '../engine/cards';
import { applyCall, newAuction, type AuctionState, type Call } from '../engine/bidding';
import { viewOf } from '../engine/sayc';
import { callText, describe, makeQuiz, sameCall, type Question } from '../learn/quiz';
import { SECTIONS, isReady } from '../learn/sections';
import { TOPICS, type Topic } from '../learn/topics';
import { h } from './dom';
import { auctionTable } from './review';
import { cardFace, renderBidBox, suitOrder } from './tableView';

const LENGTH = 10;
const EMAIL = 'ido@MilletSoftware.com';

/** Text with the red suits in red. */
export const suits = (text: string): (string | HTMLElement)[] =>
  text.split(/([♥♦])/).filter(Boolean).map((t) => (t === '♥' || t === '♦' ? h('span.sr', t) : t));

/** "S:KQ1064 H:AJ983" as cards. */
export const cardsOf = (text: string): Card[] => text.split(' ').flatMap((part) => {
  const [s, ranks] = part.split(':') as [Suit, string];
  return (ranks.match(/10|[2-9JQKA]/g) ?? []).map((r) => makeCard(s, r === '10' ? 10 : '23456789TJQKA'.indexOf(r) + 2));
});

/** A hand as it lies on the table: spades, hearts, clubs, diamonds. */
export function handRow(cards: readonly Card[]): HTMLElement {
  const sorted = sortForDisplay(cards);
  return h('div.learn-hand', { role: 'group', 'aria-label': 'Your hand' },
    suitOrder().flatMap((s) => sorted.filter((c) => cardSuit(c) === s)).map((c) => cardFace(c)));
}

/** A hand in one line, for a letter: "S KQ1064 H AJ983 D 7 C 52". */
const handText = (cards: readonly Card[]): string => (['S', 'H', 'D', 'C'] as Suit[]).map((s) =>
  `${s} ${sortForDisplay(cards.filter((c) => cardSuit(c) === s)).map((c) => ['10', 'J', 'Q', 'K', 'A'][(c % 13) - 8] ?? String((c % 13) + 2)).join('') || '-'}`).join('  ');

const plain = (c: Call): string => (c.type === 'bid' ? `${c.level}${c.strain === 'N' ? 'NT' : c.strain}` : callText(c));

interface Quiz {
  questions: Question[];
  at: number;
  /** What was called on the hand now shown; null until something is. */
  given: Call | null;
  right: number;
  missed: Question[];
  /** The hands missed the first time are being asked again. */
  again: boolean;
  /** How many of the first ten were missed. */
  lost: number;
}

export class LearnPage {
  readonly el = h('div.learn');
  private topic: Topic | null = null;
  private quiz: Quiz | null = null;

  constructor(private go: (topic: string | null) => void, private home: (() => void) | null) { this.draw(); }

  /** Show a topic, or the list. A quiz under way on the same topic carries on. */
  open(id: string | null): void {
    const topic = TOPICS.find((t) => t.id === id) ?? null;
    if (topic !== this.topic) { this.topic = topic; this.quiz = null; }
    this.draw();
  }

  private draw(focus?: string): void {
    this.el.replaceChildren(...(this.quiz && this.topic ? this.quizView(this.topic, this.quiz) : this.topic ? this.lessonView(this.topic) : this.listView()));
    if (focus) this.el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  private toTop(): void { this.el.scrollIntoView({ block: 'start' }); }

  private start(topic: Topic): void {
    this.quiz = { questions: makeQuiz(topic.spots, LENGTH), at: 0, given: null, right: 0, missed: [], again: false, lost: 0 };
    this.draw();
    this.toTop();
  }

  /* ---- the list ---- */

  private listView(): HTMLElement[] {
    return [
      h('div.learn-bar', this.home ? h('button.open.inline', { onclick: this.home }, '\u2190 All Tournaments') : null),
      h('div.panel', h('h2', 'Learn'),
        h('p', 'Short lessons for players who know basic bidding. Each has a quiz with new hands every time.'),
        SECTIONS.map((s) => h('section', h('h3', s.name, isReady(s) ? null : h('span.soon', 'Coming soon')),
          s.topics.length ? h('div.topics', s.topics.map((x) => {
            const t = TOPICS.find((y) => y.id === x.id);
            return t ? h('button.topic', { type: 'button', onclick: () => { this.go(t.id); } }, h('b', t.name), h('span', suits(t.gist)))
              : h('div.topic.later', x.name);
          })) : null))),
    ];
  }

  /* ---- a lesson ---- */

  private lessonView(t: Topic): HTMLElement[] {
    const l = t.lesson;
    const quiz = (): HTMLElement => h('button.primary.start-quiz', { type: 'button', onclick: () => this.start(t) }, 'Start Quiz');
    return [
      h('div.learn-bar', h('button.open.inline', { onclick: () => this.go(null) }, '\u2190 All Topics'), h('span.spacer'), quiz()),
      h('article.panel.lesson',
        h('h2', t.name),
        h('p.lead', suits(l.lead)),
        l.blocks.map((b) => h('section', h('h3', suits(b.head)),
          'calls' in b
            ? [h('table.calls', h('tbody', b.calls.map(([c, m]) => h('tr', h('th', { scope: 'row' }, suits(c)), h('td', suits(m)))))),
               b.note ? h('p', suits(b.note)) : null]
            : h('ul', b.points.map((p) => h('li', suits(p)))))),
        h('section', h('h3', 'Example'),
          h('p', suits(`${l.example.auction}. You hold:`)),
          handRow(cardsOf(l.example.cards)),
          h('p', h('b', suits(`Bid ${l.example.call}. `)), suits(l.example.why))),
        h('section', h('h3', 'The version taught here'), h('p', suits(l.version))),
        h('p.muted', 'More to read: ', h('a', { href: l.more.href, target: '_blank', rel: 'noopener' }, l.more.text)),
        quiz()),
    ];
  }

  /* ---- the quiz ---- */

  private answer(q: Quiz, call: Call): void {
    const now = q.questions[q.at] as Question;
    q.given = call;
    if (sameCall(call, now.kind.call)) q.right++;
    else q.missed.push(now);
    this.draw('.next');
    /* On a small screen the reason comes in below the hand: bring it into view. */
    this.el.querySelector('.verdict')?.scrollIntoView({ block: 'nearest' });
  }

  private next(q: Quiz): void {
    q.at++;
    q.given = null;
    if (q.at >= q.questions.length && q.missed.length) {
      /* The hands missed come round again, until each has been got right. */
      if (!q.again) { q.again = true; q.lost = q.missed.length; }
      q.questions = q.missed;
      q.missed = [];
      q.at = 0;
    }
    this.draw();
    this.toTop();
  }

  private quizView(t: Topic, q: Quiz): HTMLElement[] {
    const bar = h('div.learn-bar', h('button.open.inline', { onclick: () => { this.quiz = null; this.draw(); this.toTop(); } }, '\u2190 Lesson'),
      h('b.learn-title', t.name), h('span.spacer'),
      h('span.learn-count', q.at >= q.questions.length ? '' : q.again ? `Missed hand ${q.at + 1} of ${q.questions.length}` : `Hand ${q.at + 1} of ${q.questions.length}`));
    if (q.at >= q.questions.length) return [bar, this.doneView(t, q)];

    const { spot, kind, hand } = q.questions[q.at] as Question;
    const auction: AuctionState = spot.auction.reduce((a, e) => applyCall(a, e.seat, e.call, q.given ? e.alert : undefined), newAuction(spot.auction[0]!.seat));
    return [bar, h('div.panel.quiz',
      h('div.quiz-top',
        h('div.quiz-auction',
          auctionTable([...auction.calls, ...(q.given ? [{ seat: 'S' as const, call: kind.call }] : [])], 'None'),
          h('p.muted', 'You are South. Neither side is vulnerable.')),
        q.given ? this.verdict(t, q, q.questions[q.at] as Question, q.given)
          : h('div.quiz-ask', h('p.ask', 'What do you bid?'),
              renderBidBox(`learn:${t.id}:${q.again}:${q.at}:${hand.join('.')}`, auction, (call) => this.answer(q, call), false))),
      handRow(hand))];
  }

  private verdict(t: Topic, q: Quiz, { spot, kind, hand }: Question, given: Call): HTMLElement {
    const right = sameCall(given, kind.call);
    const wrong = right ? null : spot.shows(given) ?? `${callText(given)} has no agreed meaning here.`;
    const last = q.at === q.questions.length - 1;
    const label = !last ? 'Next Hand' : q.missed.length ? (q.missed.length === 1 ? 'Try the Missed Hand Again' : 'Try the Missed Hands Again') : 'Finish';
    const body = `Topic: ${t.name}\nAuction: ${spot.auction.map((e) => `${e.seat} ${plain(e.call)}`).join(', ')}\nHand: ${handText(hand)}\nQuiz answer: ${plain(kind.call)}\nMy answer: ${plain(given)}\n\nWhy I disagree:\n`;
    return h(`div.verdict${right ? '.right' : '.wrong'}`, { role: 'status' },
      h('p.mark', right ? ['\u2713 Right: ', suits(callText(kind.call))] : ['\u2717 The answer is ', suits(callText(kind.call))]),
      h('p', suits(describe(viewOf(hand))), ' ', suits(kind.why)),
      wrong ? h('p.yours', h('b', 'Your bid: '), suits(wrong)) : null,
      h('div.row', h('button.primary.next', { type: 'button', onclick: () => this.next(q) }, label),
        h('a.disagree', { href: `mailto:${EMAIL}?subject=${encodeURIComponent(`Bridge Break quiz: ${t.name}`)}&body=${encodeURIComponent(body)}` }, 'Disagree? Email us')));
  }

  private doneView(t: Topic, q: Quiz): HTMLElement {
    const first = LENGTH - q.lost;
    return h('div.panel.done', h('h2', `${first} of ${LENGTH} right the first time`),
      h('p', q.lost ? `You then got the ${q.lost === 1 ? 'missed hand' : `${q.lost} missed hands`} right.` : 'Every hand right. Well done!'),
      h('div.row',
        h('button.primary', { type: 'button', onclick: () => this.start(t) }, 'Ten More Hands'),
        h('button', { type: 'button', onclick: () => { this.quiz = null; this.draw(); this.toTop(); } }, 'Read the Lesson Again'),
        h('button', { type: 'button', onclick: () => this.go(null) }, 'Other Topics')));
  }
}
