/**
 * The lessons, on a page of their own at /learn/.
 *
 * Apart from the tournaments on purpose. Bridge Break runs in one tab at a
 * time (see entry.ts), and nobody should have to give up their table, or miss
 * the start of one, to read a lesson. Nothing here knows about tournaments or
 * asks for that lock, so it can stay open beside a table as long as it likes.
 *
 * The address says what is shown: /learn/ is the list of categories,
 * /learn/#bidding one of them, and /learn/#michaels a lesson.
 */
import { installHoverTips } from './hoverTip';
import { h } from './dom';
import { LearnPage } from './learn';
import { SECTIONS } from '../learn/sections';
import { TOPICS } from '../learn/topics';

const HOME = '../';

/**
 * Back to the tournaments: to the tab this one was opened from, as it stands,
 * and only otherwise by going there from here.
 */
function home(): void {
  try {
    const from = window.opener as Window | null;
    if (from && !from.closed) {
      from.name ||= `bridge-break-${Date.now()}`;
      window.open('', from.name);
      from.focus();
      return;
    }
  } catch { /* it has gone somewhere else since */ }
  location.href = HOME;
}

const page = new LearnPage((id) => { location.hash = id ?? ''; }, home);
document.getElementById('app')!.replaceChildren(h('div.wrap',
  h('header.top', h('div.brand',
    h('h1', h('span.suits', h('b', '♠'), h('b', '♥'), h('b', '♦'), h('b', '♣')), ' Bridge Break'),
    h('span', 'lessons and quizzes'))),
  page.el));

function show(): void {
  const id = /^#([a-z0-9]+)$/.exec(location.hash)?.[1] ?? null;
  const name = [...TOPICS, ...SECTIONS].find((x) => x.id === id)?.name;
  document.title = `${name ?? 'Learn'} \u2014 Bridge Break`;
  page.open(id);
}
window.addEventListener('hashchange', () => { show(); window.scrollTo(0, 0); });
show();
installHoverTips();
