// A text field that suggests matches as you type and holds what you picked. Used for roles, channels and long lists.

import { emojiIcon, h, say } from './lib.js';

const MAX_SHOWN = 100;
let count = 0;

/**
 * options: [{ value, label, group, color, problem }]. One with a problem is shown with it, but can't be picked.
 * One that is quiet only shows up in a search.
 * One with a code shows that at the end, and its detail below the label.
 * Instead of options, a long or remote list gives search(text), and names(values) for what is already picked. Both may
 * be async.
 * One with an emoji is shown with that, and one with a mark with the element that it makes. grid: only the emoji, many in a row and all of them, with names on hover.
 * tool(refresh): makes a button for the end of the field, which can show the list again.
 * values: what is picked now. single: a new pick replaces the old one. fixed: there is always a pick, so no removing.
 */
export function picker({ id, options = [], search, names, values, single = false, fixed = false, grid = false, tool, placeholder, label, onchange }) {
  const listId = `picker-${++count}`;
  let matches = [];
  let active = -1;
  let run = 0;
  let timer;
  /** Everything seen so far, to name what is picked. */
  const known = new Map(options.map((o) => [o.value, o]));

  const input = h('input', {
    id,
    placeholder,
    'aria-label': label,
    autocomplete: 'off',
    spellcheck: false,
    role: 'combobox',
    'aria-expanded': 'false',
    'aria-controls': listId,
    'aria-autocomplete': 'list',
    oninput: () => {
      clearTimeout(timer);
      // A search waits for a pause in typing.
      if (search) timer = setTimeout(open, 200);
      else open();
    },
    onclick: open,
    onfocus: open,
    onblur: close,
    onkeydown: onKey,
  });
  // Keeps the cursor in the field while the mouse is used on the list.
  const list = h('ul', { id: listId, role: 'listbox', className: grid ? 'suggestions grid' : 'suggestions', hidden: true, onmousedown: (e) => e.preventDefault() });
  const box = h('div', { className: 'field', onmousedown: (e) => e.target === box && (e.preventDefault(), input.focus(), open()) });

  const extra = tool?.(() => {
    input.focus();
    open();
  });

  function draw() {
    const picked = values.map((value) => known.get(value) ?? (search && { value, label: '…' })).filter(Boolean);
    box.replaceChildren(
      ...picked.map((option) =>
        h(
          'span',
          { className: option.problem ? 'token blocked' : 'token' },
          dot(option),
          option.problem ? `${option.label} (${option.problem})` : option.label,
          !fixed && h('button', { type: 'button', 'aria-label': `Remove ${option.label}`, onclick: () => remove(option.value) }, '×'),
        ),
      ),
      input,
      ...(extra ? [extra] : []),
    );
    input.placeholder = picked.length ? '' : placeholder;
  }

  const dot = ({ color, emoji, mark }) => {
    if (mark) return mark();
    if (emoji) return emojiIcon(emoji);
    if (color === undefined) return null;
    const element = h('span', { className: 'dot' });
    if (color !== '#000000') element.style.background = color;
    return element;
  };

  function change(next) {
    values = next;
    onchange(values);
    draw();
    input.focus();
  }
  const remove = (value) => {
    change(values.filter((v) => v !== value));
    close();
  };
  function pick(option) {
    if (!option || option.problem) return;
    input.value = '';
    change(single ? [option.value] : [...values, option.value]);
    if (single) close();
    else open();
  }

  function open() {
    const wanted = input.value.trim().toLowerCase().replace(/^[{#@:]+|:$/g, '');
    if (!search) return show(filter(wanted), wanted);
    const current = ++run;
    Promise.resolve(search(wanted)).then(
      (found) => {
        for (const option of found) known.set(option.value, option);
        // Only the newest search counts, and only while the field is still in use.
        if (current === run && document.activeElement === input) show(found.filter((o) => !values.includes(o.value)), wanted);
      },
      (error) => say(error.message, true),
    );
  }

  function filter(wanted) {
    const words = wanted.split(/\s+/);
    const rank = (option) => {
      const label = option.label.toLowerCase().replace(/^[{#@]+/, '');
      return label.startsWith(wanted) ? 0 : label.includes(wanted) ? 1 : words.every((word) => about(option).includes(word)) ? 2 : 3;
    };
    const about = ({ label, detail = '', code = '' }) => `${label} ${detail} ${code}`.toLowerCase();
    // Without a search, everything keeps its order in Discord. With one, names that start with it come first.
    const found = options.filter((o) => !values.includes(o.value) && (wanted ? rank(o) < 3 : !o.quiet));
    return wanted ? found.sort((a, b) => rank(a) - rank(b)) : found;
  }

  function show(found, wanted) {
    matches = grid ? found : found.slice(0, MAX_SHOWN);
    let group;
    list.replaceChildren(
      ...matches.flatMap((option, index) => {
        const heading = !wanted && option.group && option.group !== group && h('li', { role: 'presentation', className: 'group' }, (group = option.group));
        const item = h(
          'li',
          { id: `${listId}-${index}`, role: 'option', 'aria-selected': 'false', 'aria-disabled': option.problem ? 'true' : null, onclick: () => pick(option), ...(grid && { title: option.label, 'aria-label': option.label }) },
          dot(option),
          !grid && h('span', { className: 'name' }, option.label, option.code && option.detail && h('small', {}, option.detail)),
          option.code && h('code', {}, option.code),
          !grid && !option.code && (option.problem || option.detail || (wanted && option.group)) && h('small', {}, option.problem || option.detail || option.group),
        );
        return heading ? [heading, item] : [item];
      }),
      ...(matches.length ? [] : [h('li', { role: 'presentation', className: 'group' }, search && !wanted ? 'Type A Name' : wanted ? 'No Matches' : 'Nothing Left To Add')]),
    );
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    // While searching, Enter picks the first match that can be picked.
    highlight(wanted ? matches.findIndex((o) => !o.problem) : -1);
  }

  function close() {
    clearTimeout(timer);
    run++;
    list.hidden = true;
    input.value = '';
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function highlight(index) {
    active = index;
    list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    const item = index >= 0 && document.getElementById(`${listId}-${index}`);
    if (!item) return input.removeAttribute('aria-activedescendant');
    item.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
  }

  /** The option above or below the active one in a grid. */
  function nextRow(step) {
    const items = [...list.querySelectorAll('[role="option"]')];
    const from = items[active];
    if (!from) return step === 1 ? 0 : -1;
    const row = (step === 1 ? items : items.toReversed()).find((item) => (item.offsetTop - from.offsetTop) * step > 0)?.offsetTop;
    const away = (item) => Math.abs(item.offsetLeft - from.offsetLeft);
    const [nearest] = items.filter((item) => item.offsetTop === row).sort((a, b) => away(a) - away(b));
    return items.indexOf(nearest);
  }

  function onKey(event) {
    const { key } = event;
    if (grid && active >= 0 && key.startsWith('Arrow')) {
      event.preventDefault();
      const next = { ArrowLeft: active - 1, ArrowRight: active + 1 }[key] ?? nextRow(key === 'ArrowDown' ? 1 : -1);
      if (matches[next]) highlight(next);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) open();
      const step = key === 'ArrowDown' ? 1 : -1;
      let next = active === -1 && step === -1 ? matches.length : active;
      do next += step;
      while (matches[next]?.problem);
      if (matches[next]) highlight(next);
    } else if (key === 'Enter') {
      event.preventDefault();
      if (!list.hidden) pick(matches[active]);
    } else if (key === 'Escape') {
      close();
    } else if (key === 'Backspace' && !input.value && values.length && !fixed) {
      change(values.slice(0, -1));
      open();
    }
  }

  draw();
  if (names && values.length) {
    Promise.resolve(names(values)).then(
      (found) => {
        for (const option of found) known.set(option.value, option);
        draw();
      },
      () => {},
    );
  }
  return h('div', { className: 'picker' }, box, list);
}
