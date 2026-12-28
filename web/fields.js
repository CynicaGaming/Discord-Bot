// The controls for each type of setting.

import { colorField } from './color.js';
import { findEmoji, nameEmoji, toneButton } from './emoji.js';
import { api, ask, h, say } from './lib.js';
import { picker } from './picker.js';

/** A list longer than this is easier to search than to scroll. */
const LONG = 20;

let fieldCount = 0;

const emptyValue = (field) => ('default' in field ? field.default : ['roles', 'channels', 'members', 'list'].includes(field.type) ? [] : null);
const newItem = (fields) => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, structuredClone(emptyValue(field))]));

/**
 * Draws the settings in `fields`, grouped into sections. Changes go straight into `values`, then `changed` is called.
 * Used for a whole feature and again for every entry of a list.
 */
export function drawForm(fields, values, changed, context, parent = {}) {
  const rows = [];
  const isShown = ({ showIf }) => !showIf || [showIf].flat().some(holds);
  const holds = (condition) => (typeof condition === 'string' ? values[condition] && isShown(fields[condition]) : condition.is.includes('parent' in condition ? parent[condition.parent] : values[condition.field]));
  const update = () => {
    for (const { field, row } of rows) {
      const { relabel } = field;
      if (relabel) row.querySelector('label').textContent = relabel.is.includes(parent[relabel.parent]) ? relabel.label : field.label;
      row.hidden = !isShown(field);
    }
  };
  // A choice can show or hide fields inside the lists next to it, so every form on the page is checked after a change.
  context.updates.add(update);
  const sections = [];
  let tab;
  for (const [key, field] of Object.entries(fields)) {
    // The list draws these itself.
    if (field.entry) continue;
    const set = (value) => {
      values[key] = value;
      for (const each of context.updates) each();
      changed();
    };
    tab = field.tab ?? tab;
    if (field.section || !sections.length) sections.push({ title: field.section, rows: [], tab });
    if (field.header) {
      sections.at(-1).key = key;
      sections.at(-1).toggle = h('input', { type: 'checkbox', role: 'switch', checked: values[key], onchange: (e) => set(e.target.checked) });
      continue;
    }
    const row = drawField(key, field, values[key], set, context, values);
    row.dataset.setting = key;
    rows.push({ field, row });
    const { rows: drawn } = sections.at(-1);
    if (!field.half) drawn.push(row);
    else if (drawn.at(-1)?.className === 'halves') drawn.at(-1).append(row);
    else drawn.push(h('div', { className: 'halves' }, row));
  }
  update();
  return sections.map(({ title, rows, toggle, tab, key }) => {
    const section = toggle
      ? h('fieldset', { 'aria-label': title }, h('label', { className: 'switch section' }, h('span', {}, title), toggle), rows)
      // The tab says it already.
      : h('fieldset', {}, title && h('legend', { className: title === tab && 'hidden' }, title), rows);
    if (tab) section.dataset.tab = tab;
    if (key) section.dataset.setting = key;
    return section;
  });
}

/** Draws one setting. A new setting type needs a case here and in src/core: module.ts and form.ts. */
function drawField(key, field, value, set, context, values) {
  const { server, module } = context;
  const id = `field-${++fieldCount}`;
  // A button says itself what it does.
  const name = field.type === 'button' ? h('span', {}, field.label) : h('label', { htmlFor: id }, field.label);
  // Shown while the icon is hovered or focused, and a tap focuses it.
  const label = field.help
    ? h(
        'span',
        { className: 'explained' },
        name,
        h('button', { type: 'button', className: 'help', 'aria-label': `About ${field.label}`, 'aria-describedby': `${id}-help` }, '?'),
        h('span', { id: `${id}-help`, role: 'tooltip' }, field.help),
      )
    : name;
  const row = (...content) => h('div', { className: `row ${field.type === 'button' ? 'starter' : field.type}` }, label, ...content.flat());

  switch (field.type) {
    case 'toggle':
      return row(
        h('span', { className: 'switch' }, h('input', { id, type: 'checkbox', role: 'switch', checked: value, onchange: (e) => set(e.target.checked) })),
      );
    case 'number':
      return row(
        h(
          'span',
          { className: 'with-unit' },
          h('input', { id, type: 'number', min: field.min, max: field.max, step: 1, value, oninput: (e) => set(e.target.valueAsNumber) }),
          field.unit && h('span', {}, field.unit),
        ),
      );
    case 'color':
      return row(
        colorField({
          id,
          label: field.label,
          value,
          groups: [
            ['Default', [field.default]],
            // Discord's black means that a role has no color.
            ['Your Roles', [...new Set(server.roles.map((r) => r.color))].filter((color) => color !== '#000000').slice(0, 24)],
          ],
          onchange: set,
        }),
      );
    case 'text': {
      const input = h(field.multiline ? 'textarea' : 'input', { id, value, maxLength: field.maxLength, oninput: (e) => set(e.target.value) });
      const insert = (text) => {
        input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
        input.focus();
        set(input.value);
      };
      return row(
        input,
        field.placeholders && variables(field, values, server, insert),
      );
    }
    case 'emoji':
      return row(
        picker({
          id,
          grid: true,
          tool: toneButton,
          search: (text) => findEmoji(text, server.emojis),
          names: (values) => nameEmoji(values, server.emojis),
          values: value ? [value] : [],
          single: true,
          placeholder: 'Find An Emoji',
          onchange: ([v]) => set(v ?? ''),
        }),
      );
    case 'choice':
      if (field.options.length > LONG) {
        return row(picker({ id, options: field.options, values: [value], single: true, fixed: true, onchange: ([v]) => set(v) }));
      }
      return row(
        h(
          'select',
          { id, onchange: (e) => set(e.target.value) },
          field.options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)),
        ),
      );
    case 'list':
      // The entries have labels of their own, so this one is a heading.
      return h('div', { className: 'row list' }, field.label !== field.section && h('h3', {}, field.label), listEditor(field, value, set, context, values));
    case 'members': {
      const toOption = ({ id, name, detail }) => ({ value: id, label: name, detail });
      const find = async (query) => (await api(`servers/${server.id}/members?${new URLSearchParams(query)}`)).map(toOption);
      return row(
        picker({
          id,
          search: (text) => (text ? find({ q: text }) : []),
          names: (ids) => find({ ids: ids.join(',') }),
          values: value,
          placeholder: 'Find Members',
          onchange: set,
        }),
      );
    }
    case 'channels':
      return row(
        picker({
          id,
          options: [
            ...server.channels.map((c) => ({ value: c.id, label: `#${c.name}`, group: c.category })),
            ...(field.voice ? server.voiceChannels.map((c) => ({ value: c.id, label: `🔊 ${c.name}`, group: 'Voice' })) : []),
          ],
          values: value,
          placeholder: 'Find Channels',
          onchange: set,
        }),
      );
    case 'channel':
      return row(
        picker({
          id,
          options: field.category
            ? server.categories.map((c) => ({ value: c.id, label: c.name }))
            : server.channels.map((c) => ({ value: c.id, label: `#${c.name}`, group: c.category })),
          values: value ? [value] : [],
          single: true,
          placeholder: field.category ? 'Find A Category' : 'Find A Channel',
          onchange: ([v]) => set(v ?? null),
        }),
      );
    case 'roles':
      return row(
        picker({
          id,
          // Only roles the bot hands out have to be harmless and within reach. One above this admin may stay if it's already there.
          options: server.roles.map((r) => ({
            value: r.id,
            label: r.name,
            color: r.color,
            problem: field.give && !(r.problem === 'Above Your Role' && value.includes(r.id)) ? r.problem : null,
          })),
          values: value,
          placeholder: 'Find Roles',
          onchange: set,
        }),
      );
    case 'button': {
      const button = h('button', { id, type: 'button', className: 'button plain', onclick: async () => {
        if (context.isDirty()) return say('Save or reset your changes first.', true);
        if (!(await ask(field.confirm, field.button))) return;
        button.disabled = true;
        try {
          say((await api(`servers/${server.id}/modules/${module.id}/run/${key}`, 'POST')).done);
        } catch (error) {
          say(error.message, true);
        }
        button.disabled = false;
      } }, field.button);
      return row(button);
    }
    case 'image':
      return row(imagePicker(id, key, field, value, set, module, server));
  }
}

/** A button that opens a list to search: what the field offers, the entries of a list next to it, channels and roles. */
function variables(field, values, server, insert) {
  const groups = field.placeholders;
  const options = () => {
    // A member who is entered has everything the member in the first group has.
    const ofMember = Object.entries(Object.values(groups)[0]).map(([key, about]) => [key === 'user' ? '' : `.${key.replace('user.', '')}`, about]);
    const option = (group, name, { label, help }) => ({ value: `{${name}}`, label, detail: help, code: `{${name}}`, group });
    // Names are nicer to read, but only an id tells two channels with the same name apart.
    const mentions = (group, list, sign, code) =>
      list.map(({ id, name, color }) => {
        const isClear = !/[{}]/.test(name) && list.filter((other) => other.name === name).length === 1;
        const text = isClear ? `{${sign}${name}}` : `<${code}${id}>`;
        return { value: text, label: name, code: text, color, group };
      });
    return [
      ...(values[field.placeholdersFrom] ?? [])
        .filter(({ name }) => name)
        .flatMap(({ name, kind }) =>
          kind === 'member'
            ? ofMember.map(([key, about]) => option(`Input: ${name}`, name + key, about))
            : [option(`Input: ${name}`, name, { label: 'Value', help: 'What the member entered.' })],
        ),
      ...Object.entries(groups).flatMap(([group, names]) => Object.entries(names).map(([name, about]) => option(group, name, about))),
      ...(field.mentions
        ? [
            { value: '@everyone', label: 'Everyone', detail: 'Notifies every member of this server.', code: '@everyone', group: 'Notify' },
            { value: '@here', label: 'Online Members', detail: 'Notifies the members who are online.', code: '@here', group: 'Notify' },
            ...mentions('Mention A Role', server.roles, '@', '@&'),
            ...mentions('Link A Channel', server.channels, '#', '#'),
          ]
        : []),
    ];
  };

  const box = h('div', { hidden: true });
  const show = (open) => {
    box.hidden = !open;
    toggle.setAttribute('aria-expanded', open);
    box.replaceChildren();
    if (!open) return;
    const pick = ([value]) => {
      show(false);
      insert(value);
    };
    box.append(picker({ id: `variables-${field.label}`, label: `Variables For ${field.label}`, options: options(), values: [], single: true, placeholder: 'Search Variables', onchange: pick }));
    box.querySelector('input').focus();
  };
  const toggle = h('button', { type: 'button', className: 'variables', 'aria-label': `Insert Variable In ${field.label}`, 'aria-expanded': 'false', onclick: () => show(box.hidden) }, 'Insert Variable');
  return [toggle, box];
}

// Moves an entry with the mouse or a finger. A line shows where it lands; Escape cancels.
function drag(event, from, move) {
  if (event.button) return;
  const grip = event.currentTarget;
  const row = grip.closest('.item');
  const others = [...row.parentElement.children].filter((other) => other !== row && other.matches('.item'));
  const top = row.offsetTop;
  const start = event.clientY + scrollY;
  let y = event.clientY;
  let to = from;
  const stop = new AbortController();
  const { signal } = stop;

  const mark = () => {
    others.forEach((other, i) => {
      other.classList.toggle('drop-before', to !== from && i === to);
      other.classList.toggle('drop-after', to !== from && to === others.length && i === to - 1);
    });
  };
  const end = (keep) => {
    stop.abort();
    row.classList.remove('dragging');
    row.style.translate = '';
    if (keep && to !== from) return move(from, to);
    to = from;
    mark();
  };
  const follow = () => {
    if (signal.aborted) return;
    if (!row.isConnected) return stop.abort();
    // Long lists scroll while the pointer is near the top or bottom of the window.
    if (y < 80) scrollBy(0, -12);
    else if (y > innerHeight - 80) scrollBy(0, 12);
    const last = others.at(-1);
    const lowest = Math.max(0, last.offsetTop + last.offsetHeight - top - row.offsetHeight);
    row.style.translate = `0 ${Math.min(lowest, Math.max(Math.min(0, others[0].offsetTop - top), y + scrollY - start))}px`;
    to = others.filter((other) => {
      const box = other.getBoundingClientRect();
      return box.top + box.height / 2 < y;
    }).length;
    mark();
    requestAnimationFrame(follow);
  };

  grip.setPointerCapture(event.pointerId);
  grip.addEventListener('pointermove', (e) => (y = e.clientY), { signal });
  grip.addEventListener('pointerup', () => end(true), { signal });
  grip.addEventListener('pointercancel', () => end(false), { signal });
  addEventListener('keydown', (e) => e.key === 'Escape' && end(false), { signal });
  row.classList.add('dragging');
  follow();
}

/** What an entry of a list is called: whatever its title field says, or its number. */
export function entryTitle(field, item, index, server) {
  const { titleKey, prefix = '' } = field;
  const title = item[titleKey];
  const { options, type } = field.fields[titleKey];
  const given = type === 'roles' ? title.map((id) => server.roles.find((r) => r.id === id)?.name ?? 'Deleted Role').join(', ')
    : options ? options.find((o) => o.value === title)?.label
    : title && `${prefix}${String(title).replace(/^https?:\/\/(www\.)?/, '').slice(0, 80)}`;
  return given || `${field.item} ${index + 1}`;
}

/** Entries that open and close, each with a form of its own. */
function listEditor(field, items, set, context, parent) {
  const box = h('div', { className: 'items' });
  const switchKey = Object.keys(field.fields).find((key) => field.fields[key].entry);
  const titleOf = (item, index) => entryTitle(field, item, index, context.server);
  // The preview follows the entry being edited, for lists of the feature itself.
  const look = (item) => {
    if (parent !== context.root) return;
    context.focus = items.indexOf(item);
    context.changed();
  };

  function draw(openItem, focus) {
    const change = (next, open, focus) => {
      items = next;
      set(items);
      draw(open, focus);
    };
    const move = (from, to) => {
      const next = [...items];
      next.splice(to, 0, ...next.splice(from, 1));
      change(next, null, `grip-${to}`);
      look(items[to]);
    };
    box.replaceChildren(
      ...items.map((item, index) => {
        const id = `entry-${++fieldCount}`;
        const title = h('span', { className: 'name', id }, titleOf(item, index));
        // Named after the title, so a new title counts at once.
        const labels = (what) => ({ id: `${id}-${what}`, 'aria-label': what, 'aria-labelledby': `${id}-${what} ${id}` });
        const changed = () => {
          title.textContent = titleOf(item, index);
          set(items);
        };
        const body = h('div', { className: 'body' });
        // Drawn when first opened: a big setup can hold hundreds of forms.
        const fill = () => !body.firstChild && body.append(...drawForm(field.fields, item, changed, context, parent));
        const details = h('details', { ontoggle: () => details.open && (fill(), look(item)) }, h('summary', {}, title), body);
        if (item === openItem) {
          fill();
          details.open = true;
        }
        const row = h(
          'div',
          { className: `item${items.length > 1 ? ' movable' : ''}${switchKey ? ' switchable' : ''}` },
          items.length > 1 &&
            h('button', {
              type: 'button',
              className: 'grip',
              title: 'Drag To Reorder',
              'aria-label': `Move ${titleOf(item, index)}, ${index + 1} of ${items.length}. Use the up and down arrow keys.`,
              'data-key': `grip-${index}`,
              onpointerdown: (event) => drag(event, index, move),
              onkeydown: (event) => {
                const to = index + ({ ArrowUp: -1, ArrowDown: 1 }[event.key] ?? 0);
                if (to === index) return;
                event.preventDefault();
                if (items[to]) move(index, to);
              },
            }),
          details,
          h(
            'div',
            { className: 'tools' },
            switchKey &&
              h(
                'span',
                { className: 'switch' },
                h('input', {
                  type: 'checkbox',
                  role: 'switch',
                  checked: item[switchKey],
                  ...labels('Enable'),
                  onchange: (event) => {
                    item[switchKey] = event.target.checked;
                    row.classList.toggle('is-off', !item[switchKey]);
                    set(items);
                  },
                }),
              ),
            h(
              'button',
              {
                type: 'button',
                className: 'quiet',
                ...labels('Remove'),
                title: 'Remove',
                onclick: () => change(items.filter((other) => other !== item), null, 'add'),
              },
              '×',
            ),
          ),
        );
        row.classList.toggle('is-off', !!switchKey && !item[switchKey]);
        return row;
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'button plain',
          'data-key': 'add',
          disabled: items.length >= field.max,
          onclick: () => {
            const item = newItem(field.fields);
            change([...items, item], item);
          },
        },
        `Add ${field.item}`,
      ),
    );
    if (focus) box.querySelector(`:scope > [data-key="${focus}"], :scope > .item > [data-key="${focus}"]`)?.focus();
  }
  draw();
  return box;
}

function imagePicker(id, key, field, value, set, module, server) {
  const box = h('div', { className: 'upload' });
  function draw() {
    const input = h('input', { id, type: 'file', accept: 'image/*', className: 'hidden', onchange: upload });
    box.replaceChildren(
      input,
      h('button', { type: 'button', className: 'button plain', onclick: () => input.click() }, value ? 'Replace Image' : 'Upload Image'),
      ...(value
        ? [
            h('button', {
              type: 'button',
              className: 'quiet',
              onclick: () => {
                value = null;
                set(value);
                draw();
              },
            }, 'Remove'),
          ]
        : []),
    );
  }
  async function upload(event) {
    const [file] = event.target.files;
    if (!file) return;
    try {
      const png = await crop(file, field.width, field.height);
      ({ value } = await api(`servers/${server.id}/modules/${module.id}/images/${key}`, 'POST', png));
      set(value);
      draw();
    } catch (error) {
      say(error.status ? error.message : "That file isn't an image this browser can open.", true);
    }
  }
  draw();
  return box;
}

/** Fills the wanted size from the middle of the picture. Redrawing also drops location data from photos. */
async function crop(file, width, height) {
  const image = await createImageBitmap(file);
  const canvas = h('canvas', { width, height });
  const scale = Math.max(width / image.width, height / image.height);
  const [w, ht] = [image.width * scale, image.height * scale];
  canvas.getContext('2d').drawImage(image, (width - w) / 2, (height - ht) / 2, w, ht);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
