import { drawForm } from './fields.js';
import { api, h, say } from './lib.js';
import { drawLogs } from './logs.js';
import { drawMessage } from './message.js';
import { openPalette, reveal } from './palette.js';
import { applyTheme } from './theme.js';

const app = document.getElementById('app');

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

/** Names the browser tab. What sets it apart comes first, because a narrow tab cuts off the end. */
const nameTab = (...parts) => {
  document.title = [...parts, brand.name].join(' | ');
};

function frame(...content) {
  if (!draft) applyTheme(null);
  app.replaceChildren(
    h(
      'header',
      { className: 'top' },
      h('a', { href: '#', className: 'brand' }, brand.name),
      // Looks like the search box it opens, which needs more room than the bar has.
      me && h('button', { type: 'button', className: 'find', 'aria-haspopup': 'dialog', onclick: search }, 'Search or jump to…'),
      me &&
        h(
          'div',
          { className: 'account' },
          picture('avatars', me.user),
          h('span', {}, me.user.name),
          // Each server has logs of its own, for administrators only.
          server?.modules.some((m) => m.alwaysOn) && h('a', { href: `#${server.id}/logs`, className: 'quiet', 'aria-current': location.hash === `#${server.id}/logs` && 'page' }, 'Logs'),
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

// ---------- Command palette ----------

/** What to show once the next page is there, from the palette. */
let target = null;

function search() {
  openPalette({
    guilds: me.guilds,
    server,
    // The open page may have changes that aren't saved yet.
    settingsOf: (module) => (draft && location.hash.slice(1).split('/')[1] === module.id ? draft.settings : module.settings),
    go(page, setting = null, serverId = server?.id) {
      const hash = `#${[serverId, page].filter(Boolean).join('/')}`;
      if (hash === location.hash) return setting && reveal(setting);
      target = setting;
      location.hash = hash;
    },
    toggle,
    logOut,
  });
}

async function toggle(module) {
  if (isDirty()) return say('Save or reset your changes first.', true);
  try {
    const { warning, ...updated } = await api(`servers/${server.id}/modules/${module.id}`, 'PUT', { enabled: !module.enabled, settings: module.settings });
    Object.assign(module, updated);
    say(warning ?? `${module.name} Is ${module.enabled ? 'On' : 'Off'}`, !!warning);
    route();
  } catch (error) {
    say(`${module.name}: ${error.message}`, true);
  }
}

// ---------- Log in ----------

function loginPage() {
  nameTab('Log In');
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
        drawMessage({ content: 'Welcome to **your server**, <@0>!', embed: null, image: null }, { 0: 'You' }, brand.name),
      ),
    ),
  );
}

// ---------- Servers ----------

function serversPage() {
  nameTab('Your Servers');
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
        : h('p', {}, "You don't have access to any server's dashboard. Ask an administrator of your server to add you, or to add the bot."),
    ),
  );
}

// ---------- One server ----------

const stateOf = ({ enabled, alwaysOn }) => !alwaysOn && h('span', { className: enabled ? 'state on' : 'state' }, enabled ? 'On' : 'Off');

/** The server and its features. `current` is the open one, whose `state` changes when it's saved. */
function sidebar(current, state) {
  // Only administrators get the dashboard's own settings.
  const settingsPage = server.modules.find((m) => m.alwaysOn);
  return h(
    'nav',
    { 'aria-label': 'Modules' },
    h(
      settingsPage ? 'a' : 'div',
      settingsPage
        ? { href: `#${server.id}/${settingsPage.id}`, className: 'server', title: 'Dashboard Settings', 'aria-current': settingsPage === current && 'page' }
        : { className: 'server' },
      picture('icons', server),
      h('span', { className: 'name', title: server.name }, server.name),
      settingsPage && h('span', { className: 'gear', role: 'img', 'aria-label': 'Dashboard Settings' }),
    ),
    server.modules.filter((m) => m !== settingsPage).map((m) =>
      h(
        'a',
        { href: `#${server.id}/${m.id}`, className: 'module', 'aria-current': m === current && 'page' },
        h('span', {}, m.name),
        m === current ? state : stateOf(m),
      ),
    ),
  );
}

function logsPage() {
  frame(h('div', { className: 'editor' }, sidebar(), drawLogs(server)));
  // frame() goes back to the bot's own colors when no settings are open.
  applyTheme(server.theme);
  nameTab('Logs', server.name);
}

function serverPage(moduleId) {
  // Without a page in the address, the dashboard's settings. Those who may not see them start at the first module.
  const module = server.modules.find((m) => m.id === moduleId) ?? server.modules.find((m) => m.alwaysOn) ?? server.modules[0];
  draft = structuredClone({ enabled: module.enabled, settings: module.settings });
  saved = JSON.stringify(draft);

  const preview = h('div', { className: 'stage', 'aria-live': 'off' });
  const bar = h(
    'div',
    { className: 'savebar', hidden: true },
    h('span', {}, 'Unsaved Changes'),
    h('button', { className: 'quiet', onclick: () => serverPage(module.id) }, 'Reset'),
    h('button', { className: 'button', onclick: save }, 'Save Changes'),
  );
  const state = stateOf(module);
  const testButton = h('button', { className: 'button plain', onclick: sendTest }, 'Send Test');

  let previewTimer;
  let previewRun = 0;
  function changed() {
    // Colors show while they are being picked. Leaving without saving brings the old ones back.
    applyTheme(module.id === 'dashboard' ? themeOf(draft.settings) : server.theme);
    bar.hidden = !isDirty();
    testButton.disabled = isDirty();
    if (!module.canPreview) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(drawPreview, 350);
  }

  async function drawPreview() {
    const run = ++previewRun;
    try {
      const messages = await api(`servers/${server.id}/modules/${module.id}/preview`, 'POST', { settings: draft.settings, focus: context.focus });
      if (run !== previewRun) return;
      const names = Object.fromEntries([
        [me.user.id, me.user.name],
        ...server.roles.map((r) => [r.id, r.name]),
        ...server.channels.map((c) => [c.id, c.name]),
      ]);
      preview.replaceChildren(
        ...messages.map((message) => h('section', {}, h('h3', {}, message.label), drawMessage(message, names, brand.name))),
      );
    } catch (error) {
      if (run === previewRun) preview.replaceChildren(h('p', { className: 'problem' }, error.message));
    }
  }

  async function save(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { warning, ...updated } = await api(`servers/${server.id}/modules/${module.id}`, 'PUT', draft);
      Object.assign(module, updated);
      // The page stays as it is, with the same entries open. New ones only need the ids they were given.
      adoptIds(draft.settings, updated.settings);
      saved = JSON.stringify(draft);
      if (state) {
        state.className = updated.enabled ? 'state on' : 'state';
        state.textContent = updated.enabled ? 'On' : 'Off';
      }
      if (module.id === 'dashboard') server.theme = themeOf(draft.settings);
      changed();
      say(warning ?? 'Changes Saved', !!warning);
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

  const context = { isDirty, server, module, updates: new Set(), root: draft.settings, changed };
  const form = drawForm(module.fields, draft.settings, changed, context);
  const sections = form.filter((section) => section.dataset.tab);
  const tabs = [...new Set(sections.map((section) => section.dataset.tab))];
  const tabBar = tabs.length > 0 && drawTabs(tabs, sections);

  frame(
    h(
      'div',
      { className: `editor${module.canPreview ? ' with-preview' : ''}` },
      sidebar(module, state),
      h(
        'main',
        {},
        h(
          'div',
          { className: 'title' },
          h('div', {}, h('h1', {}, module.name), h('p', {}, module.description)),
          !module.alwaysOn && h('label', { className: 'switch big' }, h('span', { className: 'hidden' }, `Turn On ${module.name}`), h('input', {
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
        tabBar,
        form,
      ),
      module.canPreview &&
        h('aside', { 'aria-label': 'Preview' }, h('div', { className: 'aside-top' }, h('h2', {}, 'Preview'), module.canTest && testButton), preview),
    ),
    bar,
  );
  nameTab(module.name, server.name);
  changed();
}

/** Copies the ids of saved list entries into the same entries on screen, at every depth. */
function adoptIds(shown, stored) {
  for (const [key, value] of Object.entries(stored)) {
    if (!Array.isArray(value) || typeof value[0] !== 'object') continue;
    value.forEach((entry, i) => {
      shown[key][i].id = entry.id;
      adoptIds(shown[key][i], entry);
    });
  }
}

const themeOf = ({ colors, accent, background }) => (colors ? { accent, background } : null);

function drawTabs(names, sections) {
  const open = (name, focus) => {
    for (const section of sections) section.classList.toggle('other-tab', section.dataset.tab !== name);
    for (const tab of bar.children) {
      const isOpen = tab.textContent === name;
      tab.setAttribute('aria-selected', isOpen);
      tab.tabIndex = isOpen ? 0 : -1;
      if (isOpen && focus) tab.focus();
    }
  };
  const onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const next = step && names[names.indexOf(event.target.textContent) + step];
    if (next) open(next, true);
  };
  const bar = h('div', { role: 'tablist', className: 'tabs', onkeydown }, names.map((name) => h('button', { type: 'button', role: 'tab', onclick: () => open(name) }, name)));
  open(names[0]);
  return bar;
}

// ---------- Routing ----------

let shownHash = location.hash;

async function route() {
  if (location.hash !== shownHash && isDirty() && !confirm('Leave without saving your changes?')) {
    history.replaceState(null, '', shownHash || '#');
    target = null;
    return;
  }
  if (location.hash !== shownHash) scrollTo(0, 0);
  shownHash = location.hash;
  draft = null;
  const [serverId, moduleId] = location.hash.slice(1).split('/');
  try {
    me ??= await api('me');
    if (!serverId) {
      server = null;
      return serversPage();
    }
    if (server?.id !== serverId) server = await api(`servers/${serverId}`);
    if (moduleId === 'logs' && server.modules.some((m) => m.alwaysOn)) return logsPage();
    serverPage(moduleId);
    if (target) reveal(target);
    target = null;
  } catch (error) {
    if (error.status === 401) {
      me = server = null;
      return loginPage();
    }
    nameTab("Can't Open That Server");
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
