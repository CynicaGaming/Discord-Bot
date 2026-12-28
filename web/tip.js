// Tooltips of our own, instead of the browser's. data-tip: what it says. data-key: the keys that do the same.
// data-clip: says the whole text of something that is cut off, and nothing when it fits.
import { h, rectOf, view } from './dom.js';
import { isQuiet } from './motion.js';

const tip = h('div', { id: 'tip', role: 'tooltip', popover: 'manual' });
document.body.append(tip);
let owner = null;
let timer = 0;
let lastSeen = 0;
let moved = false;

/** The names in the bar at the side are only missing while it is folded. */
const isSaid = (e) => e.matches('.nav-item, .me') && !e.closest('.folded') && !e.matches('.find');
const textOf = (e) => (isSaid(e) ? '' : e.dataset.tip) ?? (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3 ? e.textContent : '');
function show(element) {
  const text = element.isConnected && textOf(element);
  if (!text) return;
  owner = element;
  tip.replaceChildren(text, ...(element.dataset.key ? element.dataset.key.split(' ').map((k) => h('kbd', {}, k)) : []));
  // Again on top, also of a dialog that opened after it.
  if (tip.matches(':popover-open')) tip.hidePopover();
  tip.showPopover();
  const at = rectOf(element);
  const [w, tall] = [tip.offsetWidth, tip.offsetHeight];
  const beside = element.closest('.nav') && innerWidth >= 700;
  const above = at.top - tall - 9 > 8;
  const x = beside ? at.right + 14 : Math.max(8, Math.min(at.left + at.width / 2 - w / 2, view.width - w - 8));
  const y = Math.max(8, Math.min(beside ? at.top + at.height / 2 - tall / 2 : above ? at.top - tall - 9 : at.bottom + 9, view.height - tall - 8));
  tip.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
  if (!isQuiet() && Date.now() - lastSeen > 300) tip.animate([{ opacity: 0, transform: beside ? 'translateX(-8px)' : `translateY(${above ? 6 : -6}px)` }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2, 1.4, .4, 1)' });
  // Read out with the element, unless that is already its name.
  if (!element.hasAttribute('aria-label') && element.dataset.tip) element.setAttribute('aria-describedby', 'tip');
}
export function hideTip() {
  clearTimeout(timer);
  if (!owner) return;
  owner.getAttribute('aria-describedby') === 'tip' && owner.removeAttribute('aria-describedby');
  owner = null;
  lastSeen = Date.now();
  tip.matches(':popover-open') && tip.hidePopover();
}
addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  // The page moved under a pointer at rest: nobody asked.
  if (!moved) return;
  const element = e.target.closest?.('[data-tip], [data-clip]');
  if (element === owner) return;
  hideTip();
  // At once when going from one to the next, after a moment otherwise.
  if (element) timer = setTimeout(show, Date.now() - lastSeen < 300 ? 0 : 380, element);
});
addEventListener('pointermove', () => { moved = true; }, { passive: true });
for (const kind of ['keydown', 'wheel', 'hashchange']) addEventListener(kind, () => { moved = false; }, { passive: true });
addEventListener('focusin', (e) => {
  hideTip();
  if (e.target.matches?.('[data-tip]:focus-visible')) show(e.target);
});
for (const kind of ['pointerdown', 'keydown', 'wheel', 'hashchange', 'focusout']) addEventListener(kind, hideTip, { passive: true });
