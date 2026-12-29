/**
 * The lessons page: a list of topics, a lesson for each, and its quiz.
 *
 * Nothing is kept. A quiz lives as long as the page does, and the hands
 * missed in it come round again at its end and are then forgotten.
 */
import { cardSuit, makeCard, sortForDisplay, type Card, type Suit } from '../engine/cards';
import { applyCall, newAuction, type AuctionState, type Call } from '../engine/bidding';
import { viewOf } from '../engine/sayc';
import { asksCard, callText, describe, isRight, makeQuiz, reason, sameCall, type CallQuestion, type CardQuestion, type Question } from '../learn/quiz';
import { cardText } from '../learn/cardplay';
import { SECTIONS, isReady, type Section } from '../learn/sections';
import type { Topic } from '../learn/hands';
import { TOPICS } from '../learn/topics';
import { h } from './dom';
import { lessonSearch } from './learnSearch';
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
  given: Call | Card | null;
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
  private section: Section | null = null;
  private find: HTMLElement;
  private quiz: Quiz | null = null;

  constructor(private go: (id: string | null) => void, private home: (() => void) | null) {
    this.find = lessonSearch((id) => this.go(id));
    this.draw();
  }

  /** Show a lesson, a category, or the categories. A quiz under way on the same topic carries on. */
  open(id: string | null): void {
    const topic = TOPICS.find((t) => t.id === id) ?? null;
    if (topic !== this.topic) { this.topic = topic; this.quiz = null; }
    this.section = SECTIONS.find((s) => s.id === id) ?? null;
    this.draw();
  }

  private draw(focus?: string): void {
    this.el.replaceChildren(...(this.quiz && this.topic ? this.quizView(this.topic, this.quiz) : this.topic ? this.lessonView(this.topic) : this.section ? this.sectionView(this.section) : this.listView()));
    if (focus) this.el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  /** On every page here, so that the tournaments are always one press away. */
  private homeButton(): HTMLElement | null {
    return this.home && h('button.open.inline', { onclick: this.home }, '\u2190 Tournaments');
  }
  private up(t: Topic): void { this.go(SECTIONS.find((s) => s.topics.some((x) => x.id === t.id))?.id ?? null); }
  private toTop(): void { this.el.scrollIntoView({ block: 'start' }); }

  private start(topic: Topic): void {
    this.quiz = { questions: makeQuiz(topic.spots, LENGTH), at: 0, given: null, right: 0, missed: [], again: false, lost: 0 };
    this.draw();
    this.toTop();
  }

  /* ---- the list ---- */

  private listView(): HTMLElement[] {
    return [
      h('div.learn-bar', this.homeButton(), h('span.spacer'), this.find),
      h('div.panel', h('h2', 'Learn'),
        h('p', 'Short lessons on bidding, leads and signals, for players who know the basics. Each has a quiz with new hands every time.'),
        h('div.topics', SECTIONS.map((s) => h('button.topic', { type: 'button', onclick: () => this.go(s.id) },
          h('b', s.name), h('span', isReady(s) ? `${s.topics.filter((t) => t.id).length} lessons` : 'Coming soon'))))),
    ];
  }

  private sectionView(s: Section): HTMLElement[] {
    return [
      h('div.learn-bar', this.homeButton(), h('button.open.inline', { onclick: () => this.go(null) }, '\u2190 Learn'), h('span.spacer'), this.find),
      h('div.panel', h('h2', s.name, isReady(s) ? null : h('span.soon', 'Coming soon')),
        /* A long category comes under headings. */
        [...new Set(s.topics.map((x) => x.group))].map((g) => [g ? h('h3', g) : null,
          h('div.topics', s.topics.filter((x) => x.group === g).map((x) => {
            const t = TOPICS.find((y) => y.id === x.id);
            return t ? h('button.topic', { type: 'button', onclick: () => this.go(t.id) }, h('b', suits(t.name)), h('span', suits(t.gist)))
              : h('div.topic.later', x.name);
          }))])),
    ];
  }

  /* ---- a lesson ---- */

  private lessonView(t: Topic): HTMLElement[] {
    const l = t.lesson;
    const quiz = (): HTMLElement => h('button.primary.start-quiz', { type: 'button', onclick: () => this.start(t) }, 'Start Quiz');
    return [
      h('div.learn-bar', this.homeButton(), h('button.open.inline', { onclick: () => this.up(t) }, '\u2190 ', SECTIONS.find((s) => s.topics.some((x) => x.id === t.id))?.name ?? 'Learn'), h('span.spacer'), quiz()),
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
          h('p', h('b', suits(`${l.example.verb ?? 'Bid'} ${l.example.call}. `)), suits(l.example.why))),
        h('section', h('h3', 'The version taught here'), h('p', suits(l.version))),
        h('p.muted', 'More to read: ', h('a', { href: l.more.href, target: '_blank', rel: 'noopener' }, l.more.text)),
        quiz()),
    ];
  }

  /* ---- the quiz ---- */

  private answer(q: Quiz, given: Call | Card): void {
    const now = q.questions[q.at] as Question;
    q.given = given;
    if (typeof given === 'number' ? asksCard(now) && now.kind.right(now.hand).includes(given) : !asksCard(now) && isRight(now, given)) q.right++;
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
    const bar = h('div.learn-bar', this.homeButton(), h('button.open.inline', { onclick: () => { this.quiz = null; this.draw(); this.toTop(); } }, '\u2190 Lesson'),
      h('b.learn-title', t.name), h('span.spacer'),
      h('span.learn-count', q.at >= q.questions.length ? '' : q.again ? `Missed hand ${q.at + 1} of ${q.questions.length}` : `Hand ${q.at + 1} of ${q.questions.length}`));
    if (q.at >= q.questions.length) return [bar, this.doneView(t, q)];

    const now = q.questions[q.at] as Question;
    if (asksCard(now)) return [bar, this.cardView(t, q, now)];
    const { spot, kind, hand } = now;
    const given = q.given as Call | null;
    const auction: AuctionState = spot.auction.reduce((a, e) => applyCall(a, e.seat, e.call, q.given ? e.alert : undefined), newAuction(spot.auction[0]?.seat ?? 'S'));
    return [bar, h('div.panel.quiz',
      h('div.quiz-top',
        h('div.quiz-auction',
          !spot.auction.length && !q.given ? h('p', h('b', 'You are the dealer.')) : auctionTable([...auction.calls, ...(given ? [{ seat: 'S' as const, call: isRight(now, given) ? given : kind.call }] : [])], 'None'),
          h('p.muted', 'You are South. Neither side is vulnerable.')),
        given ? this.verdict(t, q, now, given)
          : h('div.quiz-ask', h('p.ask', 'What do you bid?'),
              renderBidBox(`learn:${t.id}:${q.again}:${q.at}:${hand.join('.')}`, auction, (call) => this.answer(q, call), false))),
      handRow(hand))];
  }

  private verdict(t: Topic, q: Quiz, now: CallQuestion, given: Call): HTMLElement {
    const { spot, kind, hand } = now;
    const right = isRight(now, given);
    const other = right && !sameCall(given, kind.call);
    const wrong = right ? null : spot.shows(given) ?? `${callText(given)} has no agreed meaning here.`;
    const body = `Topic: ${t.name}\nAuction: ${spot.auction.map((e) => `${e.seat} ${plain(e.call)}`).join(', ') || 'none, I am the dealer'}\nHand: ${handText(hand)}\nQuiz answer: ${plain(kind.call)}\nMy answer: ${plain(given)}\n\nWhy I disagree:\n`;
    return h(`div.verdict${right ? '.right' : '.wrong'}`, { role: 'status' },
      h('p.mark', right ? ['\u2713 Right: ', suits(callText(given)), other ? [' (', suits(callText(kind.call)), ' is just as good)'] : null] : ['\u2717 The answer is ', suits(callText(kind.call))]),
      h('p', suits(describe(viewOf(hand))), ' ', suits(reason(kind, viewOf(hand)))),
      wrong ? h('p.yours', h('b', 'Your bid: '), suits(wrong)) : null,
      this.onward(t, q, body));
  }

  /** The way on from an answer, and the way to dispute it. */
  private onward(t: Topic, q: Quiz, body: string): HTMLElement {
    const last = q.at === q.questions.length - 1;
    const label = !last ? 'Next Hand' : q.missed.length ? (q.missed.length === 1 ? 'Try the Missed Hand Again' : 'Try the Missed Hands Again') : 'Finish';
    return h('div.row', h('button.primary.next', { type: 'button', onclick: () => this.next(q) }, label),
      h('a.disagree', { target: '_blank', rel: 'noopener', href: `mailto:${EMAIL}?subject=${encodeURIComponent(`Bridge Break quiz: ${t.name}`)}&body=${encodeURIComponent(body)}` }, 'Disagree? Email us'));
  }

  /* A lead or a discard: the answer is a card, clicked in the hand. */
  private cardView(t: Topic, q: Quiz, now: CardQuestion): HTMLElement {
    const { spot, hand } = now;
    const given = q.given as Card | null;
    const right = given === null ? [] : now.kind.right(hand);
    const auction = spot.auction.reduce((a, e) => applyCall(a, e.seat, e.call, e.alert), newAuction(spot.auction[0]?.seat ?? 'S'));
    const sorted = sortForDisplay(hand);
    const cards = h('div.learn-hand.pick', { role: 'group', 'aria-label': 'Your hand' },
      suitOrder().map((s) => sorted.filter((c) => cardSuit(c) === s)).filter((cs) => cs.length).map((cs) => h('div.pick-suit', cs.map((c) =>
        cardFace(c, given === null ? () => this.answer(q, c) : undefined, right.includes(c) ? '.answer' : c === given ? '.chosen' : '')))));
    return h('div.panel.quiz',
      h('p.scene', suits(spot.scene), spot.partner === undefined ? null : h('span.partner-card', cardFace(spot.partner))),
      spot.auction.length ? h('div.quiz-auction', auctionTable(auction.calls, 'None')) : null,
      given === null ? h('p.ask', spot.question) : null,
      cards,
      given === null ? null : this.cardVerdict(t, q, now, given));
  }

  private cardVerdict(t: Topic, q: Quiz, { spot, kind, hand }: CardQuestion, given: Card): HTMLElement {
    const right = kind.right(hand);
    const best = right[0] as Card;
    const ok = right.includes(given);
    const anySuit = spot.question.includes('any card');
    const name = (c: Card): string => (anySuit ? `a ${{ S: 'spade', H: 'heart', D: 'diamond', C: 'club' }[cardSuit(c)]}` : cardText(c));
    const body = `Topic: ${t.name}\n${spot.scene}\n${spot.auction.length ? `Auction: ${spot.auction.map((e) => `${e.seat} ${plain(e.call)}`).join(', ')}\n` : ''}Hand: ${handText(hand)}\nQuiz answer: ${right.map(cardText).join(' or ')}\nMy answer: ${cardText(given)}\n\nWhy I disagree:\n`;
    return h(`div.verdict${ok ? '.right' : '.wrong'}`, { role: 'status' },
      h('p.mark', ok ? ['\u2713 Right: ', suits(name(given)), !anySuit && given !== best ? [' (', suits(cardText(best)), ' is the usual choice)'] : null] : ['\u2717 The answer is ', suits(name(best))]),
      h('p', suits(kind.why(hand))),
      ok ? null : h('p.yours', h('b', 'Your card: '), suits(spot.shows(given, hand))),
      this.onward(t, q, body));
  }

  private doneView(t: Topic, q: Quiz): HTMLElement {
    const first = LENGTH - q.lost;
    return h('div.panel.done', h('h2', `${first} of ${LENGTH} right the first time`),
      h('p', q.lost ? `You then got the ${q.lost === 1 ? 'missed hand' : `${q.lost} missed hands`} right.` : 'Every hand right. Well done!'),
      h('div.row',
        h('button.primary', { type: 'button', onclick: () => this.start(t) }, 'Ten More Hands'),
        h('button', { type: 'button', onclick: () => { this.quiz = null; this.draw(); this.toTop(); } }, 'Read the Lesson Again'),
        h('button', { type: 'button', onclick: () => this.up(t) }, 'Other Lessons')));
  }
}
