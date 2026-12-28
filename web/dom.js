// The smallest parts: elements, what this browser remembers, and what kind of screen it is.
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key in element && key !== 'list') element[key] = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat(3).filter((child) => child != null && child !== false));
  return element;
}
const phone = matchMedia('(max-width: 699px)');
export const isPhone = () => phone.matches;
/** Runs when the window becomes a phone, or stops being one. */
export const onDevice = (run) => phone.addEventListener('change', run);

/** What one person set up for themselves, such as widths. It stays in this browser and changes nothing for others. */
export const mine = {
  get(key, otherwise) {
    try { return JSON.parse(localStorage.getItem(`mine:${key}`)) ?? otherwise; } catch { return otherwise; }
  },
  set(key, value) {
    try { localStorage.setItem(`mine:${key}`, JSON.stringify(value)); } catch {}
  },
};
/** Plain words with the commands in them set apart: "Adds a /roll command." */
export const words = (text) => (text ?? '').split(/((?<![\w/.])\/[a-z][\w-]*)/).map((part, i) => (i % 2 ? h('code', { className: 'command' }, part) : part));
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
