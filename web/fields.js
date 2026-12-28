// The controls for each type of setting.

import { api, h, say } from './lib.js';

let fieldCount = 0;

/** Draws one setting. A new setting type needs a case here and in src/core: module.ts and form.ts. */
export function drawField(key, field, value, set, module, server) {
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
        module.placeholders.length > 0 &&
          h(
            'div',
            { className: 'placeholders' },
            module.placeholders.map((name) =>
              h('button', { type: 'button', 'aria-label': `Insert {${name}} in ${field.label}`, onclick: () => insert(name) }, `{${name}}`),
            ),
          ),
      );
    }
    case 'channel': {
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
      return row(rolePicker(id, value, set, server));
    case 'image':
      return row(imagePicker(id, key, field, value, set, module, server));
  }
}

function rolePicker(id, value, set, server) {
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
        .map((r) => h('option', { value: r.id, disabled: !!r.problem }, r.problem ? `${r.name} (${r.problem})` : r.name)),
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
                return h(
                  'li',
                  { className: role.problem && role.problem !== 'Above Your Role' ? 'blocked' : '' },
                  dot,
                  role.name,
                  role.problem && role.problem !== 'Above Your Role' && ` (${role.problem})`,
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
