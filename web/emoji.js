// An emoji keyboard for every text field: a button that is there while someone types, and a window that stays open.
// A field says what it takes with data-emoji. 'any': also the server's own. 'standard': Discord would show those as code there.
import { loadEmoji } from './data.js';
import { h, isPhone, mine, rectOf, view } from './dom.js';
import { emojiMark, icon } from './icons.js';
import { enter, exit, isQuiet } from './motion.js';
import { overlays, toneButton } from './ui.js';

const FACES = ['😀', '😂', '😎', '🥳', '😍', '🤔', '😜', '🤩', '😇', '🥶', '🤠', '😴', '🤯', '🥰', '🤓', '😱'];
const KEPT = 24;
/** The field that emojis go into. */
let field = null;
/** What the window hangs on to: the button here, or the one in a message's toolbar. */
let anchor = null;
let panel = null;

// ---------- The button ----------

const face = h('span', { className: 'emoji-face' }, emojiMark(FACES[0]));
const button = h('button', { type: 'button', className: 'emoji-key', popover: 'manual', hidden: true, 'aria-label': 'Emoji', 'data-tip': 'Emoji', 'data-key': 'Ctrl .', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onpointerdown: (e) => e.preventDefault(), onclick: () => (panel ? close() : open(button)) }, face);

/** While a sheet is open, nothing outside of it can be seen or clicked. So it goes in there with the field, and on top as a popover. */
function lift(element) {
  const home = field?.closest('dialog') ?? document.body;
  if (element.parentNode !== home) home.append(element);
  if (!element.matches(':popover-open')) element.showPopover();
}

let turn = 0;
/** The next face, to be noticed. It waits while the window is open, and for those who don't want things to move. */
setInterval(() => {
  if (button.hidden || panel || document.hidden || isQuiet()) return;
  const next = emojiMark(FACES[++turn % FACES.length]);
  face.replaceChildren(next);
  next.animate([{ transform: 'scale(.4) rotate(-35deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: getComputedStyle(document.documentElement).getPropertyValue('--pop') });
}, 1400);

function show(isThere) {
  if (isThere) lift(button);
  if (button.hidden !== isThere) return;
  button.hidden = !isThere;
  if (isThere) enter(button, { y: 24, scale: 0.6, kind: 'pop' });
}
const takes = (element) => element?.matches?.('[data-emoji]');
addEventListener('focusin', ({ target }) => {
  if (takes(target)) {
    const isOther = target !== field;
    field = target;
    show(true);
    if (isOther) panel?.refill();
  } else if (!panel?.box.contains(target) && target !== button) (close(), show(false));
});
// The page behind a field that goes away keeps neither. A moment later, because focus may only be moving on.
addEventListener('focusout', () => setTimeout(() => !panel && !takes(document.activeElement) && document.activeElement !== button && show(false), 120));
addEventListener('hashchange', () => (close(), show(false)));
addEventListener('pointerdown', ({ target }) => panel && !panel.box.contains(target) && !button.contains(target) && !anchor?.contains(target) && !takes(target) && close(), true);
addEventListener('keydown', (e) => {
  if (e.key === '.' && (e.ctrlKey || e.metaKey) && (takes(e.target) || panel)) (e.preventDefault(), panel ? (close(), field.focus()) : open(button));
  else if (e.key === 'Escape' && panel) (e.preventDefault(), e.stopPropagation(), close(), !isPhone() && field.focus());
}, true);

// ---------- The window ----------

function insert(text) {
  if (!field?.isConnected) return close();
  const { selectionStart: from, selectionEnd: to, value, maxLength } = field;
  // Half an emoji is none.
  if (maxLength > 0 && value.length - (to - from) + text.length > maxLength) return panel.say('This field is full.');
  // With focus on a phone, its own keyboard would come up over the window.
  if (!isPhone()) {
    field.focus();
    // Through the browser, so that undo takes it back.
    if (document.execCommand('insertText', false, text)) return;
  }
  field.setRangeText(text, from, to, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

export function close() {
  if (!panel) return;
  const { box } = panel;
  panel = null;
  overlays.delete(close);
  button.setAttribute('aria-expanded', 'false');
  exit(box, { y: 8, scale: 0.97 }).then(() => box.remove());
  setTimeout(() => !panel && !takes(document.activeElement) && show(false), 120);
}

/** from: the button that was pressed. into: its field, for one that isn't focused. */
export function open(from, into = field) {
  if (panel) {
    const isSame = anchor === from;
    close();
    if (isSame) return;
  }
  anchor = from;
  field = into;
  let all = [];
  const name = h('span', { className: 'emoji-name' });
  const input = h('input', { type: 'text', className: 'menu-search', placeholder: 'Search emoji', 'aria-label': 'Search Emoji', autocomplete: 'off', spellcheck: false, oninput: () => draw(), onkeydown: (e) => {
    if (e.key === 'Enter') (e.preventDefault(), input.value.trim() && list.querySelector('button')?.click());
    if (e.key === 'ArrowDown') (e.preventDefault(), list.querySelector('button')?.focus());
  } });
  const jumps = h('div', { className: 'emoji-jumps' });
  const list = h('div', { className: 'emoji-list', onpointerover: ({ target }) => tell(target.closest('button')), onfocusin: ({ target }) => tell(target), onkeydown: step });
  const box = h('div', { className: `emoji-panel${isPhone() ? ' low' : ''}`, popover: 'manual', role: 'dialog', 'aria-label': 'Emoji' }, h('div', { className: 'menu-top' }, icon('search'), input, toneButton(() => load())), jumps, list, h('div', { className: 'emoji-foot' }, name));

  const tell = (key) => key?.dataset.name && name.replaceChildren(emojiMark(key.dataset.value), h('span', {}, key.dataset.name));
  const key = (o) => h('button', { type: 'button', 'data-value': o.value, 'data-name': o.label, 'aria-label': o.label, onpointerdown: (e) => e.preventDefault(), onclick: (e) => {
    // By keyboard, the next one is a few steps away, so it stays there.
    const isKeys = !e.detail && document.activeElement === e.currentTarget;
    mine.set('emoji', [o.value, ...mine.get('emoji', []).filter((v) => v !== o.value)].slice(0, KEPT));
    insert(o.value);
    if (isKeys) e.target.closest('button').focus();
  } }, emojiMark(o.value));
  function step(e) {
    const keys = [...list.querySelectorAll('button')];
    const at = keys.indexOf(document.activeElement);
    const top = keys[at]?.offsetTop;
    const across = keys.filter((k) => k.parentNode === keys[at]?.parentNode && k.offsetTop === top).length;
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key];
    if (!by || at < 0) return;
    e.preventDefault();
    (keys[at + by] ?? (by < 0 ? input : keys.at(-1))).focus();
  }
  function draw() {
    const wanted = input.value.trim().toLowerCase();
    // The server's own come as <:name:id>.
    const usable = all.filter((o) => field.dataset.emoji === 'any' || o.value[0] !== '<');
    const rank = (o) => (o.label.toLowerCase().startsWith(wanted) ? 0 : o.label.toLowerCase().includes(wanted) ? 1 : o.tags?.toLowerCase().includes(wanted) ? 2 : 3);
    const recent = mine.get('emoji', []).map((value) => usable.find((o) => o.value === value)).filter(Boolean);
    const groups = wanted
      ? [['Results', usable.map((o) => [rank(o), o]).filter(([r]) => r < 3).sort(([a], [b]) => a - b).map(([, o]) => o)]]
      : [['Recently Used', recent], ...Map.groupBy(usable, (o) => o.group)];
    const parts = groups.filter(([, items]) => items.length).map(([title, items]) => {
      const part = h('section', { 'aria-label': title }, !wanted && h('h3', {}, title), h('div', { className: 'emoji-grid' }, items.map(key)));
      part.style.setProperty('--rows', Math.ceil(items.length / 8));
      return [title, items[0], part];
    });
    list.replaceChildren(...(parts.length ? parts.map(([, , part]) => part) : [h('p', { className: 'menu-empty' }, 'No results.')]));
    list.scrollTop = 0;
    jumps.hidden = !!wanted;
    jumps.replaceChildren(...parts.map(([title, first, part]) => h('button', { type: 'button', 'aria-label': title, 'data-tip': title, onpointerdown: (e) => e.preventDefault(), onclick: () => (list.scrollTop = part.offsetTop - list.offsetTop) }, title === 'Recently Used' ? icon('clock') : emojiMark(first.value))));
  }
  const load = () => loadEmoji().then((found) => ((all = found), draw()), () => list.replaceChildren(h('p', { className: 'menu-empty' }, 'Failed to load. Try again.')));

  let timer;
  panel = { box, refill: draw, say(text) { name.textContent = text; clearTimeout(timer); timer = setTimeout(() => name.replaceChildren(), 2500); } };
  lift(box);
  overlays.add(close);
  button.setAttribute('aria-expanded', String(from === button));
  if (isPhone()) {
    field.blur();
    // The window takes the lower half.
    (field.closest('.row') ?? field).scrollIntoView({ block: 'start', behavior: isQuiet() ? 'auto' : 'smooth' });
  }
  else {
    // Next to its button, on the side with room.
    const at = rectOf(from);
    const [w, tall] = [box.offsetWidth, box.offsetHeight];
    box.style.left = `${Math.max(12, Math.min(at.left, view.width - w - 16))}px`;
    box.style.top = `${Math.max(12, at.bottom + 8 + tall <= view.height - 8 ? at.bottom + 8 : at.top - tall - 10 >= 12 ? at.top - tall - 10 : view.height - tall - 12)}px`;
    input.focus();
  }
  enter(box, { y: isPhone() ? 220 : 14, scale: isPhone() ? 1 : 0.95, kind: 'slide' });
  load();
}
