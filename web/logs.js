// The Logs page: what the bot and the people who run it did.

import { key } from './key.js';
import { api, h, say } from './lib.js';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** By the number they are stored as. */
const LEVELS = { 1: 'Information', 2: 'Warning', 3: 'Error', 4: 'Fatal' };

/** Column, the way it's sorted at first, and what both ways are called where there are no headings. */
const COLUMNS = [
  { name: 'Time', sort: 'time', first: 'desc', asc: 'Oldest First', desc: 'Newest First' },
  { name: 'Level', sort: 'level', first: 'desc', asc: 'Least Serious First', desc: 'Most Serious First' },
  { name: 'Module', sort: 'module', first: 'asc', asc: 'Module, A To Z', desc: 'Module, Z To A' },
  { name: 'Event' },
  { name: 'Member', sort: 'member', first: 'asc', asc: 'Member, A To Z', desc: 'Member, Z To A' },
  { name: 'Channel', sort: 'channel', first: 'asc', asc: 'Channel, A To Z', desc: 'Channel, Z To A' },
];

/** What someone wrote. An edit is shown as two texts, and a long text opens when clicked. */
const quote = (text) => {
  const [, before, after] = /^Before:\n([^]*)\n\nAfter:\n([^]*)$/.exec(text) ?? [];
  if (after !== undefined && text.length <= 600) return h('dl', {}, h('div', {}, h('dt', {}, 'Before'), h('dd', {}, before)), h('div', {}, h('dt', {}, 'After'), h('dd', {}, after)));
  return text.length <= 240 && text.split('\n').length <= 4
    ? h('blockquote', {}, text)
    : h('details', {}, h('summary', {}, `${text.replaceAll('\n', ' ').slice(0, 120)}…`), h('blockquote', {}, text));
};

export function drawLogs(server) {
  const modules = Object.fromEntries(server.modules.map((m) => [m.id, m]));
  const days = server.modules.find((m) => m.alwaysOn).settings.logDays;
  const body = h('tbody', {});
  const empty = h('p', { hidden: true });
  const more = h('button', { type: 'button', className: 'button plain', hidden: true, onclick: () => load(true) }, 'Load More');
  const search = h('input', { type: 'search', placeholder: 'Search Logs', 'aria-label': 'Search Logs', oninput: () => { clearTimeout(timer); timer = setTimeout(() => load(), 300); } });
  const module = h('select', { 'aria-label': 'Module', onchange: () => load() }, h('option', { value: '' }, 'Every Module'), server.modules.map((m) => h('option', { value: m.id }, m.name)));
  const level = h('select', { 'aria-label': 'Level', onchange: () => load() }, h('option', { value: 0 }, 'Every Level'), Object.entries(LEVELS).map(([value, name]) => h('option', { value }, name)));
  // Holds the order. Only phones show it, since the headings do the same.
  const sort = h(
    'select',
    { className: 'sort', 'aria-label': 'Sort', onchange: () => load() },
    COLUMNS.filter((c) => c.sort).flatMap((c) => [c.first, c.first === 'asc' ? 'desc' : 'asc'].map((order) => h('option', { value: `${c.sort} ${order}` }, c[order]))),
  );
  let timer;
  let upTo;
  let run = 0;

  /** Starts over, or adds the next page. */
  async function load(next = false) {
    const current = ++run;
    const [by, order] = sort.value.split(' ');
    for (const head of heads) head.setAttribute('aria-sort', head.dataset.sort === by ? { asc: 'ascending', desc: 'descending' }[order] : 'none');
    try {
      const page = await api(`servers/${server.id}/log?${new URLSearchParams({ module: module.value, q: search.value, level: level.value, sort: by, order, ...(next && { skip: body.children.length, upto: upTo }) })}`);
      // Only the newest search counts.
      if (current !== run) return;
      const rows = page.entries.map(draw);
      if (next) body.append(...rows);
      else body.replaceChildren(...rows);
      upTo = page.upTo;
      more.hidden = !page.more;
      table.hidden = !body.firstChild;
      empty.hidden = !table.hidden;
      empty.textContent = search.value || module.value || level.value !== '0' ? 'Nothing matches.' : 'Nothing has happened yet.';
    } catch (error) {
      say(error.message, true);
    }
  }

  const draw = ({ at, level, moduleId, title, action, userId, userName, channel, text }) =>
    h(
      'tr',
      {},
      h('td', { className: 'at' }, h('time', { dateTime: new Date(at).toISOString() }, when.format(at))),
      h('td', {}, h('span', { className: `level level-${level}` }, LEVELS[level])),
      h('td', {}, h('span', { className: 'from' }, key(modules[moduleId] ?? { name: moduleId }, { className: 'mini' }), modules[moduleId]?.name ?? moduleId)),
      h('td', { className: 'what' }, h('strong', {}, title), action && h('span', {}, action), text && quote(text)),
      h('td', { 'data-label': 'Member' }, userId && h('span', { title: userId }, userName)),
      h('td', { 'data-label': 'Channel' }, channel && `#${channel}`),
    );

  const heads = [];
  /** Clicking sorts by the column, clicking again turns it around. */
  const heading = (c) =>
    h('th', { scope: 'col', 'data-sort': c.sort }, h('button', {
      type: 'button',
      onclick: () => {
        const [by, order] = sort.value.split(' ');
        sort.value = `${c.sort} ${by !== c.sort ? c.first : order === 'asc' ? 'desc' : 'asc'}`;
        load();
      },
    }, c.name));
  const table = h(
    'table',
    { className: 'logs', hidden: true },
    h('thead', {}, h('tr', {}, COLUMNS.map((c) => (c.sort ? heads[heads.push(heading(c)) - 1] : h('th', { scope: 'col' }, c.name))))),
    body,
  );
  load();
  return h(
    'main',
    { className: 'wide' },
    h('div', { className: 'title' }, h('div', {}, h('h1', {}, 'Logs'), h('p', {}, `What the bot did and who changed its settings, for the last ${days === 1 ? 'day' : `${days} days`}. Only administrators can see this.`))),
    h('div', { className: 'log-tools' }, search, level, module, sort, h('button', { type: 'button', className: 'button plain', onclick: () => load() }, 'Refresh')),
    table,
    empty,
    more,
  );
}
