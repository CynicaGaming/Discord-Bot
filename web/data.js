// Everything that comes from the bot: who is logged in, their servers, and the one that is open.

/** The bot's name and its modules. There before anything is drawn. */
export let brand;
/** Who is logged in, which servers they can open, and the pages of their profile: { user, guilds, pages }. */
export let me = null;
/** The open server, with its modules, roles and channels. */
export let server = null;
/** The modules of the open server. The dashboard's own settings are apart, and only administrators have them. */
export let features = [];
export let settingsPage;

export async function api(path, method = 'GET', body, signal) {
  const isFile = body instanceof Blob;
  const response = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': isFile ? body.type : 'application/json' } : {}, body: isFile ? body : body && JSON.stringify(body), signal }).catch(() => {
    throw Object.assign(new Error("The bot isn't responding. Try again in a minute."), { status: 0, path });
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({ error: `The request failed (${response.status}). Try again.` }));
  if (response.ok) return data;
  // Told once, and not to someone who just logged out or never was logged in.
  if (response.status === 401 && me) (me = null), dispatchEvent(new Event('loggedout'));
  throw Object.assign(new Error(data.error), { status: response.status, path, wait: data.wait });
}
/** The same for the open server. */
export const ask = (path, ...rest) => api(`servers/${server.id}/${path}`, ...rest);

export const loadBrand = async () => (brand = await api('brand'));
export const loadMe = async () => (me = await api('me'));
export const forgetMe = () => (me = server = null);
export async function openServer(id) {
  const found = id && (await api(`servers/${id}`));
  server = found || null;
  // A page of the profile has the id of a module, but an icon of its own.
  if (isProfile()) for (const m of server.modules) m.sign = `me-${m.id}`;
  features = server?.modules.filter((m) => !m.alwaysOn) ?? [];
  settingsPage = server?.modules.find((m) => m.id === 'dashboard');
  return server;
}

/** Whether someone's own profile is open. The bot calls it the server "me", with a module for each page. */
export const isProfile = () => server?.id === 'me';
/** Only administrators may read the logs and change who has access. */
export const isAdmin = () => !!settingsPage;
export const byId = (id) => server?.modules.find((m) => m.id === id);
/** Also for modules that this person can't open, or that are gone. */
export const moduleOf = (id) => byId(id) ?? brand.modules.find((m) => m.id === id) ?? { id, name: { dashboard: 'Dashboard', bot: 'Customize Bot' }[id] ?? id };
export const link = (path = '') => `#${server.id}${path && `/${path}`}`;
export const nameOf = (m) => (m.id === 'dashboard' ? 'Settings' : m.name);

/** What a module is, and which commands it adds, for where people decide about it. Its own page lists them all. */
export function summary({ description, commands }) {
  const names = [...new Set(commands.map((c) => c.name.split(' ')[0]).filter((name) => name[0] === '/'))];
  if (!names.length) return description;
  const [last, ...rest] = [...(names.length > 3 ? [...names.slice(0, 3), 'more'] : names)].reverse();
  return `${description} Adds ${rest.length ? `${rest.reverse().join(', ')} and ${last}` : last}.`;
}

const GROUPS = [
  ['Server Management', ['welcome', 'autorole', 'reactionroles', 'tickets', 'tempvoice', 'stats']],
  ['Moderation and Safety', ['moderation', 'automod', 'protection', 'honeypot', 'autopurge', 'activity']],
  ['Engagement', ['levels', 'quotes', 'suggestions', 'lfg', 'birthdays', 'starboard']],
  ['Utilities', ['commands', 'alerts', 'afk', 'roll']],
];
/** Modules by what they are for: [[name, modules]]. One that isn't in a group yet comes last. */
export function groupsOf(list) {
  const known = GROUPS.flatMap(([, ids]) => ids);
  return [...GROUPS.map(([name, ids]) => [name, ids.map((id) => list.find((m) => m.id === id)).filter(Boolean)]), ['Other', list.filter((m) => !known.includes(m.id))]].filter(([, items]) => items.length);
}

const cdn = (kind, id, hash) => `https://cdn.discordapp.com/${kind}/${id}/${hash}.png?size=128`;
export const iconOf = ({ id, icon }) => icon && cdn('icons', id, icon);
export const pictureOf = ({ id, avatar }) => avatar && cdn('avatars', id, avatar);

const emptyValue = (field) => ('default' in field ? field.default : ['roles', 'channels', 'members', 'list', 'curve'].includes(field.type) ? [] : null);
export const newItem = (fields) => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, structuredClone(emptyValue(field))]));

// ---------- Emoji ----------

const TONES = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'];
/** The skin tone that new picks get: 0 for none, or a position in TONES counted from 1. The same everywhere. */
let tone = 0;
let standard;
/** The server's own first, then the standard ones Discord has. emoji.json is made from emojibase-data. */
export async function loadEmoji() {
  standard ??= fetch('/emoji.json').then((r) => r.json()).then((groups) => groups.flatMap(([group, list]) => list.map(([value, label, tags, tones]) => ({ value, label: label[0].toUpperCase() + label.slice(1), tags, tones, group }))));
  const own = server.emojis.map(({ value, name }) => ({ value, emoji: value, label: name, tags: '', group: 'This Server' }));
  const toned = (o) => (tone && o.tones ? { ...o, value: o.tones[tone - 1], label: `${o.label}, ${TONES[tone - 1]} skin tone` } : o);
  return [...own, ...(await standard).map(toned).map((o) => ({ ...o, emoji: o.value }))];
}
/** Goes on to the next skin tone and says which emoji shows it. */
export const nextTone = () => ((tone = (tone + 1) % 6), toneNow());
export const toneNow = () => ({ sign: ['👋', '👋🏻', '👋🏼', '👋🏽', '👋🏾', '👋🏿'][tone], name: tone ? TONES[tone - 1] : 'usual' });
