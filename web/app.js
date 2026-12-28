const app = document.getElementById('app');
const toast = document.getElementById('toast');

/** Builds an element. Text always goes in as text, never as HTML, so names can't inject anything. */
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key in element && key !== 'list') element[key] = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child != null && child !== false));
  return element;
}

let toastTimer;
function say(text, isError = false) {
  toast.textContent = text;
  toast.className = isError ? 'show error' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.className = ''), isError ? 8000 : 3000);
}

async function api(path, method = 'GET', body) {
  const isFile = body instanceof Blob;
  const response = await fetch(`/api/${path}`, {
    method,
    headers: body ? { 'Content-Type': isFile ? body.type : 'application/json' } : {},
    body: isFile ? body : body && JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({ error: `The website answered ${response.status}. Try again.` }));
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

const cdn = (kind, id, hash) => `https://cdn.discordapp.com/${kind}/${id}/${hash}.png?size=96`;
const picture = (kind, { id, name, icon, avatar }) => {
  const hash = icon ?? avatar;
  return hash
    ? h('img', { className: 'picture', src: cdn(kind, id, hash), alt: '' })
    : h('span', { className: 'picture', 'aria-hidden': 'true' }, [...name][0]);
};

let brand;
let me;
let server;
/** What is on screen for the open module: { enabled, settings }. */
let draft;
let saved = '';
const isDirty = () => draft && JSON.stringify(draft) !== saved;

// ---------- Frame ----------

function frame(...content) {
  app.replaceChildren(
    h(
      'header',
      { className: 'top' },
      h('a', { href: '#', className: 'brand' }, brand.name),
      me &&
        h(
          'div',
          { className: 'account' },
          picture('avatars', me.user),
          h('span', {}, me.user.name),
          h('button', { className: 'quiet', onclick: logOut }, 'Log Out'),
        ),
    ),
    ...content,
  );
}

async function logOut() {
  await api('logout', 'POST').catch(() => {});
  me = server = draft = null;
  location.hash = '';
  route();
}

// ---------- Log in ----------

function loginPage() {
  const to = location.hash.slice(1).split('/')[0];
  frame(
    h(
      'main',
      { className: 'landing' },
      h(
        'div',
        {},
        h('h1', {}, brand.tagline),
        h(
          'div',
          { className: 'actions' },
          h('a', { className: 'button', href: to ? `/login?to=${encodeURIComponent(to)}` : '/login' }, 'Log In With Discord'),
          h('a', { className: 'button plain', href: brand.invite }, 'Add To A Server'),
        ),
      ),
      h(
        'div',
        { className: 'stage', 'aria-hidden': 'true' },
        drawMessage({ content: 'Welcome to **your server**, <@0>!', embed: null, image: null }, { 0: 'You' }),
      ),
    ),
  );
}

// ---------- Servers ----------

function serversPage() {
  const byName = (a, b) => b.hasBot - a.hasBot || a.name.localeCompare(b.name);
  frame(
    h(
      'main',
      { className: 'servers' },
      h('h1', {}, 'Your Servers'),
      me.guilds.length
        ? h(
            'ul',
            {},
            [...me.guilds].sort(byName).map((guild) =>
              h(
                'li',
                {},
                h(
                  'a',
                  guild.hasBot ? { href: `#${guild.id}` } : { href: guild.invite, className: 'absent' },
                  picture('icons', guild),
                  h('span', { className: 'name' }, guild.name),
                  h('span', { className: guild.hasBot ? 'button' : 'button plain' }, guild.hasBot ? 'Customize' : 'Add Bot'),
                ),
              ),
            ),
          )
        : h('p', {}, "You aren't an administrator of any server. Ask a server's owner for the Administrator permission, then log in again."),
    ),
  );
}

// ---------- One server ----------

function serverPage(moduleId) {
  const module = server.modules.find((m) => m.id === moduleId) ?? server.modules[0];
  draft = structuredClone({ enabled: module.enabled, settings: module.settings });
  saved = JSON.stringify(draft);

  const rows = [];
  const preview = h('div', { className: 'stage', 'aria-live': 'off' });
  const bar = h(
    'div',
    { className: 'savebar', hidden: true },
    h('span', {}, 'Unsaved Changes'),
    h('button', { className: 'quiet', onclick: () => serverPage(module.id) }, 'Reset'),
    h('button', { className: 'button', onclick: save }, 'Save Changes'),
  );
  const testButton = h('button', { className: 'button plain', onclick: sendTest }, 'Send Test');

  let previewTimer;
  let previewRun = 0;
  function changed() {
    for (const { field, row } of rows) row.hidden = !!field.showIf && !draft.settings[field.showIf];
    bar.hidden = !isDirty();
    testButton.disabled = isDirty();
    if (!module.canPreview) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(drawPreview, 350);
  }

  async function drawPreview() {
    const run = ++previewRun;
    try {
      const messages = await api(`servers/${server.id}/modules/${module.id}/preview`, 'POST', { settings: draft.settings });
      if (run !== previewRun) return;
      const names = Object.fromEntries([
        [me.user.id, me.user.name],
        ...server.roles.map((r) => [r.id, r.name]),
        ...server.channels.map((c) => [c.id, c.name]),
      ]);
      preview.replaceChildren(
        ...messages.map((message) => h('section', {}, h('h3', {}, message.label), drawMessage(message, names))),
      );
    } catch (error) {
      if (run === previewRun) preview.replaceChildren(h('p', { className: 'problem' }, error.message));
    }
  }

  async function save(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const updated = await api(`servers/${server.id}/modules/${module.id}`, 'PUT', draft);
      Object.assign(module, updated);
      serverPage(module.id);
      say('Changes Saved');
    } catch (error) {
      say(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  async function sendTest() {
    testButton.disabled = true;
    try {
      await api(`servers/${server.id}/modules/${module.id}/test`, 'POST');
      say('Test Sent');
    } catch (error) {
      say(error.message, true);
    } finally {
      testButton.disabled = isDirty();
    }
  }

  const set = (key) => (value) => {
    draft.settings[key] = value;
    changed();
  };
  const sections = [];
  for (const [key, field] of Object.entries(module.fields)) {
    if (field.section || !sections.length) sections.push({ title: field.section, rows: [] });
    const row = drawField(key, field, draft.settings[key], set(key), module);
    rows.push({ field, row });
    sections.at(-1).rows.push(row);
  }

  frame(
    h(
      'div',
      { className: `editor${module.canPreview ? ' with-preview' : ''}` },
      h(
        'nav',
        { 'aria-label': 'Features' },
        h('a', { href: '#', className: 'server' }, picture('icons', server), h('span', { className: 'name' }, server.name)),
        server.modules.map((m) =>
          h(
            'a',
            { href: `#${server.id}/${m.id}`, className: 'module', 'aria-current': m === module && 'page' },
            h('span', {}, m.name),
            h('span', { className: m.enabled ? 'state on' : 'state' }, m.enabled ? 'On' : 'Off'),
          ),
        ),
      ),
      h(
        'main',
        {},
        h(
          'div',
          { className: 'title' },
          h('div', {}, h('h1', {}, module.name), h('p', {}, module.description)),
          h('label', { className: 'switch big' }, h('span', { className: 'hidden' }, `Turn On ${module.name}`), h('input', {
            type: 'checkbox',
            role: 'switch',
            checked: draft.enabled,
            onchange: (event) => {
              draft.enabled = event.target.checked;
              changed();
            },
          })),
        ),
        module.missing &&
          h(
            'p',
            { className: 'problem' },
            `The bot is missing permissions: ${module.missing}. `,
            h('a', { href: server.invite, target: '_blank', rel: 'noopener' }, 'Grant Them'),
          ),
        sections.map(({ title, rows }) => h('fieldset', {}, title && h('legend', {}, title), rows)),
      ),
      module.canPreview &&
        h('aside', { 'aria-label': 'Preview' }, h('div', { className: 'aside-top' }, h('h2', {}, 'Preview'), testButton), preview),
    ),
    bar,
  );
  document.title = `${module.name} in ${server.name}`;
  changed();
}

// ---------- Fields ----------

let fieldCount = 0;

function drawField(key, field, value, set, module) {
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
      return row(rolePicker(id, field, value, set));
    case 'image':
      return row(imagePicker(id, key, field, value, set, module));
  }
}

function rolePicker(id, field, value, set) {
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

function imagePicker(id, key, field, value, set, module) {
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

// ---------- Discord message ----------

function drawMessage({ content, embed, image }, names) {
  const picture = image && h('img', { src: image, alt: 'Image card', className: 'card' });
  const box = embed && h('div', { className: 'embed' }, embed.title && h('strong', {}, ...format(embed.title, names)), h('p', {}, ...format(embed.description, names)), picture);
  if (box) box.style.borderColor = `#${embed.color.toString(16).padStart(6, '0')}`;
  return h(
    'div',
    { className: 'message' },
    h('span', { className: 'picture', 'aria-hidden': 'true' }, brand.name[0]),
    h('div', {}, h('div', { className: 'author' }, brand.name, h('span', {}, 'APP')), content && h('p', {}, ...format(content, names)), box, !box && picture),
  );
}

/** The parts of Discord's formatting people use in greetings. */
function format(text, names) {
  const pattern = /<(@&?|#)!?(\d+)>|\*\*([^]+?)\*\*|\*([^*]+?)\*|__([^]+?)__|~~([^]+?)~~|`([^`]+)`|^-# (.+)$/gm;
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(end, match.index));
    end = match.index + match[0].length;
    const [, sigil, id, bold, italic, underline, strike, code, small] = match;
    if (id) parts.push(h('span', { className: 'mention' }, sigil[0] + (names[id] ?? 'unknown')));
    else if (code) parts.push(h('code', {}, code));
    else {
      const [tag, inner] = bold ? ['strong', bold] : italic ? ['em', italic] : underline ? ['u', underline] : strike ? ['s', strike] : ['small', small];
      parts.push(h(tag, {}, ...format(inner, names)));
    }
  }
  return [...parts, text.slice(end)].filter((part) => part !== '');
}

// ---------- Routing ----------

let shownHash = location.hash;

async function route() {
  if (location.hash !== shownHash && isDirty() && !confirm('Leave without saving your changes?')) {
    history.replaceState(null, '', shownHash || '#');
    return;
  }
  shownHash = location.hash;
  draft = null;
  document.title = brand.name;
  const [serverId, moduleId] = location.hash.slice(1).split('/');
  try {
    me ??= await api('me');
    if (!serverId) return serversPage();
    if (server?.id !== serverId) server = await api(`servers/${serverId}`);
    serverPage(moduleId);
  } catch (error) {
    if (error.status === 401) {
      me = server = null;
      return loginPage();
    }
    frame(h('main', { className: 'servers' }, h('h1', {}, "Can't Open That Server"), h('p', {}, error.message), h('a', { className: 'button', href: '#' }, 'Your Servers')));
  }
}

window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (event) => isDirty() && event.preventDefault());

brand = await api('brand');
if (new URLSearchParams(location.search).get('login') === 'failed') {
  history.replaceState(null, '', '/');
  say("Discord didn't complete the login. Try again.", true);
}
await route();
