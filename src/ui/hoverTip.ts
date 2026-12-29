/**
 * Tooltips that survive the table redrawing itself.
 *
 * The table is rebuilt whenever anything changes, several times a second in
 * play. A browser's own tooltip (the `title` attribute) belongs to the element
 * under the mouse, and vanishes the moment that element is replaced — so it
 * flickers away however still the mouse is. This one lives outside the table,
 * and follows whatever is under the pointer with a `data-tip`: a redraw
 * that puts the same label back under the mouse leaves it showing.
 */


let tip: HTMLDivElement | null = null;

function place(x: number, y: number): void {
  if (!tip) return;
  const pad = 12;
  const r = tip.getBoundingClientRect();
  let left = x + pad;
  let top = y + pad + 6;
  if (left + r.width > innerWidth - 8) left = Math.max(8, x - r.width - pad);
  if (top + r.height > innerHeight - 8) top = Math.max(8, y - r.height - pad);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

/** Beside the thing it explains, or above or below it, where it hides none of it. */
function placeBeside(el: Element): void {
  if (!tip) return;
  const gap = 10, b = el.getBoundingClientRect(), r = tip.getBoundingClientRect();
  const inX = (x: number): number => Math.max(8, Math.min(x, innerWidth - r.width - 8));
  const inY = (y: number): number => Math.max(8, Math.min(y, innerHeight - r.height - 8));
  const [left, top] = b.right + gap + r.width <= innerWidth - 8 ? [b.right + gap, inY(b.top)]
    : b.left - gap - r.width >= 8 ? [b.left - gap - r.width, inY(b.top)]
    : b.top - gap - r.height >= 8 ? [inX(b.left), b.top - gap - r.height]
    : [inX(b.left), inY(b.bottom + gap)];
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hide(): void {
  if (tip) tip.hidden = true;
}

/** A tip whose words have changed while it is showing, with the mouse still: the new words, or none. */
export function retip(from: string, to: string | null): void {
  if (!tip || tip.hidden || tip.textContent !== from) return;
  if (to === null) { hide(); return; }
  tip.replaceChildren(to);
  tip.dataset.key = `${to}\u0000\u0000`;
}

export function installHoverTips(): void {
  if (tip || typeof document === 'undefined') return;
  tip = document.createElement('div');
  tip.className = 'hover-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);

  let touched = false;
  const show = (e: PointerEvent | MouseEvent, sel: string): void => {
    const el = (e.target as Element | null)?.closest?.(sel) as HTMLElement | null;
    const text = el?.dataset.tip;
    if (!text || !tip) { hide(); return; }
    /* A dialog opened with showModal() is painted in the browser's top layer,
       which is above everything on the page whatever its z-index. A tip for
       something inside one has to live inside it, or it is hidden behind it. */
    const host = el?.closest('dialog[open]') ?? document.body;
    if (tip.parentElement !== host) host.append(tip);
    /* What a pair has agreed is not what this player said about themselves,
       so it is set apart and in its own colour rather than run on below. */
    const pair = el?.dataset.tipPair ?? '';
    /* A bar's tip carries the bar's own colours, so it says which is which. */
    const keys = el?.dataset.tipKeys?.split(' ') ?? [];
    const key = `${text}\u0000${pair}\u0000${keys.join(' ')}`;
    if (tip.dataset.key !== key) {
      tip.classList.toggle('keyed', keys.length > 0);
      /* Somebody with a lot to say gets a wider box rather than a very tall one. */
      tip.classList.toggle('long', text.length > 240 && el?.dataset.tipTerms === undefined);
      if (el?.dataset.tipTerms !== undefined) {
        /* A paragraph to each term, the term itself picked out up to its colon.
           One with no colon is the title of the rest. */
        tip.replaceChildren(...text.split('\n\n').flatMap((para, i): (Node | string)[] => {
          const cut = para.indexOf(':') + 1;
          const term = document.createElement('b');
          term.className = cut ? 'tip-term' : 'tip-title';
          term.textContent = cut ? para.slice(0, cut) : para;
          return [i ? '\n\n' : '', term, cut ? para.slice(cut) : ''];
        }));
      } else if (keys.length === 0) tip.replaceChildren(text);
      else {
        tip.replaceChildren(...text.split(' | ').flatMap((piece, i): (Node | string)[] => {
          const sep = i ? ' | ' : '';
          if (!keys[i]) return [sep + piece];
          const swatch = document.createElement('i');
          swatch.className = `tip-key ${keys[i]}`;
          return [sep, swatch, piece];
        }));
      }
      if (pair) {
        const box = document.createElement('div');
        box.className = 'tip-pair';
        const head = document.createElement('div');
        head.className = 'tip-pair-head';
        head.textContent = 'Pair card';
        box.append(head, pair);
        tip.append(box);
      }
      tip.dataset.key = key;
    }
    tip.hidden = false;
    if (el && (el.dataset.tipTap !== undefined || touched)) placeBeside(el); else place(e.clientX, e.clientY);
  };
  document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') show(e, '[data-tip]'); }, { passive: true });
  /* A finger cannot point, so where a tip is all that explains a thing, and
     a tap on it does nothing else, the tap shows it. */
  document.addEventListener('pointerdown', (e) => { touched = e.pointerType === 'touch'; }, { capture: true, passive: true });
  document.addEventListener('click', (e) => { if (touched && !(e.target as Element | null)?.closest?.('button, a')) show(e, '[data-tip-keys], [data-tip-tap], .alerted[data-tip]'); });
  /* Leaving the window, scrolling or clicking puts it away. */
  document.addEventListener('pointerleave', hide);
  document.addEventListener('pointerdown', hide, { passive: true });
  window.addEventListener('blur', hide);
  window.addEventListener('scroll', hide, { passive: true });
}
