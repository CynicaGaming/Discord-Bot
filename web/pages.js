// The pages of one server: the overview, the list of modules, and the settings of a module.
import { account, dock, drawNav, moduleActions, ownPages, refresh } from './app.js';
import { ask, features, groupsOf, iconOf, isAdmin, isProfile, link, moduleOf, nameOf, server, settingsPage } from './data.js';
import { clamp, h, mine, own, pickSize, rectOf, sizePicked, words } from './dom.js';
import { dayChart, reportView } from './chart.js';
import { drawForm, entryTitle } from './form.js';
import { icon } from './icons.js';
import { previewPanel } from './message.js';
import { enter, exit, flip, isQuiet, stagger } from './motion.js';
import { exampleOf, listTab, problemPage } from './start.js';
import * as giveaways from './giveaways.js';
import * as invites from './invites.js';
import * as tickets from './tickets.js';
import { draftOf, forget, isDirty, keep, keepSwitch, openTabs } from './state.js';
import { applyTheme, switchMotion, themeOf } from './theme.js';
import { since } from './time.js';
import { avatar, chip, colorOf, contextMenu, openSheet, say, segments, tabs, toggle } from './ui.js';

export const title = (text) => h('h1', { tabIndex: -1 }, text);
export const page = (name, className, ...content) => h('div', { className, 'data-title': name }, ...content);

// ---------- Account settings ----------

/** The pages of the profile, as tabs: the general one, and one for each module that members set up for themselves. */
const accountTabs = (current) => {
  const names = ['General', ...features.map((m) => m.name)];
  return h('div', { className: 'tabs-row', 'data-in': '' }, tabs(names, current, (name) => (location.hash = link(features.find((m) => m.name === name)?.id ?? 'account'))));
};
/** What everyone picks for themselves. It counts at once and stays in this browser, so there is nothing to save. */
export const accountPage = () => page('Account Settings', 'module', h('div', { className: 'column' },
  h('header', { className: 'head', 'data-in': '' }, h('div', {}, title('Account Settings'), h('p', { className: 'soft' }, 'Saved in this browser only.'))),
  accountTabs('General'),
  h('div', { className: 'form', 'data-in': '' }, h('section', { className: 'group' }, h('div', { className: 'body' },
    h('label', { className: 'row inline tappable' }, h('div', { className: 'words' }, h('span', { className: 'label' }, 'Animations')), toggle({ checked: !isQuiet(), id: 'animations', label: 'Animations', onchange: switchMotion })),
    h('div', { className: 'row' }, h('div', { className: 'words' }, h('span', { className: 'label' }, 'Size'), h('p', { className: 'help' }, 'Automatic adapts to the window size.')),
      segments({ label: 'Size', value: String(sizePicked()), options: [['auto', 'Automatic'], ...[0.8, 0.9, 1, 1.1, 1.25].map((n) => [String(n), `${Math.round(n * 100)}%`])].map(([value, label]) => ({ value, label })), onchange: pickSize })))))));

// ---------- Overview ----------

const busy = new Set();
/** On and off from anywhere, at once, with a way back. A module that needs something set up first opens instead. Resolves to whether it worked. */
export async function flick(module, on, after) {
  if (busy.has(module)) return false;
  busy.add(module);
  const was = module.enabled;
  // Shown right away, and taken back if the bot says no.
  module.enabled = on;
  after?.();
  try {
    const { warning, ...updated } = await ask(`modules/${module.id}`, 'PUT', { enabled: on, settings: module.settings });
    keepSwitch(module, updated);
    drawNav();
    say(warning ? `${module.name} ${on ? 'Installed' : 'Uninstalled'}, But` : `${module.name} ${on ? 'Installed' : 'Uninstalled'}`, { sign: chip(module), detail: warning, bad: !!warning, action: ['Undo', () => flick(module, !on, after)] });
    return true;
  } catch (error) {
    module.enabled = was;
    after?.();
    if (on && error.status === 400) {
      // Something has to be picked first. Its page opens with the switch on, so that saving is all that is left.
      draftOf(module).enabled = true;
      drawNav();
      say(`Set Up ${module.name} First`, { sign: chip(module, '', true), detail: `${error.message} Then save.` });
      if (location.hash === link(module.id)) refresh();
      else location.hash = link(module.id);
    } else if (error.status !== 401) say(`${module.name} Didn't Change`, { detail: error.message, bad: true });
    return false;
  } finally {
    busy.delete(module);
  }
}
const event = (e) => h('li', {}, h('a', { href: link('logs') }, chip(moduleOf(e.moduleId), 'mini', true), h('div', {}, h('strong', {}, e.title), h('small', { 'data-clip': '' }, words([e.userName, e.channel && `#${e.channel}`].filter(Boolean).join(' in ') || e.action))), h('time', { dateTime: new Date(e.at).toISOString() }, since(e.at))));

/** The last two weeks, or as far back as the log goes: when each day begins here, and when the next one does. */
function lastDays() {
  const today = new Date();
  const n = Math.max(3, Math.min(14, settingsPage.settings.logDays));
  return Array.from({ length: n + 1 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - n + 1 + i).getTime());
}
/** Opens the library, on a group if there is one. */
const plus = (group) => h('a', { className: 'icon-button plus', href: link(group ? `library/${encodeURIComponent(group)}` : 'library'), 'aria-label': group ? `Install Modules in ${group}` : 'Install Modules', 'data-tip': 'Install Modules' }, icon('plus'));

export function overviewPage() {
  const limping = features.filter((m) => m.enabled && m.missing);
  const isMine = isAdmin();
  const feed = h('ol', { className: 'feed' }, Array.from({ length: 7 }, () => h('li', { className: 'ghost' }, h('span', { className: 'bone round' }), h('span', { className: 'bone' }))));
  const pulse = h('div', { className: 'pulse pulse-ghost', 'data-in': '' }, h('span', { className: 'bone' }), h('span', { className: 'bone' }));
  const failed = (error) => h('p', { className: 'nothing' }, `${error.message} `);
  if (isMine) {
    ask('log?take=7').then(({ entries }) => {
      feed.replaceChildren(...(entries.length ? entries.map(event) : [h('li', { className: 'nothing' }, 'No activity yet.')]));
      stagger(feed.children, { y: 16, kind: 'soft' });
    }).catch((error) => feed.replaceChildren(h('li', {}, failed(error))));
    const times = lastDays();
    ask(`log/days?at=${times.join()}`).then((counts) => {
      const chart = dayChart('Activity', ['event', 'events'], counts.map((n, i) => ({ at: times[i], count: n })));
      pulse.replaceWith(chart);
      enter(chart, { y: 0 });
    }).catch((error) => pulse.replaceChildren(failed(error)));
  }

  // Only what is on. The rest waits in the library.
  const groups = h('div', { className: 'overview-main', 'data-in': '' });
  const tile = (m) => h('li', { className: 'tile', 'data-id': m.id, oncontextmenu: (e) => contextMenu(e, m.name, moduleActions(m, draw)) }, h('a', { href: link(m.id) }, chip(m), h('span', {}, h('strong', {}, m.name), h('small', { 'data-clip': '' }, words(m.description)))), toggle({ checked: true, label: m.name, onchange: (on) => flick(m, on, draw) }));
  function draw(isFirst) {
    const before = new Map([...groups.querySelectorAll('.tile')].map((t) => [t.dataset.id, rectOf(t)]));
    groups.replaceChildren(...groupsOf(features).map(([name, all]) => [name, all.filter((m) => m.enabled)]).map(([name, items]) => h('section', {},
      h('div', { className: 'group-head' }, h('h2', { className: 'group-name' }, name), plus(name)),
      items.length ? h('ul', { className: 'tiles' }, items.map(tile)) : h('a', { className: 'add-tile', href: link(`library/${encodeURIComponent(name)}`) }, icon('plus'), 'Install a module'))));
    if (isFirst === true) return;
    // What stays slides to its new place, and what is new pops in.
    for (const t of groups.querySelectorAll('.tile')) before.has(t.dataset.id) ? flip(t, before.get(t.dataset.id), 'soft') : enter(t, { scale: 0.8, kind: 'pop' });
  }
  draw(true);
  // Next to the picture there is little room on a phone. Its longest word says how large the name can be.
  const name = title(server.name);
  name.style.setProperty('--longest', Math.max(...server.name.split(/\s+/).map((w) => w.length)));
  return page('Overview', 'overview',
    h('header', { className: 'head', 'data-in': '' }, avatar(server.name, 'big square', iconOf(server)), h('div', {}, name), h('button', { type: 'button', className: 'button plain only-phone', 'aria-haspopup': 'listbox', 'aria-label': 'Server and Account', onclick: (e) => account(e.currentTarget) }, icon('swap'))),
    limping.map((m) => h('section', { className: 'alert', 'data-in': '' }, chip(m), h('div', {}, h('strong', {}, `${m.name} needs permissions`), h('p', {}, `Missing: ${m.missing}.`)), grant('Grant Permissions'))),
    h('div', { className: `overview-grid${isMine ? '' : ' alone'}` },
      h('div', { className: 'overview-main' }, isMine && pulse, groups),
      isMine && h('section', { className: 'panel latest', 'data-in': '' }, h('div', { className: 'section-head' }, h('h2', {}, 'Latest'), h('a', { className: 'text-button', href: link('logs') }, 'All Logs', icon('next'))), feed)));
}
/** Discord opens in a tab of its own. Coming back from it, what is still missing is asked again. */
const grant = (text) => h('a', { className: 'button small', href: server.invite, target: '_blank', rel: 'noopener', onclick: () => addEventListener('focus', () => refresh(true), { once: true }) }, text);

/** Phones only. Elsewhere the bar at the side has them. */
export const modulesPage = () => {
  const on = features.filter((m) => m.enabled || isDirty(m));
  return page('Modules', 'modules',
    h('header', { className: 'head', 'data-in': '' }, h('div', {}, title('Modules')), h('a', { className: 'button', href: link('library') }, icon('plus'), 'Install')),
    on.length ? h('ul', { className: 'module-rows', 'data-in': '' }, on.map((m) => h('li', {}, h('a', { href: link(m.id), oncontextmenu: (e) => contextMenu(e, m.name, moduleActions(m, () => refresh())) }, chip(m), h('span', {}, h('strong', {}, m.name), h('small', {}, m.enabled ? 'Installed' : 'Not Installed', isDirty(m) && ' · Unsaved Changes')), icon('next')))))
      : h('div', { className: 'empty', 'data-in': '' }, icon('modules'), h('strong', {}, 'No modules yet'), h('p', { className: 'soft' }, 'Install modules from the library.')));
};

// ---------- Library ----------

/** Every module there is, to add and to take away. What is set up stays, also while a module is away. */
export function libraryPage(only) {
  let [search, kind] = ['', 'all'];
  const all = groupsOf(features);
  let group = all.some(([name]) => name === only) ? only : '';
  const list = h('div', { className: 'shelves' });
  const change = (m, on) => flick(m, on, () => draw());
  function about(m) {
    const buttons = m.enabled
      ? [h('button', { type: 'button', className: 'button plain', onclick: () => (close(), change(m, false)) }, 'Uninstall'), h('a', { className: 'button', href: link(m.id) }, 'Open')]
      : [h('a', { className: 'button plain', href: link(m.id) }, 'Set Up First'), h('button', { type: 'button', className: 'button', onclick: () => (close(), change(m, true)) }, icon('plus'), 'Install')];
    const box = h('div', { className: 'tell' }, h('p', { className: 'soft' }, words(m.description)), exampleOf(m), m.missing && h('p', { className: 'server-problem' }, icon('warning'), `Missing permissions: ${m.missing}`));
    if (colorOf(m.look) && !server.theme) box.style.setProperty('--accent', colorOf(m.look));
    const close = openSheet({ title: m.name, middle: true, className: 'about', content: box, foot: buttons });
  }
  const card = (m) => h('li', { className: `shelf-card${m.enabled ? ' added' : ''}`, 'data-id': m.id, oncontextmenu: (e) => contextMenu(e, m.name, moduleActions(m, () => draw())) },
    chip(m, '', true), h('div', {}, h('h3', {}, h('button', { type: 'button', 'aria-haspopup': 'dialog', onclick: () => about(m) }, m.name)), h('p', { className: 'soft' }, words(m.description))),
    h('div', { className: 'shelf-foot' }, m.enabled ? [h('span', { className: 'added-word' }, icon('check'), 'Installed'), h('button', { type: 'button', className: 'button plain small', 'aria-label': `Uninstall ${m.name}`, onclick: () => change(m, false) }, 'Uninstall'), h('a', { className: 'button plain small', href: link(m.id), 'aria-label': `Open ${m.name}` }, 'Open')]
      : [m.missing && h('span', { className: 'soft', 'data-tip': m.missing }, 'Needs a permission'), h('button', { type: 'button', className: 'button small', 'aria-label': `Install ${m.name}`, onclick: () => change(m, true) }, icon('plus'), 'Install')]));
  let was = '';
  function draw() {
    const held = document.activeElement?.closest?.('.shelf-card')?.dataset.id;
    const fits = (m) => `${m.name} ${m.description} ${m.commands.map((c) => c.name).join(' ')}`.toLowerCase().includes(search) && (kind === 'all' || (kind === 'added') === m.enabled);
    const shelves = all.filter(([name]) => !group || name === group).map(([name, items]) => [name, items.filter(fits)]).filter(([, items]) => items.length);
    list.replaceChildren(...shelves.map(([name, items]) => h('section', {}, h('h2', { className: 'group-name' }, name), h('ul', {}, items.map(card)))),
      ...(shelves.length ? [] : [h('div', { className: 'empty' }, icon('search'), h('strong', {}, search ? 'No modules found' : kind === 'added' ? 'No modules installed' : 'All modules installed'), h('button', { type: 'button', className: 'button plain small', onclick: () => ((search = input.value = ''), (group = ''), (kind = 'all'), kinds.set('all'), groups.set(''), draw()) }, 'Show All'))]));
    const now = `${search}|${kind}|${group}`;
    if (now !== was && was) stagger(list.querySelectorAll('.shelf-card'), { y: 20, kind: 'soft' });
    was = now;
    // Pressing Add draws the card again, and the keyboard stays where it was.
    if (held) (list.querySelector(`[data-id="${held}"] .shelf-foot button`))?.focus({ preventScroll: true });
  }
  const input = h('input', { type: 'search', placeholder: 'Search modules', 'aria-label': 'Search Modules', oninput: () => ((search = input.value.trim().toLowerCase()), draw()) });
  const kinds = segments({ label: 'Show', value: 'all', options: [{ value: 'all', label: 'All' }, { value: 'more', label: 'Not Installed' }, { value: 'added', label: 'Installed' }], onchange: (v) => ((kind = v), draw()) });
  const groups = segments({ label: 'Category', value: group, options: [{ value: '', label: 'All Categories' }, ...all.map(([name]) => ({ value: name, label: name }))], onchange: (v) => ((group = v), draw()) });
  draw();
  return page('Module Library', 'library-page',
    h('nav', { className: 'crumbs only-phone', 'aria-label': 'Breadcrumb' }, h('a', { className: 'back', href: link('modules') }, icon('back'), h('span', {}, 'Modules'))),
    h('header', { className: 'head', 'data-in': '' }, h('div', {}, title('Module Library'), h('p', { className: 'soft' }, 'Uninstalled modules keep their settings.'))),
    h('div', { className: 'tools', 'data-in': '' }, h('span', { className: 'search-box' }, icon('search'), input), kinds, groups),
    h('div', { 'data-in': '' }, list));
}

// ---------- One module ----------

/** Modules with a page of their own. openPage(path, isInside) asks the bot and returns what draws the page, tab(module) promises the parts of its tab. */
export const OWN = { tickets, invites, giveaways };

/** What a module keeps, as a tab: its own page, or the list for every member. Asked for once it is looked at. */
function keptView(module) {
  const box = h('div', {}, h('p', { className: 'nothing' }, 'Loading…'));
  let isThere = false;
  async function load() {
    if (isThere) return;
    if (!module.enabled) return box.replaceChildren(h('p', { className: 'nothing' }, `Install ${module.name} first.`));
    isThere = true;
    try {
      const { status, tools, body } = await (module.page ? OWN[module.id].tab : listTab)(module);
      box.replaceChildren(h('div', { className: 'kept-head' }, status, tools), body);
      enter(box, { y: 0 });
    } catch (error) {
      isThere = false;
      box.replaceChildren(h('p', { className: 'nothing' }, error.message));
    }
  }
  // Every time, so that it is there after installing the module or a failed try.
  new IntersectionObserver(([{ isIntersecting }]) => isIntersecting && load()).observe(box);
  return box;
}

const shield = (who) => h('span', { className: 'shield', role: 'img', 'aria-label': `${who} Only`, 'data-tip': `${who} Only` }, icon('role'));
const optionMark = ({ name, required }) => h('span', { className: required ? 'argument required' : 'argument' }, required ? `<${name}>` : `[${name}]`);
/** Written like command-line manuals do: <required> and [optional]. */
const commandList = (commands, who = 'Administrators') => h('section', { className: 'group' },
  h('div', { className: 'section-head' }, h('h2', {}, 'Commands')),
  h('ul', { className: 'commands' }, commands.map(({ name, description, options, isShielded }) => h('li', {},
    h('div', { className: 'usage' }, h('span', { className: 'who' }, h('code', { className: 'command' }, name), isShielded && shield(who)), ...options.map(optionMark)),
    h('p', {}, description),
    options.some((o) => o.description) && h('dl', {}, options.filter((o) => o.description).map((o) => h('div', {}, h('dt', {}, o.name, o.isShielded && shield(who)), h('dd', {}, o.description))))))));

export function modulePage(module, path, base) {
  const draft = draftOf(module);
  // Down to the entry that is open: every pair of parts is a list and a position in it.
  let [fields, values, parent] = [module.fields, draft.settings, {}];
  const crumbs = [{ name: nameOf(module), href: base }];
  const isSettings = module.id === 'dashboard';
  let last = null;
  for (let i = 0; i < path.length; i += 2) {
    const field = fields[path[i]];
    const item = field && values[path[i]][path[i + 1]];
    if (!item) return problemPage('missing', { home: link() });
    crumbs.push({ name: entryTitle(field, item, Number(path[i + 1])), href: `${base}/${path.slice(0, i + 2).join('/')}` });
    last = { field, item, index: Number(path[i + 1]) };
    [parent, values, fields] = [values, item, field.fields];
  }
  const focus = path.length ? Number(path[1]) : 0;
  const isEntry = path.length > 0;
  let tab = openTabs.get(module.id);

  const heading = title(isEntry ? crumbs.at(-1).name : isSettings ? 'Dashboard Settings' : isProfile() ? 'Account Settings' : module.name);
  const shown = module.canPreview && previewPanel(module, draft);
  const preview = () => shown && shown.update(tab, focus);
  function changed() {
    if (last) heading.textContent = entryTitle(last.field, last.item, last.index);
    bar();
    dress();
    preview();
  }
  /** The server's colors show while they are being picked. Leaving without saving brings the old ones back. */
  function dress() {
    if (isSettings) applyTheme(themeOf(draft.settings), colorOf(module.look));
  }

  // The bar with Save comes up from below, and only when there is something to save.
  let saver = null;
  function bar() {
    if (isDirty(module) === !!saver) return;
    drawNav();
    if (!saver) {
      saver = h('div', { className: 'saver', role: 'region', 'aria-label': 'Unsaved Changes' }, h('span', {}, 'Unsaved Changes'), h('button', { type: 'button', className: 'button small ghosty', onclick: reset }, 'Reset'), h('button', { type: 'button', className: 'button small', onclick: save }, 'Save'));
      dock.append(saver);
      enter(saver, { y: 90, kind: 'pop' });
    } else {
      const old = saver;
      saver = null;
      exit(old, { y: 60 }).then(() => old.remove());
    }
  }
  async function save(e) {
    const button = e.currentTarget;
    button.disabled = true;
    button.textContent = 'Saving…';
    // What is sent is what gets saved, so nothing changes until the answer is there.
    form.inert = true;
    const sent = structuredClone({ enabled: draft.enabled, settings: draft.settings });
    try {
      const { warning, ...updated } = await ask(`modules/${module.id}`, 'PUT', sent);
      keep(module, sent, updated);
      if (isSettings) Object.assign(server, { theme: themeOf(module.settings), embedColor: module.settings.embedColor });
      drawNav();
      say(warning ? 'Saved, But' : 'Changes Saved', { detail: warning ?? (isProfile() ? `${module.name}, in every server` : `${nameOf(module)}, for everyone in ${server.name}`), bad: !!warning });
    } catch (error) {
      if (error.status !== 401) say('Not Saved Yet', { detail: error.message, bad: true });
    }
    form.inert = false;
    button.disabled = false;
    button.textContent = 'Save';
    bar();
  }
  /** Posts what the preview shows, from the settings that are saved. */
  const test = module.canTest && h('button', { type: 'button', className: 'text-button', onclick: async () => {
    if (isDirty(module)) return say('Save or Reset First', { detail: 'Tests use the saved settings.', bad: true });
    test.disabled = true;
    try {
      await ask(`modules/${module.id}/test`, 'POST', { focus, tab });
      say('Test Sent', { detail: 'Check the selected channel.' });
    } catch (error) {
      say('No Test Sent', { detail: error.message, bad: true });
    }
    test.disabled = false;
  } }, icon('send'), 'Send Test');
  function reset() {
    forget(module);
    bar();
    // An entry that was never saved is gone now, so go up to the module.
    const here = modulePage(module, path, base);
    if (here.classList.contains('problem')) return (location.hash = base);
    here.classList.add('page');
    box.replaceWith(here);
    enter(here.querySelector('.form'), { y: 12, kind: 'soft' });
    say('Changes Reset');
    drawNav();
  }

  let sections = drawForm(fields, values, { path: isEntry ? crumbs.at(-1).href : base, changed, module, isDirty: () => isDirty(module) }, parent);
  const keeps = module.page ?? module.list;
  // Something to look up, not to set, so it comes last. Settings without a tab get one to come back to.
  const more = isEntry ? [] : [keeps && { tab: keeps, element: keptView(module) }, module.report && { tab: module.report, element: reportView(module) }, module.commands?.length && { tab: 'Commands', element: commandList(module.commands, module.shieldedFor) }].filter(Boolean);
  if (more.length) sections = [...sections.map((s) => ({ ...s, tab: s.tab ?? 'General' })), ...more];
  const names = isEntry ? [] : [...new Set(sections.map((s) => s.tab).filter(Boolean))];
  for (const [name, before] of [[module.page, module.pageBefore], [module.report, module.reportBefore]]) if (before && names.includes(name)) names.splice(names.indexOf(before), 0, ...names.splice(names.indexOf(name), 1));
  if (!names.includes(tab)) tab = names[0];
  const form = h('div', { className: 'form', 'data-in': '' });
  const fill = () => form.replaceChildren(...sections.filter((s) => !names.length || s.tab === tab).map((s) => s.element));
  fill();
  // It needs the room, and there is nothing to preview.
  const makeRoom = () => box.classList.toggle('whole', !!keeps && tab === keeps);
  const tabBar = names.length > 1 && tabs(names, tab, (name, by) => {
    tab = name;
    openTabs.set(module.id, name);
    fill();
    makeRoom();
    stagger(form.children, { x: by * 48 });
    preview();
  });
  preview();

  const showPreview = () => {
    const panel = previewPanel(module, draft);
    panel.update(tab, focus);
    openSheet({ title: 'Preview', content: panel.element, foot: test && [h('button', { type: 'button', className: 'button plain', onclick: () => test.click() }, icon('send'), 'Send Test')] });
  };
  const back = crumbs.length > 1 ? crumbs.at(-2) : isProfile() ? { name: 'Your Servers', href: '#servers' } : module.id === 'bot' ? { name: 'Settings', href: link('dashboard') } : !module.alwaysOn && { name: 'Modules', href: link('modules') };
  // What members set for themselves is on a page of their own, which is easy to miss from here.
  const ownPage = !isEntry && !isProfile() && ownPages().find(([, , path]) => path === `me/${module.id}`);
  const power = !isEntry && !module.alwaysOn && !isProfile() && toggle({ checked: draft.enabled, label: `Install ${module.name}`, onchange: (on) => {
    draft.enabled = on;
    const fresh = chip(module, 'big', on);
    sign.replaceWith(fresh);
    sign = fresh;
    enter(sign, { scale: 0.7, kind: 'pop' });
    word.textContent = on ? 'Installed' : 'Not Installed';
    changed();
  } });
  const word = h('span', { className: 'word' }, draft.enabled ? 'Installed' : 'Not Installed');
  let sign = chip(module, 'big', draft.enabled || module.alwaysOn);

  // The preview is as wide as you like. Everyone keeps their own width.
  const grid = h('div', { className: 'module-grid' });
  const PREVIEW = { least: 300, most: 620, usual: 390 };
  const widen = (w) => (grid.style.setProperty('--preview', `${w}px`), splitter && splitter.setAttribute('aria-valuenow', w));
  let wide = mine.get('preview-width', PREVIEW.usual);
  const splitter = module.canPreview && h('div', { className: 'splitter', role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': 'Width of the Preview', 'aria-valuemin': PREVIEW.least, 'aria-valuemax': PREVIEW.most, 'data-tip': 'Drag to Resize', ondblclick: () => (widen((wide = PREVIEW.usual)), mine.set('preview-width', wide)), onkeydown: (e) => {
    const by = { ArrowLeft: 20, ArrowRight: -20 }[e.key];
    if (by) (widen((wide = clamp(wide + by, PREVIEW.least, PREVIEW.most))), mine.set('preview-width', wide));
  }, onpointerdown: (e) => {
    const [x, from] = [e.clientX, wide];
    splitter.setPointerCapture(e.pointerId);
    splitter.onpointermove = (move) => widen((wide = clamp(from + own(x - move.clientX), PREVIEW.least, PREVIEW.most)));
    splitter.onlostpointercapture = () => ((splitter.onpointermove = null), mine.set('preview-width', wide));
  } });
  widen(wide);

  const box = page(crumbs.map((c) => c.name).toReversed().join(', '), `module${module.canPreview ? ' with-preview' : ''}`, grid);
  makeRoom();
  grid.append(...[
    h('div', { className: 'column' },
      back && h('nav', { className: `crumbs${isEntry ? '' : ' only-phone'}`, 'aria-label': 'Breadcrumb' }, isEntry && crumbs.length > 2 && h('ol', {}, crumbs.slice(0, -2).map((c) => h('li', {}, h('a', { href: c.href }, c.name)))), h('a', { className: 'back', href: back.href }, icon('back'), h('span', {}, back.name))),
      h('header', { className: 'head', 'data-in': '' }, !isEntry && !isProfile() && sign, h('div', {}, heading, !isEntry && h('p', { className: 'soft' }, words(module.description))), h('div', { className: 'head-tools' }, ownPage && h('a', { className: 'button plain small', href: `#${ownPage[2]}` }, icon(ownPage[1]), ownPage[0]), isSettings && h('a', { className: 'button plain small only-phone', href: link('bot') }, icon('bot'), 'Customize Bot'), module.canPreview && h('button', { type: 'button', className: 'button plain small preview-button', onclick: showPreview }, icon('eye'), 'Preview'), power && h('label', { className: 'power' }, word, power))),
      module.missing && !isEntry && h('div', { className: 'alert', 'data-in': '' }, icon('warning'), h('div', {}, h('strong', {}, 'Missing permissions'), h('p', {}, module.missing)), grant('Grant Permissions')),
      isProfile() && !isEntry && accountTabs(module.name),
      tabBar && h('div', { className: 'tabs-row', 'data-in': '' }, tabBar),
      form),
    splitter,
    module.canPreview && h('aside', { className: 'preview', 'aria-label': 'Preview', 'data-in': '' }, h('div', { className: 'section-head' }, h('h2', {}, 'Preview'), test), shown.element),
  ].filter(Boolean));
  bar();
  dress();
  box.reveal = (key) => {
    const section = sections.find((s) => s.element.querySelector(`[data-setting="${key}"]`));
    if (!section) return;
    if (section.tab && section.tab !== tab) tabBar?.pick(section.tab);
    const found = section.element.querySelector(`[data-setting="${key}"]`);
    const target = found.hidden ? section.element : found;
    target.scrollIntoView({ block: 'center', behavior: isQuiet() ? 'auto' : 'smooth' });
    target.classList.add('found');
    setTimeout(() => target.classList.remove('found'), 1800);
  };
  return box;
}

