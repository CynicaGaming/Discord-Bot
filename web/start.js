// What comes before a server: the front page, logging in, the list of servers, and the pages for when something is wrong.
import { drawCard } from './card.js';
import { api, brand, iconOf, loadMe, me, server } from './data.js';
import { h, mine, words } from './dom.js';
import { face, icon } from './icons.js';
import { format, message } from './message.js';
import { enter, exit, isQuiet, stagger } from './motion.js';
import { bitten, skin } from './shape.js';
import { leave, retry } from './app.js';
import { chip, colorOf, contextMenu, openMenu, openSheet, say, segments } from './ui.js';

export const title = (text) => h('h1', { tabIndex: -1 }, text);
const page = (name, className, ...content) => h('div', { className, 'data-title': name }, ...content);
const wordmark = (href) => h('a', { className: 'wordmark', href }, h('span', { className: 'logo' }, face()), brand.name);
/** A page that is outside of every dashboard, for whoever is logged in. */
export const outside = (name, ...content) => page(name, 'servers', h('header', { className: 'landing-top' }, wordmark('#'), h('a', { className: 'button plain', href: '#servers' }, 'Your Servers')), ...content);
/** Comes in when it is scrolled to. */
function onSight(element, from = { y: 60 }) {
  if (isQuiet()) return element;
  element.classList.add('waiting');
  const watch = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    watch.disconnect();
    element.classList.remove('waiting');
    enter(element, from);
  }, { rootMargin: '0px 0px -12% 0px' });
  watch.observe(element);
  return element;
}

// ---------- Front page ----------

const CARD = { ground: '#16252b', name: 'Alex' };
/** What a module might post. Each says so itself, in its look. */
export const exampleOf = (m) => {
  const { sample } = brand.modules.find((o) => o.id === m.id)?.look ?? {};
  if (!sample) return null;
  return message({ ...sample, ...(m.id === 'levels' && { card: drawCard({ ...CARD, style: 'tide', accent: '#c2e05a', level: 5, rank: 4, part: 0.55 }) }) });
};
/** The ones in the channel to try. */
const TRIED = {
  welcome: () => message({ embed: { title: 'Welcome, Alex!', description: 'You are member **1,204** of Tidepool Gaming. Say hi in {#general}.', color: '#4fb7e8' } }),
  levels: () => message({ content: 'GG **Alex**, you reached level **6**!', card: drawCard({ ...CARD, style: 'tide', accent: '#c2e05a', level: 6, rank: 4, part: 0.55 }) }),
  tickets: () => message({ embed: { title: 'Need Help?', description: 'Pick a topic to open a private ticket with our administrators.', color: '#6d9bff' }, buttons: [{ label: 'Support', style: 1 }, { label: 'Report a Member', style: 2 }] }),
  moderation: () => message({ embed: { title: 'Member Warned', description: '**zed** was warned by {@Robin}\n> Spamming in #general', color: '#ff7b8a' } }),
};
export function landingPage() {
  const features = brand.modules;
  let scene = null;
  const canvas = h('canvas', { className: 'hero-scene', 'aria-hidden': 'true' });
  const name = h('span', { className: 'hero-name', 'aria-hidden': 'true', hidden: true });
  const isOver = (i, x, y) => {
    name.hidden = i < 0;
    if (i < 0) return;
    name.textContent = features[i].name;
    name.style.translate = `${x}px ${y}px`;
  };
  // The scene comes when everything else is there. The page works without it.
  queueMicrotask(async () => {
    // After the words have come in.
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (!canvas.isConnected) return;
    try {
      const { startHero } = await import('./hero.js');
      if (!canvas.isConnected) return;
      scene = await startHero(canvas, features, { onpick: tell, onhover: isOver });
      if (!scene) return;
      canvas.classList.add('there');
      spare.remove();
    } catch (error) {
      console.warn('The 3D scene is not available here.', error);
    }
  });
  const spare = h('div', { className: 'hero-spare', 'aria-hidden': 'true' }, face());
  function tell(i) {
    const m = features[i];
    scene?.focus(i);
    const box = h('div', { className: 'tell' }, h('p', { className: 'soft' }, words(m.description)), exampleOf(m));
    if (colorOf(m.look)) box.style.setProperty('--accent', colorOf(m.look));
    openSheet({ title: m.name, middle: true, className: 'about', content: box, foot: h('a', { className: 'button', href: '#login' }, 'Set It Up'), onclose: () => scene?.focus(-1) });
  }

  // A channel to try things in, before the bot is anywhere.
  const feed = h('div', { className: 'try-feed', role: 'log', 'aria-label': 'Sample Channel' });
  const put = (element, delay = 0) => new Promise((resolve) => setTimeout(() => {
    feed.append(element);
    while (feed.children.length > 7) feed.firstChild.remove();
    enter(element, { y: 34, scale: 0.97, kind: 'slide' });
    feed.scrollTo({ top: feed.scrollHeight, behavior: isQuiet() ? 'auto' : 'smooth' });
    resolve(element);
  }, delay));
  let level = 5;
  const TRY = [
    ['roll', 'Roll a Die', () => (put(message({ author: 'You', content: '/roll' })), put(message({ content: `🎲 You rolled **${1 + Math.floor(Math.random() * 20)}** out of 20` }), 420))],
    ['levels', 'Level Up', () => put(message({ content: `GG {user}, you reached level **${++level}**!`, card: drawCard({ style: ['tide', 'aurora', 'orbit', 'bold'][level % 4], ground: '#16252b', accent: ['#f2b84b', '#5fd0c5', '#c79bff', '#ff8f6b'][level % 4], name: 'You', level, rank: Math.max(1, 12 - level), part: 0.2 + Math.random() * 0.7 }) }))],
    ['automod', 'Post an Invite', () => put(message({ author: 'zed', content: 'free stuff here!! discord.gg/not-a-real-invite' })).then((bad) => setTimeout(() => {
      bad.classList.add('gone');
      put(message({ content: '**zed**, invites to other servers are not allowed here.' }), 380);
      setTimeout(() => exit(bad, { x: -40 }).then(() => bad.remove()), 700);
    }, 600))],
    ['welcome', 'Join the Server', () => put(TRIED.welcome())],
    ['tickets', 'Open a Ticket', () => put(TRIED.tickets())],
    ['moderation', 'Warn Someone', () => (put(message({ author: 'Robin', content: '/warn zed Spamming in #general' })), put(TRIED.moderation(), 480))],
  ];
  const tryOut = h('section', { className: 'try' },
    onSight(h('div', { className: 'try-words' }, h('h2', {}, 'Try it before you add it'), h('p', { className: 'soft' }, 'An interactive demo. Nothing is sent to Discord.'),
      h('div', { className: 'try-keys' }, TRY.filter(([id]) => features.some((f) => f.id === id)).map(([id, label, run]) => {
        const m = features.find((f) => f.id === id);
        const key = h('button', { type: 'button', onclick: () => (run(), enter(key.firstChild, { scale: 0.6, kind: 'pop', fade: false })) }, chip(m, '', true), label);
        key.style.setProperty('--hue', colorOf(m.look));
        return key;
      }))), { x: -60 }),
    onSight(h('div', { className: 'discord try-screen' }, h('div', { className: 'discord-top' }, icon('hash'), h('strong', {}, 'general')), feed), { x: 60 }));
  put(TRIED.welcome());
  put(TRIED.levels(), 60);

  const all = h('section', { className: 'names' }, onSight(h('h2', {}, `${features.length} modules, each with its own switch`)),
    h('div', { className: 'names-list' }, features.map((m, i) => {
      const key = h('button', { type: 'button', onclick: () => tell(i) }, chip(m, '', true), h('span', {}, m.name));
      key.style.setProperty('--hue', colorOf(m.look));
      return onSight(key, { y: 40, delay: (i % 4) * 50 });
    })));

  const whole = page('', 'landing',
    h('header', { className: 'landing-top' }, wordmark('#'), h('a', { className: 'button plain', href: '#login' }, 'Log In')),
    h('section', { className: 'hero' },
      h('div', { className: 'pitch' }, h('div', { 'data-in': '' }, title(brand.tagline)), h('p', { className: 'soft', 'data-in': '' }, 'One bot for moderation, levels, tickets, roles and more. Set up here, without typing commands.'), h('div', { className: 'actions', 'data-in': '' }, h('a', { className: 'button large', href: '#login' }, 'Log In With Discord'), h('a', { className: 'button plain large', href: brand.invite }, 'Add to a Server'))),
      h('div', { className: 'hero-stage' }, spare, canvas, name)),
    tryOut, all,
    h('section', { className: 'last' }, onSight(h('div', {}, face(), h('h2', {}, 'Ready when your server is'), h('a', { className: 'button large', href: '#login' }, 'Log In With Discord')))));
  whole.leave = () => scene?.stop();
  return whole;
}

// ---------- Logging in ----------

/** to: the server to open afterwards, "me" for the profile, or the path of a list. */
export function loginPage(to) {
  const mark = face();
  // Discord's own page comes next, so this only says what is happening until then.
  const go = h('a', { className: 'button large wide', href: /^(\d+|me|list\/\d+\/[a-z]+|page\/\d+\/[a-z]+(\/\d+)?)$/.test(to ?? '') ? `/login?to=${to}` : '/login', onclick: () => {
    const line = h('li', { className: 'busy' }, h('span', { className: 'step' }), 'Waiting for Discord');
    setTimeout(() => (under.replaceChildren(h('ol', { className: 'steps', 'aria-live': 'polite' }, line)), stagger([line], { y: 12 })), 80);
    // Coming back with the browser's own button finds the page as it was left.
    addEventListener('pageshow', (e) => e.persisted && under.replaceChildren(go), { once: true });
  } }, 'Continue With Discord');
  const under = h('div', {}, go);
  const box = h('div', { className: 'login-box', 'data-in': '' }, h('span', { className: 'bite-face' }, mark), title('Log in with Discord'), h('p', { className: 'soft' }, 'Authorize on Discord to continue.'),
    h('ul', { className: 'reads' },
      h('li', {}, icon('user'), h('div', {}, h('strong', {}, 'Your name and picture'), h('small', {}, 'Identifies who made each change.'))),
      h('li', {}, icon('modules'), h('div', {}, h('strong', {}, 'Your servers'), h('small', {}, 'Lists the servers you can manage.'))),
      h('li', { className: 'not' }, icon('hide'), h('div', {}, h('strong', {}, 'Never your messages or password'), h('small', {}, 'Discord never shares these.')))), under);
  requestAnimationFrame(() => skin(box, (w, tall) => bitten(w, tall, { r: 38, corner: 'left', radius: 10 })));
  return page('Log In', 'login', h('header', { className: 'landing-top' }, wordmark('#')), box);
}

// ---------- Servers ----------

const number = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
/** isKnown: the list was loaded before, and may be old. */
export function serversPage(isKnown) {
  let [search, kind, order] = ['', 'all', mine.get('server-order', 'members')];
  const byName = (a, b) => a.name.localeCompare(b.name);
  const ORDER = { members: ['Largest First', (a, b) => (b.members ?? 0) - (a.members ?? 0) || byName(a, b)], name: ['Name, A to Z', byName], online: ['Most Online First', (a, b) => (b.online ?? 0) - (a.online ?? 0) || byName(a, b)] };
  const features = brand.modules;
  const last = mine.get('last-server', null);
  const picture = (s) => {
    const mark = h('span', { className: 'server-picture' }, h('span', {}, s.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('')), s.icon && h('img', { src: iconOf(s), alt: '', onerror: (e) => e.target.remove() }));
    return mark;
  };
  const people = (s) => h('p', { className: 'people' }, s.members != null && h('span', { 'data-tip': `${s.members.toLocaleString()} members` }, icon('user'), `${number.format(s.members)} ${s.members === 1 ? 'member' : 'members'}`), s.online != null && h('span', {}, h('i', { className: 'online' }), `${number.format(s.online)} online`), h('span', {}, icon(s.role === 'Owner' ? 'crown' : 'role'), s.role));
  function card(s, isFirst) {
    // Someone's own server without the bot, or one where the bot is.
    const on = s.hasBot && (s.on ?? []).filter((id) => features.some((m) => m.id === id));
    const open = `#${s.id}`;
    const element = h('li', { className: `server${isFirst ? ' first' : ''}${on ? '' : ' without'}`, oncontextmenu: (e) => contextMenu(e, s.name, on ? [{ label: 'Open Dashboard', icon: 'next', run: () => (location.hash = s.id) }, s.role !== 'Dashboard Access' && { label: 'Open Logs', icon: 'logs', run: () => (location.hash = `${s.id}/logs`) }, { label: 'Copy Server ID', icon: 'copy', run: () => navigator.clipboard.writeText(s.id).then(() => say('Server ID Copied')) }] : [{ label: 'Add the Bot', icon: 'plus', run: () => (location.href = s.invite) }]) },
      picture(s), h('div', { className: 'server-words' }, h('h3', {}, on ? h('a', { href: open }, s.name) : s.name), people(s),
        s.problem && h('p', { className: 'server-problem' }, icon('warning'), s.problem),
        on && on.length > 0 && h('div', { className: 'glyphs' }, on.map((id) => h('span', { 'data-tip': features.find((m) => m.id === id).name }, chip(features.find((m) => m.id === id), 'mini', true))))),
      on ? h('a', { className: 'button', href: open, tabIndex: -1, 'aria-hidden': 'true' }, 'Open') : h('a', { className: 'button plain', href: s.invite }, icon('plus'), 'Add Bot'));
    // Every server keeps its color.
    element.style.setProperty('--turn', String(Number(BigInt(s.id) % 359n)));
    return element;
  }
  const list = h('div', { className: 'server-list' });
  function draw(isStill) {
    if (!me.guilds.length) return list.replaceChildren(h('div', { className: 'empty' }, face('lost'), h('strong', {}, 'No servers yet'), h('p', { className: 'soft' }, "You don't have dashboard access to any server. Ask a server administrator to grant access or add the bot.")));
    const found = me.guilds.filter((s) => s.name.toLowerCase().includes(search) && (kind === 'all' || (kind === 'with') === s.hasBot)).sort(ORDER[order][1]);
    const [here, without] = [found.filter((s) => s.hasBot), found.filter((s) => !s.hasBot)];
    // The one you were in last comes first and says more.
    const recent = !search && here.find((s) => s.id === last);
    const sorted = [...(recent ? [recent] : []), ...here.filter((s) => s !== recent), ...without];
    list.replaceChildren(...(found.length ? [h('section', {}, h('h2', { className: 'group-name' }, 'Select a Server'), h('ul', {}, sorted.map((s) => card(s, s === recent))))] : [h('div', { className: 'empty' }, face('lost'), h('strong', {}, 'No servers found'), h('button', { type: 'button', className: 'button plain small', onclick: () => ((search = input.value = ''), (kind = 'all'), kinds.set('all'), draw()) }, 'Show All'))]));
    if (!isStill) stagger(list.querySelectorAll('.server'), { y: 26 });
  }
  const input = h('input', { type: 'search', placeholder: 'Search servers', 'aria-label': 'Search Servers', oninput: () => ((search = input.value.trim().toLowerCase()), draw()) });
  const kinds = segments({ label: 'Show', value: 'all', options: [{ value: 'all', label: 'All' }, { value: 'with', label: 'With the Bot' }, { value: 'without', label: 'Without' }], onchange: (v) => ((kind = v), draw()) });
  const sort = h('button', { type: 'button', className: 'filter', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: sort, title: 'Sort', options: Object.entries(ORDER).map(([value, [label]]) => ({ value, label })), selected: [order], onpick: (v) => ((order = v), mine.set('server-order', v), (sort.firstChild.textContent = ORDER[v][0]), draw()) }) }, h('span', {}, ORDER[order][0]), icon('down'));
  draw();
  const group = (name, pages) => pages.length > 0 && h('section', { className: 'server-lists', 'data-in': '' }, h('h2', { className: 'group-name' }, name),
    h('div', {}, pages.map((l) => h('a', { className: 'own-page', href: `#${l.path}` }, chip(brand.modules.find((m) => m.id === l.module), 'mini', true), h('span', {}, h('strong', {}, l.name), h('small', {}, l.server)), icon('next')))));
  // Whoever has the dashboard finds these pages there.
  const forRoles = me.rolePages.filter((p) => !me.guilds.some((s) => s.hasBot && p.path.split('/')[1] === s.id));
  const lists = [group('For Your Roles', forRoles), group('For Every Member', me.lists)].filter(Boolean);
  // What was known is there at once. What changed since comes a moment later.
  if (isKnown) loadMe().then(() => list.isConnected && !list.contains(document.activeElement) && draw(true), () => {});
  return page('Your Servers', 'servers',
    h('header', { className: 'landing-top' }, wordmark('#'), h('button', { type: 'button', className: 'button plain', onclick: leave }, icon('leave'), 'Log Out')),
    h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Your Servers'), h('p', { className: 'soft' }, 'Servers where you can manage or add the bot.')),
      h('a', { className: 'own-page', href: '#me/account' }, icon('settings'), h('span', {}, h('strong', {}, 'Account Settings'), h('small', {}, [...me.pages.map((p) => p.name), 'Size', 'Animations'].join(', '))), icon('next'))),
    // Most members manage no server, and are here for these.
    ...(me.guilds.length ? [h('div', { className: 'tools', 'data-in': '' }, h('span', { className: 'search-box' }, icon('search'), input), kinds, sort), list, ...lists] : lists.length ? lists : [list]));
}

// ---------- A list for every member ----------

/** path: what to ask the bot for. first: what it said to that. */
export function listPage(path, first) {
  const { status, body } = listOf(path, first);
  return outside(first.name, h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title(first.name), status)), h('div', { 'data-in': '' }, body));
}
/** The same list, as the parts of a tab of the module. */
export async function listTab(module) {
  const path = `list/${server.id}/${module.id}`;
  return listOf(path, await api(path));
}
function listOf(path, first) {
  const { server, name } = first;
  let [search, shown, run, timer] = ['', 0, 0, 0];
  const status = h('p', { className: 'soft', role: 'status' });
  const box = h('div', { className: 'posts' });
  const more = h('button', { type: 'button', className: 'button plain', onclick: () => load(shown) }, 'Show More');
  const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const post = (e) => h('article', {}, h('div', { className: 'post-text' }, format(e.text, {})), h('strong', {}, e.name), h('small', {}, `${e.title} | ${e.note} | `, h('time', { dateTime: new Date(e.at).toISOString() }, day.format(e.at))));
  function draw({ total, entries }, skip) {
    shown = skip + entries.length;
    status.textContent = `${total.toLocaleString()} in ${server.name}`;
    const fresh = entries.map(post);
    if (skip) box.append(...fresh);
    else box.replaceChildren(...(total ? fresh : [h('div', { className: 'empty' }, icon('search'), h('strong', {}, search ? 'No results' : 'No entries yet'))]));
    if (skip) stagger(fresh, { y: 16, kind: 'soft' });
    more.hidden = shown >= total;
  }
  async function load(skip) {
    const id = ++run;
    try {
      const found = await api(`${path}?${new URLSearchParams({ q: search, skip })}`);
      if (id === run) draw(found, skip);
    } catch (error) {
      if (id === run) say('Failed to Load', { detail: error.message, bad: true });
    }
  }
  const input = h('input', { type: 'search', placeholder: 'Search text and names', 'aria-label': `Search ${name}`, oninput: () => ((search = input.value.trim()), clearTimeout(timer), (timer = setTimeout(load, 300, 0))) });
  draw(first, 0);
  return { status, body: h('div', {}, h('div', { className: 'tools' }, h('span', { className: 'search-box' }, icon('search'), input)), box, more) };
}

// ---------- When something is wrong ----------

/** kind: [face, title, text, buttons]. */
const PROBLEMS = {
  denied: ['lost', 'Access denied', "The bot isn't in this server, or you don't have dashboard access. A server administrator can change both.", () => [h('a', { className: 'button', href: '#servers' }, 'Your Servers'), h('button', { type: 'button', className: 'button plain', onclick: () => navigator.clipboard.writeText(location.href).then(() => say('Link Copied', { detail: 'Send it to a server administrator.' })) }, icon('link'), 'Copy Link for an Admin')]],
  unlisted: ['lost', 'List unavailable', "The module isn't installed, or you aren't a member of that server.", () => [h('a', { className: 'button', href: '#servers' }, 'Your Servers')]],
  closed: ['lost', 'Page unavailable', "The module isn't installed, the entry is gone, or you don't have access to it.", () => [h('a', { className: 'button', href: '#servers' }, 'Your Servers')]],
  missing: ['lost', 'Page not found', 'It may have been removed, or the link is incorrect.', (_, error, home) => [h('a', { className: 'button', href: home }, home === '#servers' ? 'Your Servers' : 'Overview'), h('button', { type: 'button', className: 'button plain', onclick: () => history.back() }, icon('back'), 'Go Back')]],
  error: ['stuck', "The bot isn't responding", 'It may be restarting, which takes about a minute. Your settings are safe.', (box, error) => {
    const again = h('button', { type: 'button', className: 'button', onclick: () => {
      again.disabled = true;
      again.lastChild.textContent = 'Trying…';
      box.classList.add('trying');
      // Long enough to see that something happens.
      setTimeout(retry, 500);
    } }, icon('refresh'), h('span', {}, 'Try Again'));
    return [again, h('button', { type: 'button', className: 'button plain', onclick: () => navigator.clipboard.writeText(`${codeOf(error)}, /api/${error?.path ?? ''}, ${new Date().toISOString()}`).then(() => say('Details Copied')) }, icon('copy'), 'Copy Details')];
  }],
};
const codeOf = (error) => (error?.status ? `${error.status}, ${error.message}` : error?.status === 0 ? 'No Connection' : String(error?.message ?? 'Unknown'));
/** error: what api() threw. home: where the first button leads. */
export function problemPage(kind, { error, home = '#servers' } = {}) {
  const [mood, name, text, buttons] = PROBLEMS[kind];
  const box = h('div', { className: 'login-box' });
  // Too many requests, or a page that is gone: the bot does answer then.
  const isSaid = kind === 'error' && error?.status === 429;
  const says = isSaid ? 'Loading' : name;
  box.append(h('span', { className: 'bite-face' }, face(mood)), title(says), h('p', { className: 'soft' }, isSaid ? error.message : text), ...(kind === 'error' ? [h('code', { className: 'error-code' }, codeOf(error))] : []), h('div', { className: 'actions' }, buttons(box, error, home)));
  requestAnimationFrame(() => skin(box, (w, tall) => bitten(w, tall, { r: 38, corner: 'left', radius: 10 })));
  return page(says, 'login problem', h('header', { className: 'landing-top' }, wordmark('#')), box);
}
