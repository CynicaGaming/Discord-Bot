// Small shared parts: elements, chips, switches, toasts, menus and sheets.
import { nextTone, toneNow } from './data.js';
import { h, isPhone, own, rectOf, view } from './dom.js';
import { emojiMark, glyph, icon } from './icons.js';
import { enter, exit, glide, isQuiet, stagger } from './motion.js';
import { bitten, skin } from './shape.js';
import { hideTip } from './tip.js';
import { virtual } from './virtual.js';

// ---------- Colors of modules ----------

const WHEEL = [[0, 0.73, 0.17], [35, 0.73, 0.17], [60, 0.79, 0.16], [92, 0.87, 0.17], [125, 0.85, 0.18], [155, 0.79, 0.16], [185, 0.79, 0.12], [225, 0.78, 0.12], [262, 0.7, 0.16], [300, 0.73, 0.15], [345, 0.77, 0.15], [360, 0.73, 0.17]];
export function colorOf(look) {
  if (look?.hue === undefined) return null;
  const { hue } = look;
  const next = Math.max(1, WHEEL.findIndex(([at]) => at >= hue));
  const [a, b] = [WHEEL[next - 1], WHEEL[next]];
  const part = (hue - a[0]) / (b[0] - a[0]);
  const between = (i) => (a[i] + (b[i] - a[i]) * part).toFixed(3);
  return `oklch(${between(1)} ${between(2)} ${hue})`;
}
/** A module's sign: its icon in its own color while on, gray while off. */
export function chip(module, className = '', isOn = module.enabled || module.alwaysOn) {
  const element = h('span', { className: `chip ${className}${isOn ? '' : ' off'}` }, glyph(module));
  const color = colorOf(module.look);
  if (color) element.style.setProperty('--hue', color);
  return element;
}
/** A person or a server: their picture, or their first letter. */
export const avatar = (name, className = '', picture = null) => h('span', { className: `avatar ${className}`, 'aria-hidden': 'true' }, [...name][0], picture && h('img', { src: picture, alt: '', onerror: (e) => e.target.remove() }));

export function toggle({ checked, label, id, onchange, disabled }) {
  return h('span', { className: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked, id, disabled, 'aria-label': label, onchange: (e) => onchange(e.target.checked) }));
}

// ---------- What lies over the page ----------

export const overlays = new Set();
/** Closes every menu, dialog and picker, for when the page under them changes. */
export const closeAll = () => (hideTip(), overlays.forEach((close) => close()));
/** Runs again whenever there is more or less room, or what is in the box grows. A phone that becomes wide, or the other way, closes it. */
function stayInside(box, place, close) {
  const low = isPhone();
  const again = () => (isPhone() === low ? place() : close());
  const watch = new ResizeObserver(place);
  watch.observe(box);
  addEventListener('resize', again);
  return () => (watch.disconnect(), removeEventListener('resize', again));
}
/** How much of the screen the keyboard of a phone covers. What comes from below stands on top of it. */
const underKeys = () => (visualViewport?.scale === 1 ? own(Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop)) : 0);
visualViewport?.addEventListener('resize', () => document.documentElement.style.setProperty('--keys', `${Math.round(underKeys())}px`));
/** A press next to an open menu closes it and still does what it was meant for, such as opening the next menu. On the menu's own button it only closes. */
const closeAt = async ({ type, clientX, clientY }, close, anchor) => {
  await close();
  // The focus goes back to the button first.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const under = document.elementFromPoint(clientX, clientY);
  if (!under || document.querySelector('dialog[open]')?.contains(under) === false) return;
  if (type === 'contextmenu') return void under.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }));
  const target = under.closest('a[href], button, label, input, textarea');
  if (!target || target === anchor) return;
  if (target.matches('input:not([type=checkbox], [type=radio]), textarea')) target.focus();
  else target.click();
};

/** Notes come in at the bottom, their sign in a bite of their corner. The newest is on top, and there are never more than three. */
const toast = document.getElementById('toast');
/** Notes about the last page go with it. Problems stay to be read, and so does a way back. */
export const closeNotes = () => { for (const note of toast.children) note.leave?.(); };
toast.popover = 'manual';
/** action: [what the button says, what it does]. */
export function say(text, { detail, bad = false, sign, action } = {}) {
  let timer;
  const hide = () => {
    clearTimeout(timer);
    if (note.inert) return;
    const others = [...toast.children].filter((n) => n !== note).map((n) => [n, rectOf(n).top]);
    exit(note, { x: 40, scale: 0.94 }).then(() => {
      note.remove();
      for (const [other, top] of others) enter(other, { y: top - rectOf(other).top, kind: 'soft', fade: false });
      if (!toast.children.length) toast.hidePopover();
    });
  };
  const note = h('div', { className: `note${bad ? ' bad' : ''}`, onpointerenter: () => clearTimeout(timer), onpointerleave: () => wait() },
    h('span', { className: 'note-sign' }, sign ?? icon(bad ? 'warning' : 'check')),
    h('div', {}, h('strong', {}, text), detail && h('small', {}, detail)),
    action && h('button', { type: 'button', className: 'button small plain', onclick: () => (hide(), action[1]()) }, action[0]),
    h('button', { type: 'button', className: 'icon-button', 'aria-label': 'Dismiss', onclick: hide }, icon('close')));
  // One that came just now is about the page that is opening.
  const since = Date.now();
  if (!bad && !action) note.leave = () => Date.now() - since > 700 && hide();
  const wait = () => (timer = setTimeout(hide, Math.max(bad ? 8000 : 4500, text.length * 80)));
  // Over an open dialog too.
  if (toast.matches(':popover-open')) toast.hidePopover();
  toast.showPopover();
  const old = [...toast.children].map((n) => [n, rectOf(n).top]);
  toast.append(note);
  skin(note, (w, tall) => bitten(w, tall, { r: 24, corner: 'left', radius: 10 }));
  for (const [other, top] of old) enter(other, { y: top - rectOf(other).top, kind: 'soft', fade: false });
  if (toast.children.length > 3) toast.firstChild.remove();
  enter(note, { y: 50, scale: 0.92, kind: 'pop' });
  enter(note.querySelector('.note-sign'), { scale: 0.2, delay: 50, kind: 'pop' });
  wait();
}

const BITE = 27;
/** The outline of a dialog with its close button in the corner. */
function notch(dialog, low) {
  skin(dialog, (w, tall) => bitten(w, tall, { r: BITE, radius: 10, flat: low }));
}
/** A panel over the page: from the bottom on phones, from the right on anything larger, in the middle if asked. Returns how to close it. */
export function openSheet({ title, content, className = '', middle = false, foot, isDirty, onclose }) {
  const low = isPhone();
  const away = low ? { y: 600 } : middle ? { y: 24, scale: 0.95 } : { x: 460 };
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    overlays.delete(close);
    dialog.classList.add('closing');
    exit(dialog, { ...away, duration: middle && !low ? 90 : 120 }).then(() => dialog.close());
  };
  /** Closed by the person. What they typed isn't thrown away unasked. */
  const leave = () => (isDirty?.() ? ask({ title: 'Discard Changes?', text: "What you entered isn't saved.", yes: 'Discard', sign: 'trash', onyes: close }) : close());
  const head = h('header', { className: 'sheet-head' }, low && h('span', { className: 'handle' }), h('h2', {}, title));
  const dialog = h('dialog', { className: `sheet ${low ? 'low' : middle ? 'middle' : 'side'} ${className}`, 'aria-label': title, onclose: () => (dialog.remove(), onclose?.()), oncancel: (e) => (e.preventDefault(), leave()), onclick: (e) => e.target === dialog && leave() },
    h('div', { className: 'sheet-body' }, head, h('div', { className: 'sheet-content' }, content), foot && h('footer', { className: 'sheet-foot' }, foot)),
    h('button', { type: 'button', className: 'bite-button', 'aria-label': 'Close', onclick: leave }, icon('close')));
  document.body.append(dialog);
  overlays.add(close);
  dialog.showModal();
  notch(dialog, low);
  enter(dialog, low ? { y: 320, kind: 'soft' } : middle ? { y: 36, scale: 0.92, kind: 'pop' } : { x: 320, kind: 'soft' });
  enter(dialog.querySelector('.bite-button'), { scale: 0.2, delay: 50, kind: 'pop' });
  if (low) dragDown(dialog, head, leave, () => !isDirty?.());
  return close;
}
/** Asks before something that can't be taken back. */
export function ask({ title, text, yes, sign = 'warning', bad = true, onyes }) {
  const close = openSheet({ title, middle: true, className: 'ask', content: h('p', { className: 'soft' }, text), foot: [
    h('button', { type: 'button', className: 'button plain', onclick: () => close() }, 'Cancel'),
    h('button', { type: 'button', className: bad ? 'button danger' : 'button', onclick: () => (close(), onyes()) }, icon(sign), yes)] });
}
/** A small panel next to a button, for pickers. A sheet on phones. */
export function openPop({ anchor, title, content, width = 300, onclose }) {
  if (isPhone()) return openSheet({ title, content, onclose });
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    overlays.delete(close);
    anchor.setAttribute?.('aria-expanded', 'false');
    return exit(box, { y: -6, scale: 0.97, duration: 80 }).then(() => dialog.close());
  };
  const box = h('div', { className: 'menu-box pop' }, content);
  box.style.width = `${width}px`;
  const dialog = h('dialog', { className: 'menu near', 'aria-label': title, oncancel: (e) => (e.preventDefault(), close()), onpointerdown: (e) => e.target === dialog && closeAt(e, close, anchor), onclose: () => (stop(), dialog.remove(), anchor.focus?.({ preventScroll: true }), onclose?.()) }, box);
  document.body.append(dialog);
  overlays.add(close);
  anchor.setAttribute?.('aria-expanded', 'true');
  dialog.showModal();
  const at = rectOf(anchor);
  // Stays on the side it opened on, also when it grows.
  const up = view.height - at.bottom < box.offsetHeight + 16 && at.top > view.height - at.bottom;
  box.classList.toggle('up', up);
  const place = () => {
    const now = anchor.isConnected ? rectOf(anchor) : at;
    box.style.left = `${Math.max(12, Math.min(now.left, view.width - width - 12))}px`;
    box.style.top = `${Math.max(12, Math.min(up ? now.top - box.offsetHeight - 8 : now.bottom + 8, view.height - box.offsetHeight - 12))}px`;
  };
  place();
  const stop = stayInside(box, place, close);
  enter(box, { y: up ? 14 : -14, scale: 0.94, kind: 'slide' });
  return close;
}

/** Follows the finger, and closes when it's let go far enough down. The close button does the same without dragging. */
function dragDown(dialog, grip, close, mayGo) {
  let start = null;
  let by = 0;
  grip.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    start = own(e.clientY);
    by = 0;
  });
  grip.addEventListener('pointermove', (e) => {
    if (start === null || !e.buttons) return;
    by = own(e.clientY) - start;
    // Not before it really moves: a captured mouse sends its click here, and not to what was pressed.
    if (Math.abs(by) > 5) grip.setPointerCapture(e.pointerId);
    // Pulling up gives a little, like rubber.
    dialog.style.translate = `0 ${by > 0 ? by : by / 6}px`;
  });
  const end = () => {
    if (start === null) return;
    start = null;
    if (by > 110 && mayGo()) return close();
    if (by > 110) close();
    const from = dialog.style.translate;
    dialog.style.translate = '';
    if (!isQuiet()) dialog.animate([{ translate: from }, { translate: '0 0' }], { duration: 280, easing: getComputedStyle(document.documentElement).getPropertyValue('--spring') });
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}

// ---------- Menus ----------

let menuCount = 0;
/**
 * One menu for everything there is to pick from. Next to its button with a mouse, a sheet from the bottom on phones.
 * options: [{ value, label, detail, group, icon, color, emoji, mark, problem }], or a function that promises them.
 * at: opens at a point instead of next to a button, for right clicks.
 * multiple: stays open, and onpick gets all that is picked. Without an anchor it opens in the middle.
 * find(text): asks for what matches instead of searching in options, for lists that are too long to have here.
 * tool(refresh): a button next to the search. refresh loads the options again.
 */
export function openMenu({ anchor, at: point, title, options, selected = [], multiple = false, search, placeholder = 'Search', onpick, wide = false, find, onfound, tool }) {
  // A right click is a button without a size.
  if (point) anchor = { getBoundingClientRect: () => ({ left: point.x, right: point.x, top: point.y - 4, bottom: point.y - 4, width: 0 }) };
  const low = isPhone();
  const id = `menu-${++menuCount}`;
  const size = low ? 50 : wide ? 48 : 38;
  let all = [];
  let lines = [];
  let picked = [...selected];
  let active = -1;
  let list;

  const scroller = h('div', { className: 'menu-list', id, role: 'listbox', tabIndex: -1, 'aria-label': title, 'aria-multiselectable': multiple || null });
  const input = h('input', { type: 'text', className: 'menu-search', placeholder, 'aria-label': `${placeholder} ${title}`, autocomplete: 'off', spellcheck: false, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': id, oninput: () => (find ? later() : filter()) });
  const empty = h('p', { className: 'menu-empty', hidden: true }, 'No results.');
  const searchRow = h('div', { className: 'menu-top' }, icon('search'), input, tool?.(() => options().then((found) => ((all = found), filter()))));
  const foot = multiple && h('footer', { className: 'menu-foot' }, h('span', {}), h('button', { type: 'button', className: 'button small', onclick: () => close() }, 'Done'));
  const box = h('div', { className: 'menu-box' }, low && h('span', { className: 'handle' }), low && h('h2', { className: 'menu-title' }, title), searchRow, scroller, empty, foot);
  const dialog = h('dialog', { className: `menu ${low ? 'low' : anchor ? 'near' : 'middle'}`, 'aria-label': title, oncancel: (e) => (e.preventDefault(), close()), onclick: (e) => e.target === dialog && (low ? close() : closeAt(e, close, anchor)), oncontextmenu: (e) => (e.preventDefault(), e.target === dialog && (low ? close() : closeAt(e, close, anchor))), onclose: () => (stop(), list?.stop(), dialog.remove(), anchor?.focus?.({ preventScroll: true })), onkeydown: onKey });

  // What is found somewhere else comes a moment after typing. Only the newest answer counts.
  let [asked, timer] = [0, 0];
  function later() {
    clearTimeout(timer);
    const id = ++asked;
    const text = input.value.trim();
    timer = setTimeout(async () => {
      const found = text ? await find(text).catch(() => null) : options;
      if (id !== asked || closing) return;
      const kept = all.filter((o) => picked.includes(o.value));
      all = [...(text ? [] : kept), ...(found ?? []).filter((o) => text || !kept.some((k) => k.value === o.value))];
      onfound?.(found ?? []);
      empty.textContent = found ? (text ? 'No results. Search by the start of a name.' : `Type to search. ${title}.`) : 'Failed to load. Try again.';
      filter();
    }, text ? 250 : 0);
  }
  let closing = false;
  function close() {
    if (closing) return;
    closing = true;
    overlays.delete(close);
    dialog.classList.add('closing');
    anchor?.setAttribute?.('aria-expanded', 'false');
    return exit(box, low ? { y: 300, duration: 110 } : { y: -6, scale: 0.97, duration: 80 }).then(() => dialog.close());
  }
  const count = () => foot && (foot.firstChild.textContent = picked.length ? `${picked.length} picked` : 'None selected');

  function choose(option) {
    if (!option || option.problem) return;
    if (!multiple) {
      close();
      return onpick(option.value, option);
    }
    picked = picked.includes(option.value) ? picked.filter((v) => v !== option.value) : [...picked, option.value];
    onpick(picked);
    count();
    const at = lines.indexOf(option);
    list.refresh(at, at);
    mark(at);
  }
  /** What was searched for, lit up in the name. */
  function hit(label) {
    const wanted = input.value.trim().toLowerCase().replace(/^[#@]/, '');
    const from = wanted ? label.toLowerCase().indexOf(wanted) : -1;
    return from < 0 ? label : [label.slice(0, from), h('mark', {}, label.slice(from, from + wanted.length)), label.slice(from + wanted.length)];
  }
  function line(index) {
    const option = lines[index];
    if (option.heading) return h('div', { className: 'menu-heading', role: 'presentation' }, option.heading);
    const isPicked = picked.includes(option.value);
    const dot = option.color !== undefined && h('span', { className: 'dot' });
    if (dot && option.color !== '#000000') dot.style.background = option.color;
    return h(
      'div',
      { className: `option${isPicked ? ' picked' : ''}${option.bad ? ' bad' : ''}${option.problem ? ' blocked' : ''}${index === active ? ' active' : ''}`, role: 'option', id: `${id}-${index}`, 'aria-selected': String(isPicked), 'aria-disabled': option.problem ? 'true' : null, 'aria-setsize': lines.length, 'aria-posinset': index + 1, onclick: () => choose(option), onpointermove: () => active !== index && !low && mark(index) },
      option.mark?.() ?? (option.emoji ? emojiMark(option.emoji) : option.icon ? icon(option.icon) : dot),
      h('span', { className: 'option-text' }, h('span', { className: 'option-label' }, hit(option.label)), (option.problem || option.detail) && h('small', {}, option.problem || option.detail)),
      option.keys && h('kbd', {}, option.keys),
      multiple ? h('span', { className: 'tick' }, isPicked && icon('check')) : isPicked && icon('check'),
    );
  }
  // The highlight slides from line to line, wherever the pointer or the arrow keys go.
  const light = h('i', { className: 'menu-light', hidden: true });
  function mark(index) {
    list.row(active)?.classList.remove('active');
    const isFirst = active < 0;
    active = index;
    light.hidden = index < 0;
    light.classList.toggle('still', isFirst);
    light.style.height = `${size}px`;
    light.style.translate = `0 ${index * size}px`;
    if (index < 0) return input.removeAttribute('aria-activedescendant');
    list.row(index)?.classList.add('active');
    input.setAttribute('aria-activedescendant', `${id}-${index}`);
  }
  function filter() {
    const wanted = input.value.trim().toLowerCase().replace(/^[#@]/, '');
    const rank = (o) => (o.label.toLowerCase().startsWith(wanted) ? 0 : o.label.toLowerCase().includes(wanted) ? 1 : `${o.detail ?? ''} ${o.tags ?? ''}`.toLowerCase().includes(wanted) ? 2 : 3);
    const found = find ? all : wanted ? all.map((o) => [rank(o), o]).filter(([r]) => r < 3).sort(([a], [b]) => a - b).map(([, o]) => o) : all.filter((o) => !o.quiet);
    lines = [];
    let group;
    for (const option of found) {
      if (!wanted && option.group && option.group !== group) lines.push({ heading: (group = option.group) });
      lines.push(option);
    }
    empty.hidden = lines.length > 0;
    scroller.hidden = !lines.length;
    active = -1;
    light.hidden = true;
    scroller.scrollTop = 0;
    fit();
    list.reset({ count: lines.length });
    const start = wanted ? 0 : lines.findIndex((o) => o.value !== undefined && picked.includes(o.value));
    if (start >= 0) (mark(start), list.reveal(start));
  }
  function step(by) {
    let next = active;
    do next += by;
    while (lines[next] && (lines[next].heading || lines[next].problem));
    if (!lines[next]) return;
    mark(next);
    list.reveal(next);
    mark(next);
  }
  function onKey(event) {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 1, PageUp: -1 }[event.key];
    if (by) {
      event.preventDefault();
      for (let i = 0; i < (event.key.startsWith('Page') ? 8 : 1); i++) step(by);
    } else if (event.key === 'Enter' && !event.target.closest('button')) {
      event.preventDefault();
      choose(lines[active]);
    }
  }
  /** As tall as what is in it, up to the room there is, on the side with more of it. */
  function fit() {
    const wantedHeight = lines.length * size + 2;
    if (low) return void (scroller.style.height = `${Math.max(50, Math.min(wantedHeight, view.height * 0.62, view.height - underKeys() - (box.offsetHeight - scroller.offsetHeight) - 24))}px`);
    if (!anchor) return void (scroller.style.height = `${Math.min(wantedHeight, view.height * 0.55)}px`);
    const at = rectOf(anchor);
    const [below, above] = [view.height - at.bottom - 20, at.top - 20];
    const extra = (searchRow.hidden ? 0 : 43) + (foot ? 44 : 0) + empty.offsetHeight + 10;
    const up = below < Math.min(wantedHeight + extra, 300) && above > below;
    // With hardly any room on either side it covers its button.
    const room = Math.max((up ? above : below) - extra, Math.min(wantedHeight, 160));
    const tall = !lines.length ? 0 : Math.max(size, Math.min(wantedHeight, 380, room, view.height - 24 - extra));
    scroller.style.height = `${tall}px`;
    const most = view.height - 12 - tall - extra;
    const width = Math.min(Math.max(at.width, wide ? 360 : point ? 200 : 284), view.width - 24);
    box.style.width = `${width}px`;
    box.style.left = `${Math.max(12, Math.min(at.left, view.width - width - 12))}px`;
    if (up) (box.style.bottom = `${Math.max(12, Math.min(view.height - at.top + 6, most))}px`), (box.style.top = 'auto');
    else (box.style.top = `${Math.max(12, Math.min(at.bottom + 6, most))}px`), (box.style.bottom = 'auto');
    box.classList.toggle('up', up);
  }
  function fill(found) {
    all = found;
    searchRow.hidden = !(search ?? (!!find || all.length > 8));
    scroller.replaceChildren();
    list = virtual(scroller, { count: 0, size, draw: line });
    list.box.append(light);
    filter();
    count();
    if (!(low && !wide) && !searchRow.hidden) input.focus();
    else scroller.focus();
  }

  dialog.append(box);
  document.body.append(dialog);
  const resized = () => (isPhone() === low ? (fit(), list?.reveal(Math.max(0, active))) : close());
  addEventListener('resize', resized);
  visualViewport?.addEventListener('resize', resized);
  const stop = () => (removeEventListener('resize', resized), visualViewport?.removeEventListener('resize', resized));
  overlays.add(close);
  anchor?.setAttribute?.('aria-expanded', 'true');
  dialog.showModal();
  if (typeof options === 'function') {
    lines = Array.from({ length: 7 }, () => ({}));
    fit();
    scroller.append(...lines.map(() => h('div', { className: 'option ghost' }, h('span', { className: 'bone round' }), h('span', { className: 'bone' }))));
    options().then(fill);
  } else {
    fill(options);
    if (find && !options.length) (empty.textContent = 'Type a name to search.'), fit();
  }
  enter(box, low ? { y: 260, kind: 'soft' } : { y: box.classList.contains('up') ? 14 : -14, scale: 0.95, kind: 'slide' });
  if (low) dragDown(dialog, box, close);
  if (list) stagger(list.rows().filter((_, i) => i < 12), { y: 8, kind: 'soft' });
  return close;
}

/** Goes to the next skin tone with every click. */
export function toneButton(refresh) {
  const button = h('button', { type: 'button', className: 'tone', onpointerdown: (e) => e.preventDefault(), onclick: () => (nextTone(), draw(), refresh()) });
  const draw = () => {
    const { sign, name } = toneNow();
    button.replaceChildren(emojiMark(sign));
    button.dataset.tip = `Skin Tone: ${name}`;
    button.setAttribute('aria-label', button.dataset.tip);
  };
  draw();
  return button;
}

// ---------- One of a few ----------

let segCount = 0;
/** A few short choices side by side. The highlight slides to what is picked. Without room for one line, they take two. */
export function segments({ options, value, label, onchange }) {
  const name = `seg-${++segCount}`;
  const box = h('div', { className: 'segments', role: 'radiogroup', 'aria-label': label });
  const labels = options.map((o) => h('label', { 'data-tip': o.tip }, h('input', { type: 'radio', name, value: o.value, checked: o.value === value, 'aria-label': o.tip ?? o.label, onchange: () => (move(labels[options.indexOf(o)]), onchange(o.value)) }), o.icon ? icon(o.icon) : h('span', {}, o.label)));
  const move = glide(box);
  box.append(...labels);
  const fit = () => {
    if (!box.parentElement?.clientWidth) return;
    // First closer together, and only then on more than one line.
    box.classList.remove('tight', 'wrap');
    for (const next of ['tight', 'wrap']) if (box.scrollWidth > box.clientWidth + 1) box.classList.add(next);
  };
  new ResizeObserver(fit).observe(box);
  queueMicrotask(() => (fit(), move(labels[options.findIndex((o) => o.value === value)])));
  box.set = (v) => {
    const i = options.findIndex((o) => o.value === v);
    if (labels[i]) (labels[i].firstChild.checked = true), move(labels[i]);
  };
  return box;
}

export function tabs(names, current, onchange) {
  const buttons = names.map((name) => h('button', { type: 'button', role: 'tab', onclick: () => pick(name) }, h('span', {}, name)));
  const bar = h('div', { className: 'tabs', role: 'tablist', onkeydown: (e) => {
    const next = names[names.indexOf(current) + ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? 0)];
    if (next && next !== current) (pick(next), buttons[names.indexOf(next)].focus());
  } });
  const move = glide(bar);
  bar.append(...buttons);
  const show = () => buttons.forEach((tab, i) => {
    const isOpen = names[i] === current;
    tab.setAttribute('aria-selected', isOpen);
    tab.tabIndex = isOpen ? 0 : -1;
    if (isOpen) move(tab);
  });
  // More to the side: that end fades out.
  const ends = () => {
    bar.classList.toggle('more-left', bar.scrollLeft > 4);
    bar.classList.toggle('more-right', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 4);
  };
  bar.addEventListener('scroll', ends, { passive: true });
  new ResizeObserver(ends).observe(bar);
  function pick(name) {
    if (name === current) return;
    const by = Math.sign(names.indexOf(name) - names.indexOf(current));
    current = name;
    show();
    const tab = buttons[names.indexOf(name)];
    bar.scrollTo({ left: tab.offsetLeft - bar.clientWidth / 2 + tab.offsetWidth / 2, behavior: isQuiet() ? 'auto' : 'smooth' });
    onchange(name, by);
  }
  show();
  bar.pick = pick;
  return bar;
}

/** Our own right-click menu. options: [{ label, icon, run, keys, group, bad }]. Holding Shift gives the browser's. */
export function contextMenu(event, title, options) {
  if (event.shiftKey) return;
  event.preventDefault();
  event.stopPropagation();
  const isKey = event.clientX <= 0 && event.clientY <= 0;
  const box = event.target.getBoundingClientRect();
  openMenu({ at: isKey ? { x: box.left + 12, y: box.bottom } : { x: event.clientX, y: event.clientY }, title, search: false, options: options.filter(Boolean).map((o) => ({ ...o, group: null, value: o.run })), onpick: (run) => setTimeout(run, 0) });
}
