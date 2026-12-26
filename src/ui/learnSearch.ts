/** The box that finds a lesson as its name is typed. */
import { findLessons } from '../learn/sections';
import { h } from './dom';

let count = 0;

/**
 * Arrows choose, Enter or a click opens, Escape clears. The element is kept
 * and put back by whoever shows it, so what is typed survives a redraw.
 */
export function lessonSearch(open: (id: string) => void): HTMLElement {
  const listId = `lesson-list-${++count}`;
  let at = 0;
  const input = h('input', {
    type: 'text', placeholder: 'Find a lesson', autocomplete: 'off', spellcheck: false,
    role: 'combobox', 'aria-label': 'Find a lesson', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId,
  }) as HTMLInputElement;
  const list = h('div.find-list', { id: listId, role: 'listbox', hidden: true });
  const take = (id: string): void => { input.value = ''; draw(); open(id); };
  function draw(): void {
    const found = findLessons(input.value);
    at = Math.max(0, Math.min(at, found.length - 1));
    const typed = !!input.value.trim();
    list.hidden = !typed;
    input.setAttribute('aria-expanded', String(typed && found.length > 0));
    if (found.length) input.setAttribute('aria-activedescendant', `${listId}-${at}`); else input.removeAttribute('aria-activedescendant');
    list.replaceChildren(...(found.length ? found.map((f, i) => h(`div.find-row${i === at ? '.picked' : ''}`, {
      id: `${listId}-${i}`, role: 'option', 'aria-selected': String(i === at),
      onmousedown: (e: Event) => e.preventDefault(), onclick: () => take(f.id),
    }, f.name, f.via ? h('span.find-via', f.via) : null)) : [h('div.find-none', 'No lesson found')]));
  }
  input.addEventListener('input', () => { at = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    const found = findLessons(input.value);
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) {
      e.preventDefault();
      at = (at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
      draw();
    } else if (e.key === 'Enter' && found.length) { e.preventDefault(); take((found[at] as { id: string }).id); }
    else if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; draw(); }
  });
  /* A click on the box is not a click away from the menu it may stand in. */
  return h('div.find', { onclick: (e: Event) => e.stopPropagation() }, input, list);
}
