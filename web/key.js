// Every module is a key on a keyboard: lit in its own color while it's on, plain while it's off.

import { lines } from './icons.js';
import { h } from './lib.js';

/** Lightness and strength at a few places around the color wheel. Yellow has to be lighter than blue to look as bright. */
const WHEEL = [[0, 0.73, 0.17], [35, 0.73, 0.17], [60, 0.79, 0.16], [92, 0.87, 0.17], [125, 0.85, 0.18], [155, 0.79, 0.16], [185, 0.79, 0.12], [225, 0.78, 0.12], [262, 0.7, 0.16], [300, 0.73, 0.15], [345, 0.77, 0.15], [360, 0.73, 0.17]];

/** A module's color, for CSS. */
export function colorOf(look) {
  // Without one: light gray, like the keys around the letters.
  if (look?.hue === undefined) return 'oklch(0.85 0.008 260)';
  const { hue } = look;
  const next = Math.max(1, WHEEL.findIndex(([at]) => at >= hue));
  const [a, b] = [WHEEL[next - 1], WHEEL[next]];
  const part = (hue - a[0]) / (b[0] - a[0]);
  const between = (i) => (a[i] + (b[i] - a[i]) * part).toFixed(3);
  return `oklch(${between(1)} ${between(2)} ${hue})`;
}

/** Lets a key fly to its place on the next page. Only one key per page may have a module's name. */
export function named(element, { id }) {
  element.style.viewTransitionName = `key-${id}`;
  return element;
}

/** tag and the rest are for the element itself, such as a link or a switch. Children go next to the symbol. */
export function key({ look, name }, { tag = 'span', isOn = true, className = '', ...props } = {}, ...children) {
  const element = h(tag, { ...props, className: `key ${className}${isOn ? '' : ' off'}` }, look ? lines(look.icon) : h('span', { className: 'letter', 'aria-hidden': 'true' }, [...name][0]), ...children);
  element.style.setProperty('--key', colorOf(look));
  return element;
}

/** Caps without anything on them, so that the last row is full. */
export const blanks = (count, perRow) =>
  Array.from({ length: (perRow - (count % perRow)) % perRow }, () => {
    const blank = h('span', { className: 'key off blank', 'aria-hidden': 'true' });
    blank.style.setProperty('--key', colorOf());
    return blank;
  });
