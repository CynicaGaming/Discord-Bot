// A text field that suggests matches as you type and holds what you picked. Used for roles, channels and long lists.

import { h } from './lib.js';

const MAX_SHOWN = 100;
let count = 0;

/**
 * options: [{ value, label, group, color, problem }]. One with a problem is shown with it, but can't be picked.
 * values: what is picked now. single: a new pick replaces the old one. fixed: there is always a pick, so no removing.
 */
export function picker({ id, options, values, single = false, fixed = false, placeholder, onchange }) {
  const listId = `picker-${++count}`;
  let matches = [];
  let active = -1;

  const input = h('input', {
    id,
    placeholder,
    autocomplete: 'off',
    spellcheck: false,
    role: 'combobox',
    'aria-expanded': 'false',
    'aria-controls': listId,
    'aria-autocomplete': 'list',
    oninput: open,
    onclick: open,
    onfocus: open,
    onblur: close,
    onkeydown: onKey,
  });
  // Keeps the cursor in the field while the mouse is used on the list.
  const list = h('ul', { id: listId, role: 'listbox', className: 'suggestions', hidden: true, onmousedown: (e) => e.preventDefault() });
  const box = h('div', { className: 'field', onmousedown: (e) => e.target === box && (e.preventDefault(), input.focus(), open()) });

  function draw() {
    const picked = values.map((value) => options.find((o) => o.value === value)).filter(Boolean);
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
    );
    input.placeholder = picked.length ? '' : placeholder;
  }

  const dot = ({ color }) => {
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
    const wanted = input.value.trim().toLowerCase().replace(/^[#@]/, '');
    const rank = (option) => {
      const label = option.label.toLowerCase().replace(/^#/, '');
      return label.startsWith(wanted) ? 0 : label.includes(wanted) ? 1 : 2;
    };
    // Without a search, everything keeps its order in Discord. With one, names that start with it come first.
    const found = options.filter((o) => !values.includes(o.value) && rank(o) < 2);
    matches = (wanted ? found.sort((a, b) => rank(a) - rank(b)) : found).slice(0, MAX_SHOWN);
    let group;
    list.replaceChildren(
      ...matches.flatMap((option, index) => {
        const heading = !wanted && option.group && option.group !== group && h('li', { role: 'presentation', className: 'group' }, (group = option.group));
        const item = h(
          'li',
          { id: `${listId}-${index}`, role: 'option', 'aria-selected': 'false', 'aria-disabled': option.problem ? 'true' : null, onclick: () => pick(option) },
          dot(option),
          h('span', { className: 'name' }, option.label),
          (option.problem || (wanted && option.group)) && h('small', {}, option.problem || option.group),
        );
        return heading ? [heading, item] : [item];
      }),
      ...(matches.length ? [] : [h('li', { role: 'presentation', className: 'group' }, options.length > values.length ? 'No Matches' : 'Nothing Left To Add')]),
    );
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    // While searching, Enter picks the first match that can be picked.
    highlight(wanted ? matches.findIndex((o) => !o.problem) : -1);
  }

  function close() {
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

  function onKey(event) {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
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
  return h('div', { className: 'picker' }, box, list);
}
