import { drawForm } from './fields.js';
import { icon } from './icons.js';
import { colorOf, key, named } from './key.js';
import { drawLanding } from './landing.js';
import { api, ask, h, picture, say } from './lib.js';
import { drawLogs } from './logs.js';
import { drawMessage } from './message.js';
import { drawOverview } from './overview.js';
import { openPalette, reveal } from './palette.js';
import { applyTheme, switchLook } from './theme.js';

const app = document.getElementById('app');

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
  // Each server has logs of its own, for administrators only.
  const hasLogs = server?.modules.some((m) => m.alwaysOn);
  app.replaceChildren(
    h(
      'header',
      { className: 'top' },
      h('a', { href: '#', className: 'brand' }, key({ name: brand.name }, { className: 'mini' }), h('span', {}, brand.name)),
      // Looks like the search box it opens, which needs more room than the bar has.
      me && h('button', { type: 'button', className: 'find', 'aria-haspopup': 'dialog', onclick: search }, icon('search'), 'Search or jump to…'),
      h(
        'div',
        { className: 'account' },
        me && h('a', { href: '#me', className: 'quiet me', title: 'Your Own Settings', 'aria-current': server?.id === 'me' && 'page' }, picture('avatars', me.user), h('span', {}, me.user.name)),
        hasLogs && h('a', { href: `#${server.id}/logs`, className: 'quiet', 'aria-current': location.hash === `#${server.id}/logs` && 'page' }, icon('logs'), 'Logs'),
        h('button', { type: 'button', className: 'quiet only-icon look', title: 'Light Or Dark', 'aria-label': 'Light Or Dark', onclick: switchLook }, icon('light'), icon('dark')),
        me && h('button', { type: 'button', className: 'quiet only-icon', title: 'Log Out', 'aria-label': 'Log Out', onclick: logOut }, icon('leave')),
      ),
    ),
    ...content,
  );
}

/** Draws the next page. Where the browser can, what both pages have flies from one place to the other. */
function turnTo(draw) {
  if (!app.firstChild || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return draw();
  return document.startViewTransition(draw).updateCallbackDone;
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
    pages: me.pages,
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
  frame(drawLanding(brand, to ? `/login?to=${encodeURIComponent(to)}` : '/login'));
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
                  h('span', { className: guild.hasBot ? 'button' : 'button plain' }, guild.hasBot ? 'Open' : 'Add Bot'),
                ),
              ),
            ),
          )
        : h('p', {}, "You don't have access to any server's dashboard. Ask an administrator of your server to add you, or to add the bot."),
      me.pages.map(({ id, name }) => h('a', { href: `#me/${id}`, className: me.guilds.length ? 'button plain' : 'button' }, `Your ${name}`)),
    ),
  );
}

// ---------- One server ----------

/** Whether the open "server" is the person themselves, with a page for each thing they can set. */
const isMine = () => server.id === 'me';

function nothingMinePage() {
  frame(h('main', { className: 'servers' }, h('h1', {}, 'Nothing To Set Yet'), h('p', {}, 'When one of your servers uses a module that you can make your own, such as Levels, it shows up here.'), h('a', { className: 'button', href: '#' }, 'Your Servers')));
  nameTab(me.user.name);
}

/** The server and its modules. `current` is the open one, or the name of a page that isn't a module's. */
function sidebar(current) {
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
      isMine() ? picture('avatars', me.user) : picture('icons', server),
      h('span', { className: 'name', title: server.name }, server.name),
      settingsPage && h('span', { className: 'gear', role: 'img', 'aria-label': 'Dashboard Settings' }, icon('gear')),
    ),
    h(
      'div',
      { className: 'modules' },
      !isMine() && h('a', { href: `#${server.id}`, className: 'module', title: 'Overview', 'aria-current': current === 'overview' && 'page' }, h('span', { className: 'key mini off' }, icon('board')), h('span', { className: 'name' }, 'Overview')),
      server.modules.filter((m) => m !== settingsPage).map((m) =>
        h(
          'a',
          { href: `#${server.id}/${m.id}`, className: 'module', title: m.name, 'aria-current': m === current && 'page' },
          key(m, { className: 'mini', isOn: m.enabled }),
          h('span', { className: 'name' }, m.name),
          h('span', { className: 'hidden' }, m.enabled ? ', On' : ', Off'),
        ),
      ),
    ),
  );
}

/** On phones the modules are a row to swipe through. */
const showCurrent = () => document.querySelector('.module[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });

function overviewPage() {
  frame(h('div', { className: 'editor' }, sidebar('overview'), drawOverview(server)));
  applyTheme(server.theme);
  nameTab(server.name);
}

function logsPage() {
  frame(h('div', { className: 'editor' }, sidebar('logs'), drawLogs(server)));
  // frame() goes back to the bot's own colors when no settings are open.
  applyTheme(server.theme);
  nameTab('Logs', server.name);
}

function serverPage(moduleId) {
  const module = server.modules.find((m) => m.id === moduleId) ?? (isMine() && server.modules[0]);
  if (!module) return isMine() ? nothingMinePage() : overviewPage();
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
  const testButton = h('button', { className: 'button plain', onclick: sendTest }, 'Send Test');

  let previewTimer;
  let previewRun = 0;
  function changed() {
    // Colors show while they are being picked. Leaving without saving brings the old ones back.
    applyTheme(module.id === 'dashboard' ? themeOf(draft.settings) : server.theme, module.look?.hue !== undefined && colorOf(module.look));
    bar.hidden = !isDirty();
    testButton.disabled = isDirty();
    if (!module.canPreview) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(drawPreview, 350);
  }

  async function drawPreview() {
    const run = ++previewRun;
    try {
      const messages = await api(`servers/${server.id}/modules/${module.id}/preview`, 'POST', { settings: draft.settings, focus: context.focus, tab: context.tab });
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
      side.replaceWith((side = sidebar(module)));
      showCurrent();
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
      await api(`servers/${server.id}/modules/${module.id}/test`, 'POST', { focus: context.focus, tab: context.tab });
      say('Test Sent');
    } catch (error) {
      say(error.message, true);
    } finally {
      testButton.disabled = isDirty();
    }
  }

  let side = sidebar(module);
  const context = { isDirty, server, module, updates: new Set(), root: draft.settings, changed };
  const switchKey = !module.alwaysOn && power(module, changed);
  // Whoever designs something of their own wants to use it.
  const edited = () => (isMine() && !draft.enabled ? switchKey.turnOn() : changed());
  const form = drawForm(module.fields, draft.settings, edited, context);
  const sections = form.filter((section) => section.dataset.tab);
  const tabs = [...new Set(sections.map((section) => section.dataset.tab))];
  for (const tab of tabs) sections.find((section) => section.dataset.tab === tab).classList.add('first');
  const tabBar = tabs.length > 0 && drawTabs(tabs, sections, (name) => {
    context.tab = name;
    changed();
  });

  frame(
    h(
      'div',
      { className: `editor${module.canPreview ? ' with-preview' : ''}` },
      side,
      h(
        'main',
        {},
        h(
          'header',
          { className: 'title' },
          switchKey || named(key(module, { className: 'big' }), module),
          h('div', {}, h('h1', {}, module.alwaysOn ? 'Dashboard Settings' : module.name), h('p', {}, module.description)),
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
  nameTab(module.alwaysOn ? 'Dashboard Settings' : module.name, server.name);
  changed();
  showCurrent();
}

/** The module's key. Pressing it turns the module on or off, once that is saved. */
function power(module, changed) {
  const word = h('span', { className: 'word' });
  const set = (isOn) => {
    draft.enabled = isOn;
    show();
    changed();
  };
  const button = key(module, { tag: 'button', type: 'button', className: 'big', role: 'switch', 'aria-label': `Turn On ${module.name}`, onclick: () => set(!draft.enabled) });
  const show = () => {
    button.classList.toggle('off', !draft.enabled);
    button.setAttribute('aria-checked', draft.enabled);
    word.textContent = draft.enabled ? 'On' : 'Off';
  };
  show();
  return Object.assign(h('div', { className: 'power' }, named(button, module), word), { turnOn: () => set(true) });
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

function drawTabs(names, sections, opened) {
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
    if (next) show(next, true);
  };
  const show = (name, focus) => {
    open(name, focus);
    opened(name);
  };
  const bar = h('div', { role: 'tablist', className: 'tabs', onkeydown }, names.map((name) => h('button', { type: 'button', role: 'tab', onclick: () => show(name) }, name)));
  open(names[0]);
  return bar;
}

// ---------- Routing ----------

let shownHash = location.hash;

async function route() {
  if (location.hash !== shownHash && isDirty()) {
    const wanted = location.hash;
    history.replaceState(null, '', shownHash || '#');
    if (!(await ask('Leave without saving your changes?', 'Leave'))) {
      target = null;
      return;
    }
    history.replaceState(null, '', wanted || '#');
  }
  const isNew = location.hash !== shownHash;
  shownHash = location.hash;
  draft = null;
  const [serverId, moduleId] = location.hash.slice(1).split('/');
  const show = (draw) =>
    turnTo(() => {
      if (isNew) scrollTo(0, 0);
      draw();
      if (target) reveal(target);
      target = null;
    });
  try {
    me ??= await api('me');
    if (!serverId) {
      server = null;
      return await show(serversPage);
    }
    if (server?.id !== serverId) server = await api(`servers/${serverId}`);
    if (moduleId === 'logs' && server.modules.some((m) => m.alwaysOn)) return await show(logsPage);
    await show(() => serverPage(moduleId));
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
