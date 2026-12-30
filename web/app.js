// The frame around every page, and the way from one to the next.
import { api, brand, byId, features, forgetMe, iconOf, isAdmin, isProfile, link, loadBrand, loadMe, me, nameOf, openServer, pictureOf, server } from './data.js';
import { h, isPhone, mine, onDevice } from './dom.js';
import { entryTitle } from './form.js';
import { face, icon, MODULE_ICONS } from './icons.js';
import { logsPage } from './logs.js';
import { enter, exit, glide, isQuiet, springs, stagger } from './motion.js';
import { OWN, accountPage, flick, libraryPage, modulePage, modulesPage, overviewPage } from './pages.js';
import { round, skin } from './shape.js';
import { landingPage, listPage, loginPage, problemPage, serversPage } from './start.js';
import { draftOf, forget, forgetAll, isDirty, refreshDrafts, unsaved } from './state.js';
import { applyTheme, isLightNow, isOwn, switchLook } from './theme.js';
import './eyes.js';
import { ask, avatar, chip, closeAll, closeNotes, colorOf, contextMenu, openMenu, say } from './ui.js';

const app = document.getElementById('app');
/** [part of the address, name, icon]. The last three are for administrators only. */
const SECTIONS = [['', 'Overview', 'overview'], ['modules', 'Modules', 'modules'], ['logs', 'Logs', 'logs'], ['dashboard', 'Settings', 'settings'], ['bot', 'Customize Bot', 'bot']];
const sections = () => (isProfile() ? [] : SECTIONS.slice(0, isAdmin() ? 5 : 2));
let lastModule = null;

// ---------- The bar at the side ----------

const main = h('main', { id: 'main' });
const item = (path, sign, name, more = {}) => h('a', { href: link(path), className: 'nav-item', 'data-path': path, 'data-tip': name, ...more }, sign, h('span', { className: 'nav-name' }, name));
const scroller = h('div', { className: 'nav-scroll' });
const fold = h('button', { type: 'button', className: 'icon-button', onclick: () => setFold(!shell.classList.contains('folded')) }, icon('panel'));
const home = h('a', { className: 'logo' }, face());
const bot = h('span', { className: 'nav-name brand' });
const self = h('button', { type: 'button', className: 'me', 'data-tip': 'Server and Account', 'aria-label': 'Server and Account', 'aria-haspopup': 'listbox', onclick: (e) => account(e.currentTarget) });
const nav = h('nav', { className: 'nav', 'aria-label': 'Main' }, h('div', { className: 'nav-top' }, home, bot, fold), scroller, self);
const hover = glide(scroller, 'thumb hover');
scroller.addEventListener('pointerover', (e) => {
  const over = e.target.closest('.nav-item');
  if (over && e.pointerType !== 'touch') hover(over.hasAttribute('aria-current') ? null : over);
});
scroller.addEventListener('pointerleave', () => hover(null));

/** Everything there is to do with a module, for right clicks. */
export const moduleActions = (m, after) => [
  { label: `Open ${m.name}`, icon: 'next', run: () => (location.hash = link(m.id)) },
  !isProfile() && { label: m.enabled ? 'Uninstall' : 'Install', icon: m.enabled ? 'power' : 'plus', run: () => flick(m, !m.enabled, after) },
  isAdmin() && { label: 'Show in Logs', icon: 'logs', run: () => (mine.set('logs-once', { modules: [m.id] }), (location.hash = link('logs'))) },
  isDirty(m) && { label: 'Drop Unsaved Changes', icon: 'refresh', bad: true, run: () => (forget(m), drawNav(), refresh(), say('Changes Reset')) },
];

/**
 * The open page takes a bite out of the right side of the bar. A solid pill follows underneath, so that its name is easy to read.
 * Both slide on one spring, and stretch a little while they are fast. at: [middle, how deep from 0 to 1].
 */
let bite = [80, 0];
let rush = 0;
const paintNav = skin(nav, (w, tall) => {
  const [y, deep] = bite;
  const half = 24 + Math.min(8, Math.abs(rush) / 170);
  if (deep < 0.02) return round([[0, 0, 26], [w, 0, 26], [w, tall, 26], [0, tall, 26]]);
  const x = w - (w - 9) * Math.min(1.02, deep);
  return round([[0, 0, 26], [w, 0, 26], [w, y - half, 18], [x, y - half, 24], [x, y + half, 24], [w, y + half, 18], [w, tall, 26], [0, tall, 26]]);
});
const pill = h('i', { className: 'nav-pill' });
nav.querySelector('.skin-edge').after(pill);
const biteSpring = springs(bite, (at, speed) => {
  bite = at;
  rush = speed[0];
  pill.style.transform = `translateY(${at[0] - 19}px) scaleY(${1 + Math.min(0.3, Math.abs(rush) / 4000)})`;
  pill.style.opacity = Math.max(0, Math.min(1, at[1]));
  paintNav();
}, { stiffness: 620, damping: 36 });
let current = null;
function aim(isInstant) {
  if (!current?.offsetHeight) return biteSpring.to([bite[0], 0], isInstant);
  const y = current.offsetTop - scroller.scrollTop + scroller.offsetTop + current.offsetHeight / 2;
  const [top, end] = [scroller.offsetTop + 2, scroller.offsetTop + scroller.clientHeight - 6];
  const isIn = y > top && y < end;
  biteSpring.to([Math.max(top + 24, Math.min(end - 24, y)), isIn ? 1 : 0], isInstant);
}
scroller.addEventListener('scroll', () => aim(true), { passive: true });
new ResizeObserver(() => aim(true)).observe(scroller);


// ---------- The bar at the bottom, on phones ----------

const ball = h('i', { className: 'bar-ball' });
let spots = [];
const bar = h('nav', { className: 'bar', 'aria-label': 'Main' }, ball);
let dip = [40];
const paintBar = skin(bar, (w, tall) => {
  const [x] = dip;
  const c = 45;
  return round([[0, 0, 26], [Math.max(8, x - c), 0, 17], [x, c, 30], [Math.min(w - 8, x + c), 0, 17], [w, 0, 26], [w, tall, 0], [0, tall, 0]]);
});
const dipSpring = springs(dip, (at) => ((dip = at), (ball.style.translate = `${at[0] - 24}px 0`), paintBar()), { stiffness: 620, damping: 35 });
const aimBar = (isInstant) => {
  const spot = bar.querySelector('[aria-current]');
  if (spot?.offsetWidth) dipSpring.to([spot.offsetLeft + spot.offsetWidth / 2], isInstant);
};
new ResizeObserver(() => aimBar(true)).observe(bar);

/** Where the bar with Save sits: outside of the page, which fades out above the bar at the bottom. */
export const dock = h('div', { className: 'dock' });
const shell = h('div', { className: 'shell' }, nav, main, bar, dock);
function setFold(isFolded, isFirst) {
  shell.classList.toggle('folded', isFolded);
  const name = isFolded ? 'Expand Menu' : 'Collapse Menu';
  fold.setAttribute('aria-label', name);
  fold.dataset.tip = name;
  fold.setAttribute('aria-expanded', !isFolded);
  if (!isFirst) mine.set('folded', isFolded);
}
setFold(mine.get('folded', innerWidth < 1100), true);

/** Fills both bars for the server that was just opened. */
function dressFrame() {
  const role = me.guilds.find((g) => g.id === server.id)?.role;
  home.href = link();
  home.setAttribute('aria-label', `${brand.name}, ${isProfile() ? 'Your Profile' : 'Overview'}`);
  bot.textContent = brand.name;
  self.replaceChildren(isProfile() ? avatar(me.user.name, '', pictureOf(me.user)) : avatar(server.name, 'square', iconOf(server)), h('span', { className: 'nav-name' }, h('strong', {}, server.name), h('small', {}, isProfile() ? 'Your Profile' : [me.user.name, role].filter(Boolean).join(', '))), icon('swap'));
  for (const old of scroller.querySelectorAll(':scope > :not(.thumb)')) old.remove();
  scroller.append(...[
    ...sections().filter(([path]) => path !== 'modules').map(([path, name, sign]) => item(path, icon(sign), name)),
    ...(isProfile() ? [item('', icon('swap'), 'Your Servers', { href: '#servers', 'data-path': 'servers' }), item('account', icon('settings'), 'Account Settings')] : []),
    h('button', { type: 'button', className: 'nav-item find', 'aria-haspopup': 'dialog', 'data-tip': 'Search', 'data-key': 'Ctrl K', onclick: search }, icon('search'), h('span', { className: 'nav-name' }, 'Search'), h('kbd', {}, 'Ctrl K')),
    !isProfile() && h('div', { className: 'nav-heading' }, h('h2', {}, 'Modules'), h('a', { href: link('library'), className: 'icon-button plus', 'data-path': 'library', 'aria-label': 'Install Modules', 'data-tip': 'Install Modules' }, icon('plus'))),
    h('p', { className: 'nav-none nav-name', hidden: true }, 'No modules installed yet.')].filter(Boolean));
  // The profile has its own pages there, and the way back to the servers. Customize Bot is reached through the settings, for lack of room.
  const places = isProfile() ? [[link('account'), 'Account', 'settings', 'account'], ['#servers', 'Servers', 'swap', 'servers']] : sections().filter(([path]) => path !== 'bot').map(([path, name, sign]) => [link(path), name, sign, path]);
  spots = places.map(([href, name, sign, path]) => h('a', { href, 'data-section': path }, icon(sign), h('span', {}, name)));
  const find = h('button', { type: 'button', 'aria-haspopup': 'dialog', onclick: search }, icon('search'), h('span', {}, 'Search'));
  bar.replaceChildren(...[...bar.children].filter((e) => e === ball || e.matches('.skin, .skin-edge')), ...spots.toSpliced(isProfile() ? -1 : 2, 0, find));
  bar.style.gridTemplateColumns = `repeat(${spots.length + 1}, 1fr)`;
}

/** The modules that are on, the open one, and those with changes that aren't saved. The rest is in the library. */
export function drawNav() {
  if (!server) return;
  const rows = new Map([...scroller.querySelectorAll('[data-module]:not([inert])')].map((row) => [row.dataset.module, row]));
  const isFirst = !rows.size;
  const wanted = isProfile() ? [] : features.filter((m) => m.enabled || isDirty(m) || m.id === here?.page);
  scroller.querySelector('.nav-none').hidden = isProfile() || wanted.length > 0;
  for (const [id, row] of rows) if (!wanted.some((m) => m.id === id)) exit(row, { x: -30 }).then(() => (row.remove(), aim(true)));
  /** The dot next to a name. */
  const mark = (row, isOpen) => {
    const old = row.querySelector('.unsaved');
    if (isOpen && !old) (row.append(h('i', { className: 'unsaved', 'data-tip': 'Unsaved Changes' })), enter(row.lastChild, { scale: 0, kind: 'pop' }));
    if (!isOpen) old?.remove();
  };
  if (isProfile()) mark(scroller.querySelector('[data-path="account"]'), features.some(isDirty));
  let before = scroller.querySelector('.nav-none');
  for (const m of wanted) {
    let row = rows.get(m.id);
    const isNew = !row;
    if (isNew) row = item(m.id, chip(m, 'mini'), m.name, { 'data-module': m.id, oncontextmenu: (e) => contextMenu(e, m.name, moduleActions(m, () => (drawNav(), here?.page === m.id && refresh()))) });
    if (before.nextElementSibling !== row) before.after(row);
    before = row;
    if (isNew && !isFirst) enter(row, { x: -30, kind: 'slide' });
    row.classList.toggle('is-off', !m.enabled);
    mark(row, isDirty(m));
    const sign = row.querySelector('.chip');
    if (sign.classList.contains('off') === m.enabled) sign.replaceWith(chip(m, 'mini'));
  }
  aim();
}

// ---------- Menus of the frame ----------

const lookOption = () => !isOwn() && { label: isLightNow() ? 'Dark Mode' : 'Light Mode', icon: isLightNow() ? 'moon' : 'sun', run: switchLook };
/** What everyone sets for themselves, all of it in the account settings: [name, icon, part of the address]. */
const ownPages = () => [...me.pages.map(({ id, name }) => [name, MODULE_ICONS[`me-${id}`] ? `me-${id}` : 'user', `me/${id}`]), ['Account Settings', 'settings', 'me/account']];
const canView = () => isAdmin() && !isProfile() && !me.viewAs;
/** Shows the website as if you only had one role, to see what it can open. */
export function viewAs(anchor) {
  if (unsaved().length) return say('Save or Reset First', { detail: 'Unsaved changes would be lost.', bad: true });
  const { id } = server;
  openMenu({ anchor, title: 'View as Role', placeholder: 'Search roles', search: true, options: [{ value: id, label: 'Member Without Roles', icon: 'user' }, ...server.roles.map((r) => ({ value: r.id, label: r.name, color: r.color }))], onpick: async (role) => {
    try {
      const { hasAccess } = await api('view', 'POST', { server: id, role });
      restart(hasAccess ? id : 'servers');
    } catch (error) {
      say("That Didn't Work", { detail: error.message, bad: true });
    }
  } });
}
/** From the beginning, so that nothing is left of what someone else could see. */
const restart = (hash) => (forgetAll(), (location.hash = hash), location.reload());
const viewBar = h('div', { className: 'view-bar', role: 'status', hidden: true });
app.before(viewBar);
function drawView() {
  const view = me?.viewAs;
  viewBar.hidden = !view;
  document.body.classList.toggle('viewing', !!view);
  if (view) viewBar.replaceChildren(icon('eye'), h('p', {}, h('strong', {}, `Viewing as ${view.role ?? 'a Member Without Roles'}`), h('span', {}, `${view.serverName}, view only`)),
    h('button', { type: 'button', className: 'button small', onclick: () => api('view', 'DELETE').then(() => restart(view.server), (error) => say("That Didn't Work", { detail: error.message, bad: true })) }, 'Exit'));
}
export function account(anchor) {
  openMenu({ anchor, title: server.name, search: false, options: [{ run: () => (location.hash = 'servers'), label: 'All Servers', icon: 'swap' }, { run: () => (location.hash = 'me/account'), label: 'Account Settings', icon: 'settings' }, canView() && { run: () => viewAs(anchor), label: 'View as Role', icon: 'eye' }, lookOption(), { run: leave, label: 'Log Out', icon: 'leave' }].filter(Boolean).map(({ run, ...o }) => ({ ...o, value: run })), onpick: (run) => run() });
}
export function leave() {
  const open = unsaved();
  const go = async () => {
    try {
      await api('logout', 'POST');
    } catch (error) {
      if (error.status !== 401) return say('Something Went Wrong', { detail: error.message, bad: true });
    }
    forgetAll();
    forgetMe();
    location.hash === '' ? route() : (location.hash = '');
  };
  if (!open.length) return go();
  ask({ title: 'Log Out?', text: `Unsaved changes to ${[...new Set(open.map(nameOf))].join(', ')} will be lost.`, yes: 'Log Out', sign: 'leave', onyes: go });
}

let find = null;
/** One search for pages, modules, settings, entries, servers and actions. */
function search() {
  const inside = (m) => {
    const { settings } = draftOf(m);
    const mark = () => chip(m, 'mini');
    let tab;
    return Object.entries(m.fields).flatMap(([key, f]) => {
      tab = f.tab ?? tab;
      const more = { detail: [nameOf(m), tab].filter(Boolean).join(', '), quiet: true, mark };
      // A part of another setting is found where that one is.
      const option = { value: `${m.id}?${f.partOf ?? key}`, label: f.label, group: 'Settings', ...more };
      if (f.type !== 'list') return [option];
      return [option, { value: `+${m.id}/${key}`, label: `Add ${f.item}`, group: 'Actions', ...more },
        ...settings[key].map((entry, i) => ({ value: `${m.id}/${key}/${i}`, label: entryTitle(f, entry, i), group: 'Entries', ...more })),
        ...Object.values(f.fields).filter((inner) => !inner.entry).map((inner) => ({ value: `${m.id}?${key}&${inner.label}`, label: inner.label, group: 'Settings', ...more, detail: `${nameOf(m)}, in each ${f.item}` }))];
    });
  };
  const run = {
    '!look': () => (isOwn() ? say('Custom Colors Are On', { detail: 'This server uses its own theme. Change it in Settings.' }) : switchLook()),
    '!view': () => viewAs(), '!out': leave, '!servers': () => (location.hash = 'servers'),
  };
  const all = [
    ...sections().map(([value, label, sign]) => ({ value, label, icon: sign, group: 'Go To' })), ...(isProfile() ? [] : [{ value: 'library', label: 'Module Library', detail: 'Install modules', icon: 'plus', group: 'Go To' }]),
    ...(isProfile() ? [] : [...features]).sort((a, b) => b.enabled - a.enabled).map((m) => ({ value: m.id, label: m.name, detail: m.enabled ? m.description : 'Not installed', group: 'Modules', mark: () => chip(m, 'mini') })),
    ...(isProfile() ? [] : features).map((m) => ({ value: `!${m.id}`, label: m.enabled ? `Uninstall ${m.name}` : `Install ${m.name}`, detail: 'Action', group: 'Actions', quiet: true, icon: m.enabled ? 'power' : 'plus' })),
    ...ownPages().map(([label, sign, path]) => ({ value: `@${path}`, label, detail: 'For You', group: 'Go To', icon: sign })),
    { value: '!look', label: 'Switch Between Light and Dark', detail: 'Action', group: 'Actions', icon: 'moon' },
    ...(canView() ? [{ value: '!view', label: 'View as Role', detail: 'Action', group: 'Actions', icon: 'eye' }] : []),
    { value: '!servers', label: 'All Servers', group: 'Servers', icon: 'swap' },
    ...me.guilds.filter((g) => g.hasBot && g.id !== server.id).map((g) => ({ value: `@${g.id}`, label: g.name, detail: 'Server', group: 'Servers', quiet: true, mark: () => avatar(g.name, 'square tiny', iconOf(g)) })),
    { value: '!out', label: 'Log Out', detail: 'Action', group: 'Actions', quiet: true, icon: 'leave' },
    ...server.modules.flatMap(inside),
  ];
  const lately = mine.get('searched', []).map((v) => all.find((o) => o.value === v)).filter(Boolean).map((o) => ({ ...o, group: 'Lately', quiet: false }));
  openMenu({ title: 'Search Everything', placeholder: 'Search pages, settings and actions', wide: true, search: true, options: [...lately, ...all.filter((o) => !lately.some((l) => l.value === o.value))], onpick: (v) => {
    mine.set('searched', [v, ...mine.get('searched', []).filter((o) => o !== v)].slice(0, 4));
    if (run[v]) return run[v]();
    if (v[0] === '@') return void (location.hash = v.slice(1));
    if (v[0] === '!') return void flick(byId(v.slice(1)), !byId(v.slice(1)).enabled, () => (drawNav(), here.page === '' && refresh()));
    const isAdding = v[0] === '+';
    const [path, key] = isAdding ? v.slice(1).split('/') : v.split('?');
    find = key && { key: key.split('&')[0], isAdding };
    if (location.hash === link(path)) reveal();
    else location.hash = link(path);
  } });
}
/** Shows the setting that was searched for, or adds the entry that was asked for. */
function reveal() {
  const wanted = find;
  find = null;
  if (!wanted) return;
  const page = main.querySelector('.page:not([inert])');
  page?.reveal?.(wanted.key);
  if (wanted.isAdding) page?.querySelector(`[data-setting="${wanted.key}"] .entries > .button`)?.click();
}
addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, dialog');
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
    if (!shell.isConnected) return;
    e.preventDefault();
    if (!document.querySelector('dialog')) search();
  }
});
// Right clicks where nothing has a menu of its own. Links and text keep what the browser offers.
app.addEventListener('contextmenu', (e) => {
  if (e.target.closest('input, textarea, a, .editor') || String(getSelection())) return;
  contextMenu(e, 'Page', [
    here?.rest?.length > 0 && { label: 'Back', icon: 'back', run: () => history.back() },
    shell.isConnected && { label: 'Search', icon: 'search', keys: 'Ctrl K', run: search },
    { label: 'Refresh', icon: 'refresh', run: () => location.reload() }]);
});

// ---------- Ways ----------

/** #<server>/<page>/<list>/<position>…, or a page outside of a dashboard: nothing, login, servers, list/<server>/<module> or page/<server>/<module>/<entry>. The profile is the server "me". */
function parse(hash = location.hash) {
  const [first = '', page = '', ...rest] = hash.slice(1).split('/').filter(Boolean).map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  if (!/^(\d{5,}|me)$/.test(first)) return { hash, outside: first, path: [first, page, ...rest].join('/'), depth: { '': 0, login: 0.5, list: 1.5, page: rest.length > 1 ? 2.5 : 1.5 }[first] ?? 1 };
  return { hash, serverId: first, page, rest, section: page === 'bot' ? 'dashboard' : ['', 'logs', 'dashboard'].includes(page) ? page : 'modules', depth: 2 + (page ? 1 : 0) + rest.length + (page === 'modules' || page === 'library' ? -0.5 : 0) };
}
const scrolls = new Map();
let here = null;

/** Which way the next page comes from: deeper from the right, back from the left, and what is beside it from its side. */
function way(from, to) {
  if (!from) return { x: 0, y: 14 };
  if (!from.serverId || !to.serverId || (to.depth !== from.depth && to.section === from.section && (to.rest.length || from.rest.length || isPhone()))) return { x: to.depth > from.depth ? 30 : -30, y: 0 };
  if (isPhone() && to.section !== from.section) {
    const at = (r) => SECTIONS.findIndex(([path]) => path === r.section);
    return { x: 26 * Math.sign(at(to) - at(from)), y: 0 };
  }
  if (to.serverId === 'me') return { x: to.page === 'account' ? -30 : 30, y: 0 };
  const order = ['', 'logs', 'dashboard', 'bot', 'library', ...features.map((m) => m.id)];
  return { x: 0, y: 24 * Math.sign(order.indexOf(to.page) - order.indexOf(from.page)) };
}

/** A line at the top while the next page takes longer than a moment. */
const waiting = h('i', { className: 'waiting-line', role: 'progressbar', 'aria-label': 'Loading', hidden: true });
document.body.append(waiting);

let run = 0;
/** Gets what the page needs, then shows it. Only the newest way counts. */
async function route({ isStill = false, isFresh = false } = {}) {
  const id = ++run;
  const to = parse();
  const slow = setTimeout(() => id === run && (waiting.hidden = false), 160);
  let make;
  try {
    const isKnown = !!me;
    if (to.outside !== 'login' && (!me || (to.serverId && to.serverId !== 'me' && !me.guilds.some((g) => g.id === to.serverId)))) await loadMe();
    if (id !== run) return;
    if (to.serverId) {
      if (server?.id !== to.serverId || isFresh) {
        await openServer(to.serverId);
        if (id !== run) return;
        refreshDrafts();
        if (!isProfile()) mine.set('last-server', server.id);
        dressFrame();
      }
      make = () => insidePage(to);
      // One entry of a module's own page: #<server>/tickets/entry/12.
      if (to.rest[0] === 'entry' && /^\d+$/.test(to.rest[1]) && OWN[to.page]) {
        const own = await OWN[to.page].openPage(`page/${to.serverId}/${to.page}/${to.rest[1]}`, true).catch((error) => {
          if (error.status !== 404) throw error;
          return () => problemPage('missing', { home: link(to.page) });
        });
        if (id !== run) return;
        make = own;
      }
    } else if (/^list\/\d+\/[a-z]+$/.test(to.path)) {
      const found = await api(to.path);
      if (id !== run) return;
      make = () => listPage(to.path, found);
    } else if (/^page\/\d+\/[a-z]+(\/\d+)?$/.test(to.path) && OWN[to.path.split('/')[2]]) {
      const own = await OWN[to.path.split('/')[2]].openPage(to.path);
      if (id !== run) return;
      make = own;
    } else {
      make = () => (to.outside === 'login' ? loginPage() : ['', 'servers'].includes(to.outside) ? serversPage(isKnown) : problemPage('missing'));
    }
  } catch (error) {
    if (id !== run) return;
    if (!('status' in error)) console.error(error);
    if (error.status === 401) make = () => (to.serverId || ['servers', 'list', 'page'].includes(to.outside) ? loginPage(to.serverId ?? to.path) : to.outside ? problemPage('missing') : landingPage());
    else make = () => problemPage([403, 404].includes(error.status) ? ({ list: 'unlisted', page: 'closed' }[to.outside] ?? 'denied') : 'error', { error });
    // Next time everything is asked again.
    if (to.serverId) await openServer(null);
  } finally {
    clearTimeout(slow);
    if (id === run) waiting.hidden = true;
  }
  if (isProfile() && to.serverId && !to.page) return history.replaceState(null, '', link('account')), route();
  // A page of a module that is gone, or phones only.
  if (server && !isProfile() && to.page === 'modules' && !isPhone()) return history.replaceState(null, '', link(byId(lastModule)?.enabled ? lastModule : 'library')), route();
  show(to, make, isStill);
}
export const retry = () => route({ isFresh: true });
/** Draws the open page again. isFresh: with what the bot says now. */
export const refresh = (isFresh = false) => route({ isStill: true, isFresh });

function insidePage({ page, rest }) {
  if (isProfile() && page === 'account') return accountPage();
  if (isProfile()) return byId(page) ? modulePage(byId(page), rest, link(page)) : problemPage('missing');
  if (!page) return overviewPage();
  if (page === 'modules') return modulesPage();
  if (page === 'library') return libraryPage(rest[0]);
  if (page === 'logs') return isAdmin() ? logsPage() : problemPage('missing', { home: link() });
  const module = byId(page);
  return module ? modulePage(module, rest, link(page)) : problemPage('missing', { home: link() });
}

function show(to, make, isStill) {
  // Nothing that was opened on the last page stays behind.
  closeAll();
  drawView();
  for (const stale of dock.children) exit(stale, { y: 60 }).then(() => stale.remove());
  const old = main.querySelector('.page:not([inert])') ?? app.querySelector(':scope > .page');
  // What runs by itself on a page ends with it.
  old?.leave?.();
  if (here && old) scrolls.set(here.hash, old.scrollTop);
  const wasWide = old?.querySelector('.column')?.offsetWidth;
  const { x, y } = isStill ? { x: 0, y: 0 } : way(here, to);
  const from = here;
  here = to;
  const module = to.serverId && server ? byId(to.page) : null;
  if (module && !module.alwaysOn && !isProfile()) lastModule = module.id;
  applyTheme(server?.theme ?? null, module && colorOf(module.look));

  const page = make();
  page.classList.add('page');
  const isFull = !server || !to.serverId;
  if (isFull) (page.id = 'main'), app.replaceChildren(page);
  else {
    const isNew = !shell.isConnected;
    if (isNew) (main.replaceChildren(), app.replaceChildren(shell));
    for (const stale of main.querySelectorAll('.page[inert]')) stale.remove();
    if (old?.isConnected && old.parentElement === main) isStill ? old.remove() : exit(old, { x: -x / 2, y: -y / 2 }).then(() => old.remove());
    main.append(page);
    for (const e of [...scroller.querySelectorAll('[aria-current]'), ...spots]) e.removeAttribute('aria-current');
    drawNav();
    // Every page of the profile is a tab of the account settings.
    const path = isProfile() ? 'account' : to.page;
    const open = scroller.querySelector(`[data-path="${CSS.escape(path)}"]:not([inert])`);
    open?.setAttribute('aria-current', 'page');
    current = open?.matches('.nav-item') ? open : null;
    spots.find((a) => a.dataset.section === (isProfile() ? path : to.section))?.setAttribute('aria-current', 'page');
    hover(null);
    if (current?.offsetHeight) {
      const at = current.offsetTop;
      if (at < scroller.scrollTop + 30 || at + 76 > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = at - scroller.clientHeight / 2;
    }
    aim(isNew);
    aimBar(isNew);
    if (isNew && from) (enter(nav, { x: -60 }), enter(bar, { y: 60 }));
  }
  const isBack = from && to.depth < from.depth;
  page.scrollTop = isBack || isStill ? scrolls.get(to.hash) ?? 0 : 0;
  // Whole blocks come in one after another. What is inside them stays still.
  const blocks = page.querySelectorAll('[data-in]');
  if (isStill) enter(page);
  else if (blocks.length) stagger(blocks, { x, y: y || (x ? 0 : 14) });
  else enter(page, { x, y });
  // With a preview there is less room. The settings grow or shrink to it instead of jumping.
  const column = page.querySelector('.column');
  const isWide = column?.offsetWidth;
  if (wasWide && isWide && Math.abs(wasWide - isWide) > 20 && !isQuiet()) column.animate([{ width: `${wasWide}px` }, { width: `${isWide}px` }], { duration: 220, easing: 'cubic-bezier(0.3, 1.15, 0.4, 1)' });
  document.title = [page.dataset.title, !isFull && server.name, brand.name].filter(Boolean).join(' | ');
  if (from && !isStill) page.querySelector('h1')?.focus({ preventScroll: true });
  if (find) reveal();
}

// What is open closes right away, also when the next page takes a while to load.
addEventListener('hashchange', () => (closeAll(), closeNotes(), route()));
// The login ran out, or ended in another tab. What was typed stays, and is there again after logging in.
addEventListener('loggedout', () => shell.isConnected && (say('Session Expired', { detail: unsaved().length ? 'To keep your unsaved changes, log in from another tab, then return here.' : 'Your session has expired.', bad: true }), route()));
addEventListener('focus', () => !me && unsaved().length > 0 && route());
addEventListener('beforeunload', (e) => unsaved().length > 0 && e.preventDefault());
onDevice(() => route());

/** The bot may still be starting. */
async function start() {
  try {
    await loadBrand();
  } catch {
    app.replaceChildren(h('div', { className: 'page login' }, h('div', { className: 'login-box plain-box' }, h('span', { className: 'bite-face' }, face('asleep')), h('h1', {}, 'The bot is starting'), h('p', { className: 'soft' }, 'This page loads automatically once it is ready.'))));
    applyTheme(null);
    return setTimeout(start, 3000);
  }
  await route();
  if (new URLSearchParams(location.search).get('login') === 'failed') {
    history.replaceState(null, '', `/${location.hash}`);
    say('Login Failed', { detail: 'Try again in a moment.', bad: true });
  }
}
start();
