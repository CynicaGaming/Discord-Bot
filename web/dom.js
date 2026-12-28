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

// ---------- Size ----------
// Text and everything around it grow and shrink together, with zoom on the body. The window, the pointer and
// getBoundingClientRect() count in pixels of the screen, and styles in our own, so whoever places something uses these.
let size = 1;
const mouse = matchMedia('(pointer: fine)');
/** The window, in our own pixels. */
export const view = { get width() { return innerWidth / size; }, get height() { return innerHeight / size; } };
/** Where an element is, in our own pixels. */
export function rectOf(element) {
  const r = element.getBoundingClientRect();
  return { left: r.left / size, top: r.top / size, right: r.right / size, bottom: r.bottom / size, width: r.width / size, height: r.height / size };
}
/** Pixels of the screen, such as clientX, in our own. */
export const own = (pixels) => pixels / size;
/** What was picked: 'auto', or a part of the usual size. */
export const sizePicked = () => mine.get('size', 'auto');
function fitSize() {
  const picked = sizePicked();
  // On its own it only shrinks in a small window with a mouse. Fingers need the room.
  const wanted = Number(picked) || (mouse.matches && !isPhone() ? clamp(Math.floor(Math.min(innerWidth / 1280, innerHeight / 720) * 20) / 20, 0.85, 1) : 1);
  // Never so large that the page has less room than on the smallest screen it is made for.
  const next = Math.min(wanted, Math.max(1, innerWidth / (isPhone() ? 320 : 700)));
  if (next === size) return;
  size = next;
  document.documentElement.style.setProperty('--zoom', size);
}
fitSize();
addEventListener('resize', fitSize);
export function pickSize(value) {
  mine.set('size', value);
  fitSize();
  // Whatever measured the window does so again.
  dispatchEvent(new Event('resize'));
}
