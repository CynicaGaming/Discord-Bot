// The Logs page: what the bot and the people who run it did.

import { api, h, say } from './lib.js';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** By the number they are stored as. */
const LEVELS = { 1: 'Information', 2: 'Warning', 3: 'Error', 4: 'Fatal' };

export function drawLogs(server) {
  const names = Object.fromEntries(server.modules.map((m) => [m.id, m.name]));
  const body = h('tbody', {});
  const empty = h('p', { hidden: true });
  const more = h('button', { type: 'button', className: 'button plain', hidden: true, onclick: () => load(last) }, 'Load More');
  const search = h('input', { type: 'search', placeholder: 'Search Logs', 'aria-label': 'Search Logs', oninput: () => { clearTimeout(timer); timer = setTimeout(load, 300); } });
  const feature = h('select', { 'aria-label': 'Feature', onchange: () => load() }, h('option', { value: '' }, 'Every Feature'), server.modules.map((m) => h('option', { value: m.id }, m.name)));
  const level = h('select', { 'aria-label': 'Level', onchange: () => load() }, h('option', { value: 0 }, 'Every Level'), Object.entries(LEVELS).map(([value, name]) => h('option', { value }, name)));
  const sort = h('select', { 'aria-label': 'Sort', onchange: () => load() }, h('option', { value: 'time' }, 'Newest First'), h('option', { value: 'severity' }, 'Most Serious First'));
  let timer;
  let last;
  let run = 0;

  /** Starts over, or goes on after an entry. */
  async function load(after) {
    const current = ++run;
    try {
      const page = await api(`servers/${server.id}/log?${new URLSearchParams({ module: feature.value, q: search.value, level: level.value, sort: sort.value, after: after ?? 0 })}`);
      // Only the newest search counts.
      if (current !== run) return;
      const rows = page.entries.map(draw);
      if (after) body.append(...rows);
      else body.replaceChildren(...rows);
      last = page.entries.at(-1)?.id;
      more.hidden = !page.more;
      table.hidden = !body.firstChild;
      empty.hidden = !table.hidden;
      empty.textContent = search.value || feature.value || level.value !== '0' ? 'Nothing matches.' : 'Nothing has happened yet.';
    } catch (error) {
      say(error.message, true);
    }
  }

  const draw = ({ at, level, moduleId, title, action, userId, userName, channel }) =>
    h(
      'tr',
      {},
      h('td', { className: 'at' }, h('time', { dateTime: new Date(at).toISOString() }, when.format(at))),
      h('td', {}, h('span', { className: `level level-${level}` }, LEVELS[level])),
      h('td', { 'data-label': 'Feature' }, names[moduleId] ?? moduleId),
      h('td', { className: 'what' }, h('strong', {}, title), action && h('span', {}, action)),
      h('td', { 'data-label': 'Member' }, userId && h('span', { title: userId }, userName)),
      h('td', { 'data-label': 'Channel' }, channel && `#${channel}`),
    );

  const table = h(
    'table',
    { className: 'logs', hidden: true },
    h('thead', {}, h('tr', {}, ['Time', 'Level', 'Feature', 'What Happened', 'Member', 'Channel'].map((name) => h('th', { scope: 'col' }, name)))),
    body,
  );
  load();
  return h(
    'main',
    { className: 'wide' },
    h('div', { className: 'title' }, h('div', {}, h('h1', {}, 'Logs'), h('p', {}, 'What the bot did and who changed its settings, for the last 90 days. Only administrators can see this.'))),
    h('div', { className: 'log-tools' }, search, level, feature, sort, h('button', { type: 'button', className: 'button plain', onclick: () => load() }, 'Refresh')),
    table,
    empty,
    more,
  );
}
