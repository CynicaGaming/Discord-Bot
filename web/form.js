// The settings of a module, or of one entry in a list. Most lists open as a page of their own, so little nests on screen.
import { drawCard } from './card.js';
import { colorButton } from './color.js';
import { curveEditor } from './curve.js';
import { ask as askBot, loadEmoji, me, newItem, server } from './data.js';
import { h, words } from './dom.js';
import { editor } from './editor.js';
import { emojiMark, icon } from './icons.js';
import { enter, exit, glide, isQuiet, SPRING } from './motion.js';
import { sortable } from './sort.js';
import { ask, contextMenu, openMenu, say, segments, toggle, toneButton } from './ui.js';

let count = 0;

/** Puts what is wrong under the field that it starts with, and goes there. False if it names none that is on screen. */
export function markProblem(root, text) {
  for (const old of root.querySelectorAll('.row-problem')) old.clear();
  const nameOf = (row) => row.querySelector('.label, label')?.textContent ?? '';
  const row = [...root.querySelectorAll('.row')].filter((r) => r.checkVisibility() && nameOf(r) && text.startsWith(`${nameOf(r)} `)).sort((a, b) => nameOf(b).length - nameOf(a).length)[0];
  if (!row) return false;
  const control = row.querySelector('input, textarea, .pick, button');
  const note = h('p', { className: 'row-problem', role: 'alert' }, icon('warning'), text);
  note.clear = () => (note.remove(), control?.removeAttribute('aria-invalid'));
  row.append(note);
  control?.setAttribute('aria-invalid', 'true');
  control?.focus();
  row.addEventListener('input', note.clear, { once: true });
  return true;
}

/** What an entry is called: what its title field says, or its number. */
export function entryTitle(field, item, index) {
  const { titleKey, prefix = '' } = field;
  const title = item[titleKey];
  const { options, type } = field.fields[titleKey];
  const given = type === 'roles' ? title.map((id) => server.roles.find((r) => r.id === id)?.name ?? 'Deleted Role').join(', ')
    : options ? options.find((o) => o.value === title)?.label
    : title && `${prefix}${String(title).replace(/^https?:\/\/(www\.)?/, '').slice(0, 80)}`;
  return given || `${field.item} ${index + 1}`;
}
/** A few words about an entry, so it needn't be opened to know what it does. */
function about(field, item) {
  const parts = [];
  for (const [key, f] of Object.entries(field.fields)) {
    if (key === field.titleKey || f.entry || f.partOf) continue;
    const value = item[key];
    if (f.type === 'choice') parts.push(f.options.find((o) => o.value === value)?.label);
    else if (f.type === 'channel' && value) parts.push(`#${server.channels.find((c) => c.id === value)?.name ?? 'deleted'}`);
    else if (f.type === 'list' && value.length) parts.push(`${value.length} ${value.length === 1 ? f.item : f.label}`);
    else if (f.type === 'text' && value && !f.showIf) parts.push(value);
    if (parts.filter(Boolean).length === 2) break;
  }
  return parts.filter(Boolean).join(' · ');
}

/** context: { path, changed, module, isDirty }. Returns [{ tab, element }]. */
export function drawForm(fields, values, context, parent = {}) {
  const rows = [];
  const isShown = ({ showIf }) => !showIf || [showIf].flat().some(holds);
  const holds = (c) => (typeof c === 'string' ? values[c] && isShown(fields[c]) : 'parent' in c ? c.is.includes(parent[c.parent]) : c.is.includes(values[c.field]) && isShown(fields[c.field]));
  function update(isFirst) {
    for (const { key, field, row } of rows) {
      if (field.relabel) row.querySelector('label, .label').textContent = field.relabel.is.includes(parent[field.relabel.parent]) ? field.relabel.label : field.label;
      const show = isShown(field) && (!field.extra || added.has(key));
      if (row.hidden === !show) continue;
      row.hidden = !show;
      if (show && !isFirst) enter(row, { y: -14, kind: 'slide' });
    }
    for (const { extras } of sections) {
      // Of a list, one more can always be added.
      const more = rows.filter(({ extras: at, field, key }) => at === extras && isShown(field) && (field.open ? values[key].length < field.max : field.extra && !added.has(key)));
      // Redrawn only when it changes, so that a button keeps the focus.
      const keys = String(more.map((r) => r.key));
      if (extras.dataset.keys === keys) continue;
      extras.dataset.keys = keys;
      extras.hidden = !more.length;
      extras.replaceChildren(...more.map((r) => h('button', { type: 'button', className: 'extra', 'aria-label': `Add ${r.field.item ?? r.field.label}`, onclick: () => add(r) }, icon('plus'), r.field.item ?? r.field.label)));
    }
    for (const { element, body } of sections) body.hidden = body.querySelector(':scope > .extras:not([hidden])') === null && ![...body.querySelectorAll('.row')].some((row) => !row.hidden && !row.parentElement.closest('[hidden]:not(.body)'));
  }
  /** Extras that are on screen: those in use, and those that were just added. */
  const added = new Set(Object.entries(fields).filter(([key, f]) => f.extra && (Array.isArray(values[key]) ? values[key].length : values[key] && values[key] !== f.default)).map(([key]) => key));
  function add({ key, field, row }) {
    added.add(key);
    if (field.open) row.firstElementChild.add();
    update();
    (field.open ? row.firstElementChild.lastElementChild : row).querySelector('input, textarea, .pick')?.focus();
  }
  const sections = [];
  let tab;
  for (const [key, field] of Object.entries(fields)) {
    tab = field.tab ?? tab;
    if (field.entry || field.partOf) continue;
    const set = (value) => {
      values[key] = value;
      if (field.extra && Array.isArray(value) && !value.length) added.delete(key);
      update();
      // The numbers under the curve follow the other settings.
      if (field.type !== 'curve') for (const { row } of rows) row.querySelector('.curve-box')?.refresh();
      if (/^card(Color|Accent)$/.test(key)) for (const { row } of rows) row.querySelector('.card-styles')?.paint();
      context.changed();
    };
    if (field.section || !sections.length) {
      const body = h('div', { className: 'body' });
      const head = field.header
        ? h('label', { className: 'section-head flip', 'data-setting': key }, h('h2', {}, field.section ?? field.label), toggle({ checked: values[key], label: field.section ?? field.label, onchange: set }))
        : field.section && h('div', { className: 'section-head' }, h('h2', {}, field.section));
      const extras = h('div', { className: 'extras', hidden: true });
      body.append(extras);
      sections.push({ tab, body, extras, element: h('section', { className: 'group' }, head, body) });
      if (field.header) {
        if (field.help) head.after(h('p', { className: 'section-help' }, words(field.help)));
        continue;
      }
    }
    const { extras } = sections.at(-1);
    const entry = { key, field, extras };
    const draw = () => {
      const row = drawField(key, field, values[key], set, context, values, fields);
      row.dataset.setting = key;
      if (field.half) row.classList.add(field.type === 'toggle' ? 'side-by-side' : 'half');
      if (field.extra && field.type !== 'list') {
        row.classList.add('with-remove');
        row.append(h('button', { type: 'button', className: 'icon-button', 'aria-label': `Remove ${field.label}`, 'data-tip': 'Remove', onclick: () => {
          added.delete(key);
          values[key] = field.default;
          const old = entry.row;
          entry.row = draw();
          entry.row.hidden = true;
          old.replaceWith(entry.row);
          set(field.default);
        } }, icon('trash')));
      }
      return row;
    };
    entry.row = draw();
    rows.push(entry);
    extras.before(entry.row);
  }
  // Most sections have nothing to add.
  for (const { extras } of sections) if (!rows.some((r) => r.extras === extras && (r.field.extra || r.field.open))) extras.remove();
  update(true);
  return sections;
}

function drawField(key, field, value, set, context, values, fields) {
  const id = `f${++count}`;
  const help = field.help && h('p', { className: 'help', id: `${id}-help` }, words(field.help));
  const describe = help ? { 'aria-describedby': `${id}-help` } : {};
  const name = h('label', { htmlFor: id }, field.label);
  const heading = h('span', { className: 'label', id: `${id}-label` }, field.label);
  // What is used while it is empty.
  if (field.profile && field.type === 'text') describe.placeholder = server.bot[field.profile];
  const inline = (label, control) => h('div', { className: 'row inline' }, h('div', { className: 'words' }, label, help), control);
  const block = (label, ...control) => h('div', { className: 'row' }, h('div', { className: 'words' }, label, help), ...control);

  /** A few short ones stand side by side, the rest open in a menu. */
  const choice = () => {
    const letters = field.options.reduce((sum, o) => sum + o.label.length, 0);
    if (field.options.length <= 4 && letters <= 30) return inline(heading, segments({ options: field.options, value, label: field.label, onchange: set }));
    return block(heading, picker({ id, field, set, get: () => values[key], options: field.options }));
  };
  /** The choice of a unit that is a part of this number. */
  const unitOf = () => {
    const [own, unit] = Object.entries(fields).find(([, f]) => f.partOf === key && f.type === 'choice') ?? [];
    return unit && { ...unit, get: () => values[own], set: (v) => ((values[own] = v), context.changed()) };
  };
  switch (field.type) {
    case 'toggle':
      return h('label', { className: 'row inline tappable' }, h('div', { className: 'words' }, h('span', { className: 'label' }, field.label), help), toggle({ checked: value, id, label: field.label, onchange: set }));
    case 'number':
      return inline(name, stepper(id, field, value, set, describe, unitOf()));
    case 'color':
      return inline(name, colorButton({ id, label: field.label, value, usual: field.default, auto: field.embed && server.embedColor, set }));
    case 'curve':
      return block(heading, curveEditor(values, () => set(values[key])));
    case 'choice': {
      if (!field.cards) return choice();
      const cards = field.options.map(({ value: style, label }) => h('label', {}, h('input', { type: 'radio', name: id, checked: value === style, onchange: () => (move(cards.find((c) => c.dataset.style === style)), set(style)) }), h('span', { className: 'card-face' }), h('span', {}, label)));
      field.options.forEach((o, i) => (cards[i].dataset.style = o.value));
      const box = h('div', { className: 'card-styles', role: 'radiogroup', 'aria-label': field.label });
      const move = glide(box, 'thumb ring');
      box.append(...cards);
      box.paint = () => cards.forEach((c, i) => c.children[1].replaceChildren(drawCard({ style: field.options[i].value, ground: values.cardColor, accent: values.cardAccent, name: me.user.name, level: 27, rank: 4, part: 0.6 }, true)));
      box.paint();
      queueMicrotask(() => move(cards.find((c) => c.dataset.style === values[key])));
      return block(heading, box);
    }
    case 'text': {
      const isRich = field.multiline || field.placeholders || field.mentions;
      const input = isRich ? editor({ id, field, value, set, values, describe }) : h(field.lines ? 'textarea' : 'input', { id, ...(field.lines ? { className: 'lines', rows: 3, spellcheck: false } : { type: field.clock ? 'datetime-local' : 'text' }), value, maxLength: field.maxLength, 'data-emoji': field.emoji, autocomplete: 'off', ...describe, oninput: (e) => set(e.target.value) });
      return block(name, input);
    }
    case 'emoji':
      return inline(heading, picker({ id, field, set, get: () => values[key], options: loadEmoji, emoji: true, empty: '', tool: toneButton, title: 'Pick an Emoji' }));
    case 'channel':
      return block(heading, picker({ id, field, set, get: () => values[key], empty: null, none: field.category ? 'Pick a Category' : 'Pick a Channel', options: field.category ? server.categories.map((c) => ({ value: c.id, label: c.name, icon: 'folder' })) : channels(field.voice) }));
    case 'channels':
      return block(heading, tokens({ id, field, get: () => values[key], set, options: channels(field.voice), what: 'Channels' }));
    case 'roles':
      // Only roles the bot hands out have to be harmless and within reach. One above this admin may stay if it's already there.
      return block(heading, tokens({ id, field, get: () => values[key], set, options: server.roles.map((r) => ({ value: r.id, label: r.name, color: r.color, problem: field.give && !(r.problem === 'Above Your Role' && value.includes(r.id)) ? r.problem : null })), what: 'Roles' }));
    case 'members': {
      const toOption = ({ id, name, detail }) => ({ value: id, label: name, detail, icon: 'user' });
      const find = async (query) => (await askBot(`members?${new URLSearchParams(query)}`)).map(toOption);
      return block(heading, tokens({ id, field, get: () => values[key], set, options: [], find: (text) => find({ q: text }), names: (ids) => find({ ids: ids.join(',') }), what: 'Members' }));
    }
    case 'button':
      return inline(heading, h('button', { type: 'button', id, className: 'button plain', onclick: (e) => {
        const button = e.currentTarget;
        if (context.isDirty()) return say('Save or Reset First', { detail: 'This action uses the saved settings.', bad: true });
        ask({ title: field.button, text: field.confirm, yes: field.button, sign: 'check', bad: false, onyes: async () => {
          button.disabled = true;
          try {
            say(field.button, { detail: (await askBot(`modules/${context.module.id}/run/${key}`, 'POST')).done });
          } catch (error) {
            say('Something Went Wrong', { detail: error.message, bad: true });
          }
          button.disabled = false;
        } });
      } }, field.button));
    case 'image':
      return field.profile ? h('div', { className: 'row on-profile' }, imagePicker(key, field, value, set, context.module)) : block(heading, imagePicker(key, field, value, set, context.module));
    case 'list':
      if (field.open) return h('div', { className: 'row list' }, openEntries(key, field, value, set, context));
      return h('div', { className: 'row list' }, field.label !== field.section && heading, help, entries(key, field, value, set, context));
  }
}
const channels = (withVoice) => [
  ...server.channels.map((c) => ({ value: c.id, label: c.name, icon: 'hash', group: c.category })),
  ...(withVoice ? server.voiceChannels.map((c) => ({ value: c.id, label: c.name, icon: 'volume', group: 'Voice' })) : []),
];

/** Where each picture field on the page takes what is pasted. */
const pasters = new WeakMap();
document.addEventListener('paste', (e) => {
  const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
  const boxes = [...document.querySelectorAll('.upload')];
  // Text on its way into a text field stays text.
  if (!file || !boxes.length || (e.target.closest?.('input, textarea, [contenteditable]') && e.clipboardData.getData('text/plain'))) return;
  e.preventDefault();
  const box = boxes.find((b) => b.matches(':hover')) ?? boxes.find((b) => b.matches(':focus-within')) ?? (boxes.length === 1 ? boxes[0] : null);
  if (box) pasters.get(box)(file);
  else say('Select an Image Field', { detail: 'Hover over the field you want, then paste again.', bad: true });
});
/** Takes a picture that is picked, dropped or pasted, and cuts it to size. */
function imagePicker(key, field, value, set, module) {
  const input = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => upload(input.files[0]) });
  const box = h('div', { className: field.profile ? `upload profile-${field.profile}` : 'upload', ondragover: (e) => (e.preventDefault(), box.classList.add('over')), ondragleave: () => box.classList.remove('over'), ondrop: (e) => (e.preventDefault(), box.classList.remove('over'), upload(e.dataTransfer.files[0])) });
  const choose = () => ((input.value = ''), input.click());
  const remove = () => ((value = null), set(value), draw());
  const source = () => (value ? `/api/servers/${server.id}/modules/${module.id}/images/${value}` : server.bot[field.profile]);
  /** In its place on the profile, where a click on the picture changes it too. */
  function drawProfile(note) {
    box.replaceChildren(input, h('button', { type: 'button', className: 'shot', tabIndex: -1, 'aria-hidden': 'true', disabled: !!note, onclick: choose }, source() && h('img', { src: source(), alt: '' }), h('span', {}, icon('pencil'))),
      h('div', { className: 'shot-tools' }, h('button', { type: 'button', className: 'button plain small', disabled: !!note, 'data-tip': `Click, drop or paste an image, ${field.width} × ${field.height}`, onclick: choose }, note ?? `Change ${field.label}`),
        value && !note && h('button', { type: 'button', className: 'icon-button', 'aria-label': `Remove ${field.label}`, 'data-tip': 'Use the Default', onclick: remove }, icon('trash'))));
  }
  function draw(note) {
    if (field.profile) return drawProfile(note);
    box.replaceChildren(input, h('button', { type: 'button', className: 'drop', disabled: !!note, onclick: choose },
      value ? h('img', { src: source(), alt: '' }) : icon('image'),
      h('span', {}, h('strong', {}, note ?? (value ? 'Replace Image' : 'Upload Image')), h('small', {}, 'Drag and drop, paste, or click to upload'), h('small', {}, `Recommended size: ${field.width} × ${field.height}`))),
      navigator.clipboard?.read && !note ? h('button', { type: 'button', className: 'icon-button', 'aria-label': `Paste ${field.label}`, 'data-tip': 'Paste', onclick: paste }, icon('copy')) : '',
      value && !note ? h('button', { type: 'button', className: 'icon-button', 'aria-label': `Remove ${field.label}`, 'data-tip': 'Remove', onclick: remove }, icon('trash')) : '');
  }
  async function paste() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) return upload(await item.getType(type));
      }
      say('No Image to Paste', { detail: 'Copy an image first.', bad: true });
    } catch {
      say('Paste Failed', { detail: 'Clipboard access was denied. Allow it, or paste with the keyboard.', bad: true });
    }
  }
  async function upload(file) {
    if (!file) return;
    draw('Uploading…');
    try {
      ({ value } = await askBot(`modules/${module.id}/images/${key}`, 'POST', await crop(file, field.width, field.height)));
      set(value);
      draw();
      enter(box.querySelector('img'), { scale: 0.9, kind: 'pop' });
    } catch (error) {
      draw();
      say('Upload Failed', { detail: error.status !== undefined ? error.message : "This file isn't a supported image.", bad: true });
    }
  }
  pasters.set(box, upload);
  draw();
  return box;
}
/** Fills the wanted size from the middle of the picture. Redrawing also drops location data from photos. */
async function crop(file, width, height) {
  const image = await createImageBitmap(file);
  const canvas = h('canvas', { width, height });
  const scale = Math.max(width / image.width, height / image.height);
  const [w, tall] = [image.width * scale, image.height * scale];
  canvas.getContext('2d').drawImage(image, (width - w) / 2, (height - tall) / 2, w, tall);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

function stepper(id, field, value, set, describe, unit) {
  const input = h('input', { id, type: 'number', inputMode: 'numeric', min: field.min, max: field.max, value, ...describe, oninput: () => changed() });
  const changed = () => (set(input.valueAsNumber), say());
  const by = (n) => {
    input.valueAsNumber = Math.min(field.max ?? Infinity, Math.max(field.min ?? 0, (input.valueAsNumber || 0) + n));
    changed();
    if (!isQuiet()) input.animate([{ transform: `translateY(${n > 0 ? 8 : -8}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: SPRING.pop[0] });
  };
  // "1 Hour", but "2 Hours".
  const nameOf = (o) => (input.valueAsNumber === 1 ? o.label.replace(/s$/, '') : o.label);
  const word = h('span', {});
  const pick = unit && h('button', { type: 'button', className: 'pick-unit', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: pick, title: unit.label, search: false, options: unit.options.map((o) => ({ ...o, label: nameOf(o) })), selected: [unit.get()], onpick: (v) => (unit.set(v), say()) }) }, word, icon('down'));
  function say() {
    if (!unit) return;
    word.textContent = nameOf(unit.options.find((o) => o.value === unit.get()));
    pick.setAttribute('aria-label', `${unit.label}: ${word.textContent}`);
  }
  say();
  return h('span', { className: 'stepper' },
    h('button', { type: 'button', 'aria-label': `Less, ${field.label}`, onclick: () => by(-1) }, icon('minus')), input, pick ?? (field.unit && h('span', { className: 'unit' }, field.unit)),
    h('button', { type: 'button', 'aria-label': `More, ${field.label}`, onclick: () => by(1) }, icon('plus')));
}

/** A button that shows what is picked and opens the menu. empty: what is saved for none, where none is allowed. */
function picker({ id, field, get, set, options, none, empty, emoji, tool, title = field.label }) {
  const menu = () => {
    if (empty === undefined || !get()) return options;
    const nothing = { value: empty, label: 'None', icon: 'close' };
    return typeof options === 'function' ? async () => [nothing, ...(await options())] : [nothing, ...options];
  };
  const button = h('button', { type: 'button', id, className: `pick${emoji ? ' pick-emoji' : ''}`, 'aria-haspopup': 'listbox', 'aria-labelledby': `${id}-label ${id}`, onclick: () => openMenu({ anchor: button, title, options: menu(), selected: [get()], tool, onpick: (v) => (set(v), draw(true)) }) });
  function draw(isNew) {
    const value = get();
    const option = emoji ? value && { label: '', emoji: value } : options.find((o) => o.value === value) ?? (value && { label: 'Deleted' });
    const shown = h('span', { className: option ? '' : 'none' }, option?.icon && icon(option.icon), option?.emoji && emojiMark(option.emoji), option?.label ?? none ?? 'Pick One');
    button.replaceChildren(shown, icon('down'));
    if (isNew) enter(shown, { y: 10, kind: 'pop' });
  }
  draw();
  return button;
}

/** What is picked as tokens, and one button to change it. find and names ask the bot, where there are too many to have here. */
function tokens({ id, field, get, set, options, find, names, what }) {
  const box = h('div', { className: 'tokens' });
  const known = new Map(options.map((o) => [o.value, o]));
  const learn = (found) => found.forEach((o) => known.set(o.value, o));
  function draw(before = get()) {
    const picked = get().map((v) => known.get(v) ?? { value: v, label: names ? '…' : 'Deleted' });
    box.replaceChildren(
      ...picked.map((o) => {
        const dot = o.color !== undefined && h('span', { className: 'dot' });
        if (dot && o.color !== '#000000') dot.style.background = o.color;
        const token = h('span', { className: 'token' }, o.icon ? icon(o.icon) : dot, h('span', {}, o.label), h('button', { type: 'button', 'aria-label': `Remove ${o.label}`, onclick: () => exit(token, { scale: 0.7 }).then(() => (set(get().filter((v) => v !== o.value)), draw())) }, icon('close')));
        if (!before.includes(o.value)) enter(token, { x: -12, scale: 0.8, kind: 'pop' });
        return token;
      }),
      button,
    );
    button.lastChild.textContent = picked.length ? 'Edit' : `Add ${what}`;
  }
  const button = h('button', { type: 'button', id, className: 'add', 'aria-haspopup': 'listbox', 'aria-label': `${field.label}, Edit`, onclick: () => openMenu({ anchor: button, title: field.label, options: find ? get().map((v) => known.get(v)).filter(Boolean) : options, find, onfound: learn, selected: get(), multiple: true, onpick: (next) => { const before = get(); set(next); draw(before); } }) }, icon('plus'), h('span', {}));
  draw();
  if (names && get().length) names(get()).then((found) => (learn(found), draw()), () => {});
  return box;
}

/** A copy of an entry is a new one, and so is everything in it. The bot gives them ids when they are saved. */
function twinOf(item) {
  const twin = structuredClone(item);
  const strip = (entry) => (delete entry.id, Object.values(entry).forEach((v) => Array.isArray(v) && v.forEach((e) => e && typeof e === 'object' && !Array.isArray(e) && strip(e))));
  strip(twin);
  return twin;
}

/** Entries with all their settings right here, one below the other. The button that adds one is among the extras. */
function openEntries(key, field, items, set, context) {
  const box = h('div', { className: 'entries-open', role: 'group', 'aria-label': field.label });
  function change(next) {
    items = next;
    set(items);
    draw();
  }
  box.add = () => {
    change([...items, newItem(field.fields)]);
    enter(box.lastElementChild, { y: -14, kind: 'slide' });
  };
  const tint = Object.keys(field.fields).find((k) => field.fields[k].embed);
  function draw() {
    box.replaceChildren(
      ...items.map((item, i) => {
        const title = `${field.item}${items.length > 1 ? ` ${i + 1}` : ''}`;
        const card = h('div', { className: 'entry-open', role: 'group', 'aria-label': title });
        // An embed has its color at the side, as in Discord.
        const paint = () => tint && card.style.setProperty('--side', item[tint] || server.embedColor);
        const form = drawForm(field.fields, item, { ...context, path: `${context.path}/${key}/${i}`, changed: () => (paint(), context.changed()) });
        card.append(
          h('div', { className: 'entry-head' }, h('strong', {}, title),
            i > 0 && h('button', { type: 'button', className: 'icon-button', 'aria-label': `Move ${title} Up`, 'data-tip': 'Move Up', onclick: () => change(items.toSpliced(i - 1, 2, item, items[i - 1])) }, icon('up')),
            h('button', { type: 'button', className: 'icon-button', 'aria-label': `Remove ${title}`, 'data-tip': 'Remove', onclick: () => {
              const before = items;
              change(items.filter((_, n) => n !== i));
              say(`${title} Removed`, { action: ['Undo', () => change(before)] });
            } }, icon('trash'))),
          ...form.map((s) => s.element));
        paint();
        return card;
      }),
    );
  }
  draw();
  return box;
}

const ENTRY = 72;
/** Entries as rows. Each opens a page, can be switched, and is moved by its grip or the arrow keys. */
/** In the middle of a sentence. What is all capitals stays so, such as XP. */
const lower = (name) => name.replace(/\S+/g, (w) => (w.length > 1 && w === w.toUpperCase() ? w : w.toLowerCase()));
function entries(key, field, items, set, context) {
  const switchKey = Object.keys(field.fields).find((k) => field.fields[k].entry);
  const box = h('div', { className: 'entries' });
  const path = (i) => `${context.path}/${key}/${i}`;
  function change(next) {
    items = next;
    set(items);
    draw();
  }
  function move(from, to) {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    change(next);
  }
  const undo = (before, what) => say(what, { action: ['Undo', () => change(before)] });
  function remove(i, row) {
    const title = entryTitle(field, items[i], i);
    exit(row, { x: -60 }).then(() => {
      const before = items;
      change(items.filter((_, n) => n !== i));
      rowsIn().slice(i).forEach((below) => enter(below, { y: ENTRY, fade: false }));
      undo(before, `${title} Removed`);
    });
  }
  function copy(i) {
    const before = items;
    const twin = twinOf(items[i]);
    if (typeof twin[field.titleKey] === 'string' && field.fields[field.titleKey].type === 'text') twin[field.titleKey] = `${twin[field.titleKey]} Copy`.slice(0, field.fields[field.titleKey].maxLength);
    change(items.toSpliced(i + 1, 0, twin));
    enter(rowsIn()[i + 1], { y: -ENTRY, scale: 0.96, kind: 'pop' });
    rowsIn().slice(i + 2).forEach((below) => enter(below, { y: -ENTRY, fade: false }));
    undo(before, 'Copied');
  }
  const rowsIn = () => [...box.querySelectorAll('.entry')];
  function draw() {
    box.replaceChildren(
      ...items.map((item, i) => {
        const title = entryTitle(field, item, i);
        const row = h('div', { className: `entry${switchKey && !item[switchKey] ? ' is-off' : ''}`, oncontextmenu: (e) => contextMenu(e, title, [
          { label: 'Open', icon: 'pencil', run: () => (location.hash = path(i)) },
          { label: 'Make a Copy', icon: 'copy', run: () => copy(i), problem: items.length >= field.max && 'Full' },
          i > 0 && { label: 'Move to Top', icon: 'up', run: () => (move(i, 0), rowsIn().slice(0, i + 1).forEach((r, n) => enter(r, { y: n ? -ENTRY : i * ENTRY, fade: false }))) },
          { label: 'Remove', icon: 'trash', bad: true, run: () => remove(i, row) }]) },
          items.length > 1 && h('button', { type: 'button', className: 'grip', 'aria-label': `Move ${title}, ${i + 1} of ${items.length}. Use the up and down arrow keys.`, 'data-tip': 'Drag to Move' }, icon('grip')),
          h('a', { href: path(i), className: 'entry-link', draggable: false }, h('strong', {}, title), h('small', {}, words(about(field, item)))),
          switchKey && toggle({ checked: item[switchKey], label: `${title}, On`, onchange: (on) => ((item[switchKey] = on), row.classList.toggle('is-off', !on), set(items)) }),
          h('button', { type: 'button', className: 'icon-button', 'aria-label': `Remove ${title}`, 'data-tip': 'Remove', onclick: () => remove(i, row) }, icon('trash')),
          h('span', { className: 'go' }, icon('next')));
        return row;
      }),
      ...(items.length ? [] : [h('div', { className: 'empty' }, icon(context.module.id), h('strong', {}, `No ${lower(field.label)} yet`))]),
    );
    status.textContent = `${items.length} ${lower(items.length === 1 ? field.item : field.label)}`;
    add.disabled = items.length >= field.max;
  }
  // The same line as above the lists of tickets, giveaways and the like.
  const status = h('p', { className: 'soft', role: 'status' });
  const add = h('button', { type: 'button', className: 'button', onclick: () => {
    change([...items, newItem(field.fields)]);
    location.hash = path(items.length - 1);
  } }, icon('plus'), `Add ${field.item}`);
  draw();
  sortable(box, { move });
  return [h('div', { className: 'kept-head' }, status, add), box];
}
