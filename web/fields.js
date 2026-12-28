// The controls for each type of setting.

import { api, h, say } from './lib.js';

let fieldCount = 0;

const emptyValue = (field) => ('default' in field ? field.default : field.type === 'roles' || field.type === 'list' ? [] : null);
const newItem = (fields) => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, structuredClone(emptyValue(field))]));

/**
 * Draws the settings in `fields`, grouped into sections. Changes go straight into `values`, then `changed` is called.
 * Used for a whole feature and again for every entry of a list.
 */
export function drawForm(fields, values, changed, context) {
  const rows = [];
  const update = () => {
    for (const { field, row } of rows) {
      const { showIf } = field;
      row.hidden = !!showIf && !(typeof showIf === 'string' ? values[showIf] : showIf.is.includes(values[showIf.field]));
    }
  };
  const sections = [];
  for (const [key, field] of Object.entries(fields)) {
    if (field.section || !sections.length) sections.push({ title: field.section, rows: [] });
    const set = (value) => {
      values[key] = value;
      update();
      changed();
    };
    const row = drawField(key, field, values[key], set, context);
    rows.push({ field, row });
    sections.at(-1).rows.push(row);
  }
  update();
  return sections.map(({ title, rows }) => h('fieldset', {}, title && h('legend', {}, title), rows));
}

/** Draws one setting. A new setting type needs a case here and in src/core: module.ts and form.ts. */
function drawField(key, field, value, set, context) {
  const { server, module } = context;
  const id = `field-${++fieldCount}`;
  const label = h('label', { htmlFor: id }, field.label);
  const row = (...content) => h('div', { className: `row ${field.type}` }, label, ...content);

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
      return row(h('input', { id, type: 'color', value, oninput: (e) => set(e.target.value) }));
    case 'text': {
      const input = h(field.multiline ? 'textarea' : 'input', { id, value, maxLength: field.maxLength, oninput: (e) => set(e.target.value) });
      const insert = (name) => {
        input.setRangeText(`{${name}}`, input.selectionStart, input.selectionEnd, 'end');
        input.focus();
        set(input.value);
      };
      return row(
        input,
        field.placeholders &&
          h(
            'div',
            { className: 'placeholders' },
            field.placeholders.map((name) =>
              h('button', { type: 'button', 'aria-label': `Insert {${name}} in ${field.label}`, onclick: () => insert(name) }, `{${name}}`),
            ),
          ),
      );
    }
    case 'emoji':
      return row(h('input', { id, value: value ?? '', maxLength: 60, oninput: (e) => set(e.target.value.trim() || null) }));
    case 'choice':
      return row(
        h(
          'select',
          { id, onchange: (e) => set(e.target.value) },
          field.options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)),
        ),
      );
    case 'list':
      // The entries have labels of their own, so this one is a heading.
      return h('div', { className: 'row list' }, field.label !== field.section && h('h3', {}, field.label), listEditor(field, value, set, context));
    case 'channel': {
      if (field.category) {
        const select = h(
          'select',
          { id, onchange: (e) => set(e.target.value || null) },
          h('option', { value: '' }, 'None'),
          server.categories.map((c) => h('option', { value: c.id }, c.name)),
        );
        select.value = server.categories.some((c) => c.id === value) ? value : '';
        return row(select);
      }
      const groups = Map.groupBy(server.channels, (c) => c.category);
      const known = server.channels.some((c) => c.id === value);
      const select = h(
        'select',
        { id, onchange: (e) => set(e.target.value || null) },
        h('option', { value: '' }, field.optional ? 'None' : 'Pick A Channel'),
        [...groups].map(([category, channels]) => {
          const options = channels.map((c) => h('option', { value: c.id }, `#${c.name}`));
          return category ? h('optgroup', { label: category }, options) : options;
        }).flat(),
      );
      select.value = known ? value : '';
      return row(select);
    }
    case 'roles':
      return row(rolePicker(id, field, value, set, server));
    case 'image':
      return row(imagePicker(id, key, field, value, set, module, server));
  }
}

function rolePicker(id, field, value, set, server) {
  // Only roles the bot hands out have to be harmless and within reach.
  const problemOf = (role) => (field.give ? role.problem : null);
  const box = h('div', { className: 'picker' });
  function draw(refocus) {
    const picked = server.roles.filter((r) => value.includes(r.id));
    const change = (next) => {
      value = next;
      set(value);
      draw(true);
    };
    const select = h(
      'select',
      { id, onchange: (e) => change([...value, e.target.value]) },
      h('option', { value: '' }, 'Add A Role'),
      server.roles
        .filter((r) => !value.includes(r.id))
        .map((r) => h('option', { value: r.id, disabled: !!problemOf(r) }, problemOf(r) ? `${r.name} (${r.problem})` : r.name)),
    );
    box.replaceChildren(
      ...(picked.length
        ? [
            h(
              'ul',
              { className: 'chips' },
              picked.map((role) => {
                const dot = h('span', { className: 'dot' });
                if (role.color !== '#000000') dot.style.background = role.color;
                const blocked = problemOf(role) && role.problem !== 'Above Your Role';
                return h(
                  'li',
                  { className: blocked ? 'blocked' : '' },
                  dot,
                  role.name,
                  blocked && ` (${role.problem})`,
                  h('button', { type: 'button', 'aria-label': `Remove ${role.name}`, onclick: () => change(value.filter((v) => v !== role.id)) }, '×'),
                );
              }),
            ),
          ]
        : []),
      select,
    );
    if (refocus) select.focus();
  }
  draw(false);
  return box;
}

/** Entries that open and close, each with a form of its own. */
function listEditor(field, items, set, context) {
  const box = h('div', { className: 'items' });
  const { titleKey } = field;
  const titleOf = (item, index) => {
    const title = item[titleKey];
    const { options } = field.fields[titleKey];
    return (options ? options.find((o) => o.value === title)?.label : title) || `${field.item} ${index + 1}`;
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
      change(next, null, `${to < from ? 'up' : 'down'}-${to}`);
    };
    box.replaceChildren(
      ...items.map((item, index) => {
        const title = h('span', { className: 'name' }, titleOf(item, index));
        const changed = () => {
          title.textContent = titleOf(item, index);
          set(items);
        };
        const tool = (name, symbol, disabled, onclick, key) =>
          h('button', { type: 'button', className: 'quiet', 'aria-label': `${name} ${titleOf(item, index)}`, title: name, disabled, 'data-key': key, onclick }, symbol);
        const body = h('div', { className: 'body' });
        // Drawn when first opened: a big setup can hold hundreds of forms.
        const fill = () => !body.firstChild && body.append(...drawForm(field.fields, item, changed, context));
        const details = h('details', { ontoggle: () => details.open && fill() }, h('summary', {}, title), body);
        if (item === openItem) {
          fill();
          details.open = true;
        }
        return h(
          'div',
          { className: 'item' },
          details,
          h(
            'div',
            { className: 'tools' },
            items.length > 1 && [
              tool('Move Up', '↑', index === 0, () => move(index, index - 1), `up-${index}`),
              tool('Move Down', '↓', index === items.length - 1, () => move(index, index + 1), `down-${index}`),
            ],
            tool('Remove', '×', false, () => change(items.filter((other) => other !== item), null, 'add')),
          ),
        );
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
    if (focus) box.querySelector(`:scope > [data-key="${focus}"], :scope > .item > .tools > [data-key="${focus}"]`)?.focus();
  }
  draw();
  return box;
}

function imagePicker(id, key, field, value, set, module, server) {
  const box = h('div', { className: 'picker image' });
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
