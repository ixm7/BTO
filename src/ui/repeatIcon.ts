import { repeatShort, type Repeat } from '../directory/repeat';

const NS = 'http://www.w3.org/2000/svg';
const RING = 'M22.0 11.5A10 10 0 1 1 15.4 2.6';
const HEAD = 'M13.8 6.4L15.9 0.1L18.8 5.5Z';
/** How large the letters can be and stay clear of the ring: two take more of its width than one. */
const SIZES: Record<string, number> = { D: 13.5, H: 13.5, W: 12 };

/** An arrow going round, in the color of the words beside it, with `text` inside: "15", "2H", "D". */
function roundArrow(size: number, text = ''): SVGSVGElement {
  const make = (tag: string, attrs: Record<string, string>, inside?: string): SVGElement => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (inside) el.textContent = inside;
    return el;
  };
  const svg = make('svg', { viewBox: '0 0 24 24', width: String(size), height: String(size), class: 'round-arrow', 'aria-hidden': 'true' }) as SVGSVGElement;
  svg.append(
    make('path', { d: RING, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.05', 'stroke-linecap': 'round' }),
    make('path', { d: HEAD, fill: 'currentColor' }));
  if (text) {
    const em = SIZES[text] ?? (text.endsWith('H') ? 11 : 11.5);
    svg.append(make('text', { x: '12', y: String(12 + em * .36), 'text-anchor': 'middle', 'font-size': String(em), 'font-weight': '700', fill: 'currentColor' }, text));
  }
  return svg;
}

/** Before its name in the list: how often it comes round, in a letter or two. The button's tooltip has it in words. */
export const repeatMark = (r: Repeat): SVGSVGElement | null => (r.repeat ? roundArrow(28, repeatShort(r).mark) : null);

/** After its name on its own page, where there is room for the word. `all`: the hours and days too, for the tooltip. */
export function repeatPill(r: Repeat, all: string): HTMLElement | null {
  if (!r.repeat) return null;
  const pill = document.createElement('span');
  pill.className = 'repeat-pill';
  pill.dataset.tip = all;
  pill.dataset.tipTap = '';
  pill.setAttribute('aria-label', all);
  pill.append(roundArrow(18), repeatShort(r).words);
  return pill;
}
