// The log: search and filters that say what they are set to, and a table everyone can arrange for themselves.
import { ask, link, moduleOf, nameOf, server, settingsPage } from './data.js';
import { clamp, h, mine, own, rectOf, view, words } from './dom.js';
import { icon } from './icons.js';
import { enter, exit, stagger } from './motion.js';
import { page, title } from './pages.js';
import { sortable } from './sort.js';
import { since } from './time.js';
import { chip, contextMenu, openMenu, openPop, openSheet, say, toggle } from './ui.js';
import { virtual } from './virtual.js';

const LEVELS = [null, ['Information', 'info'], ['Warning', 'warning'], ['Error', 'error'], ['Fatal', 'fatal']];
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
const TAKE = 60;
const DAYS = [[0, 'Any Time'], [1, 'Last 24 Hours'], [7, 'Last 7 Days'], [30, 'Last 30 Days']];
/** Names of the members that were seen here. They are filtered by id, since two can have the same name. */
const people = new Map();
// Every column but the event has a width of its own. The event takes what is left.
const COLUMNS = { time: ['Time', 112, false], level: ['Level', 132, false], event: ['Event'], member: ['Member', 150, true], channel: ['Channel', 156, true] };
const usual = () => ({ order: Object.keys(COLUMNS), off: [], widths: {}, dense: false });

export function logsPage() {
  const set = { ...usual(), ...mine.get('logs', {}) };
  const keepSet = () => mine.set('logs', set);
  const query = { search: '', levels: [], modules: [], users: [], days: 0, sort: 'time', ascending: false, ...mine.get('logs-once', {}) };
  mine.set('logs-once', {});
  let entries = [];
  let upTo = 0;
  let run = 0;
  let asked = new Set();
  let stop = new AbortController();
  let open = null;
  let list;
  let cols = [];
  let narrow = null;
  let slim = false;

  const status = h('p', { className: 'soft', role: 'status' }, 'Loading…');
  const scroller = h('div', { className: 'table-body', tabIndex: 0, role: 'rowgroup', 'aria-label': 'Entries' });
  const head = h('div', { className: 'table-head', role: 'row' });
  const empty = h('div', { className: 'empty', hidden: true });
  function showEmpty(sign, name, text, button, run) {
    empty.replaceChildren(icon(sign), h('strong', {}, name), h('p', { className: 'soft' }, text), h('button', { type: 'button', className: 'button plain small', onclick: () => run() }, button));
    empty.hidden = false;
  }
  const table = h('div', { className: 'table', role: 'table', 'aria-label': 'Logs' }, head, scroller, empty);
  const detail = h('aside', { className: 'panel detail', hidden: true });
  const size = () => (narrow ? 92 : set.dense ? 44 : 64);

  // ---------- Columns ----------
  const widthOf = (id) => (slim && id === 'level' ? 48 : slim ? Math.min(set.widths[id] ?? 999, COLUMNS[id][1]) : set.widths[id] ?? COLUMNS[id][1]);
  /** Which columns fit, and how wide they are. What doesn't fit moves into the event. */
  function lay() {
    const room = table.clientWidth - 40;
    if (room < 0) return;
    const was = `${narrow}${slim}`;
    slim = false;
    narrow = room < 560;
    const fits = set.order.filter((id) => id === 'event' || !set.off.includes(id));
    const left = () => room - fits.reduce((sum, id) => sum + (id === 'event' ? 0 : widthOf(id)), 0) - (fits.length - 1) * 16;
    // Little room: the level is only its sign, and no column is wider than usual, before any has to go.
    slim = !narrow && left() < 300;
    for (const id of ['channel', 'level', 'member', 'time']) if (left() < 200 && fits.includes(id)) fits.splice(fits.indexOf(id), 1);
    const isNew = fits.join() !== cols.join() || `${narrow}${slim}` !== was;
    cols = fits;
    table.style.setProperty('--cols', cols.map((id) => (id === 'event' ? 'minmax(0, 1fr)' : `${widthOf(id)}px`)).join(' '));
    table.classList.toggle('narrow', narrow);
    table.classList.toggle('slim', slim);
    table.classList.toggle('dense', set.dense);
    if (!isNew) return;
    drawHead();
    list?.reset({ size: size() });
  }
  function drawHead() {
    const at = cols.indexOf('event');
    head.replaceChildren(...cols.map((id, i) => {
      const [name, , first] = COLUMNS[id];
      const isSorted = id === query.sort;
      return h('div', { role: 'columnheader', className: `c-${id}`, 'aria-sort': id === 'event' ? null : isSorted ? (query.ascending ? 'ascending' : 'descending') : 'none', oncontextmenu: (e) => contextMenu(e, name, [
        id !== 'event' && { label: 'Sort Ascending', icon: 'up', run: () => sortBy(id, true) }, id !== 'event' && { label: 'Sort Descending', icon: 'down', run: () => sortBy(id, false) },
        id !== 'event' && { label: `Hide ${name}`, icon: 'hide', group: 'Column', run: () => (set.off.push(id), keepSet(), lay()) },
        { label: 'Reset Column Widths', icon: 'columns', group: 'Column', run: () => ((set.widths = {}), keepSet(), lay()) }]) },
      id === 'event' ? h('span', {}, name) : h('button', { type: 'button', onclick: () => sortBy(id, isSorted ? !query.ascending : first) }, name, icon('down')),
      id !== 'event' && resizer(id, name, i < at ? 1 : -1));
    }));
  }
  /** The edge of a column. It is dragged, moved with the arrow keys, and goes back with a double click. */
  function resizer(id, name, side) {
    const to = (w) => ((set.widths[id] = Math.round(clamp(w, 76, 340))), lay());
    const edge = h('i', { className: `edge ${side > 0 ? 'after' : 'before'}`, role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': `Width of ${name}`, 'aria-valuenow': widthOf(id), 'data-tip': 'Drag to Resize', ondblclick: () => (delete set.widths[id], keepSet(), lay()), onkeydown: (e) => {
      const by = { ArrowLeft: -12, ArrowRight: 12 }[e.key];
      if (by) (e.preventDefault(), to(widthOf(id) + by * side), keepSet());
    }, onpointerdown: (e) => {
      const [x, from] = [e.clientX, widthOf(id)];
      edge.setPointerCapture(e.pointerId);
      edge.onpointermove = (move) => to(from + own(move.clientX - x) * side);
      edge.onlostpointercapture = () => ((edge.onpointermove = null), keepSet());
    } });
    return edge;
  }
  function openColumns(anchor) {
    const rows = h('div', { className: 'column-rows' });
    const draw = () => rows.replaceChildren(...set.order.map((id) => h('div', { className: 'entry' }, h('button', { type: 'button', className: 'grip', 'aria-label': `Move ${COLUMNS[id][0]}. Use the up and down arrow keys.` }, icon('grip')), h('span', { className: 'entry-link' }, COLUMNS[id][0]), id === 'event' ? h('small', {}, 'Always shown') : toggle({ checked: !set.off.includes(id), label: `Show ${COLUMNS[id][0]}`, onchange: (on) => ((set.off = on ? set.off.filter((o) => o !== id) : [...set.off, id]), keepSet(), lay()) }))));
    draw();
    sortable(rows, { move: (from, to) => (set.order.splice(to, 0, ...set.order.splice(from, 1)), keepSet(), draw(), lay()) });
    openPop({ anchor, title: 'Columns', width: 290, content: h('div', { className: 'columns' }, h('p', { className: 'help' }, 'Only affects your view.'), rows, h('label', { className: 'row inline tappable' }, h('span', { className: 'label' }, 'Compact Rows'), toggle({ checked: set.dense, label: 'Compact Rows', onchange: (on) => ((set.dense = on), keepSet(), lay(), list.reset({ size: size() }), stagger(list.rows(), { y: on ? 14 : -14, kind: 'soft' })) })), h('button', { type: 'button', className: 'button plain small wide', onclick: () => (Object.assign(set, usual()), keepSet(), draw(), lay(), list.reset({ size: size() })) }, 'Reset to Default')) });
  }

  // ---------- Rows ----------
  const level = (n) => h('span', { className: `level level-${n}`, 'data-tip': narrow || slim ? LEVELS[n][0] : null }, icon(LEVELS[n][1]), h('span', {}, LEVELS[n][0]));
  const CELL = {
    time: (e) => h('time', { dateTime: new Date(e.at).toISOString(), 'data-tip': when.format(e.at) }, since(e.at)),
    level: (e) => level(e.level),
    event: (e) => {
      const more = [nameOf(moduleOf(e.moduleId)), e.action, !cols.includes('member') && !narrow && e.userName, !cols.includes('channel') && e.channel && `#${e.channel}`].filter(Boolean).join(' · ');
      return [chip(moduleOf(e.moduleId), 'mini', true), h('div', {}, h('strong', {}, e.title), h('small', { 'data-clip': '' }, words(more)))];
    },
    member: (e) => h('span', { 'data-clip': '' }, e.userName ?? ''),
    channel: (e) => e.channel && h('span', { 'data-clip': '' }, `#${e.channel}`),
  };
  const add = (key, value) => (query[key].includes(value) || query[key].push(value), start());
  function draw(i) {
    const e = entries[i];
    const shown = narrow ? ['event', 'level', 'member', 'time'] : cols;
    if (!e) return h('div', { className: 'log ghost', role: 'row', 'aria-hidden': 'true' }, shown.map((id) => h('div', { className: `c-${id}` }, id === 'event' && h('span', { className: 'bone round' }), h('span', { className: 'bone' }))));
    const m = moduleOf(e.moduleId);
    return h('div', { className: `log${open === e ? ' open' : ''}`, role: 'row', 'aria-rowindex': i + 2, tabIndex: 0, onclick: () => look(i), oncontextmenu: (k) => contextMenu(k, e.title, [
      { label: 'Show Details', icon: 'eye', run: () => look(i) },
      { label: 'Copy as Text', icon: 'copy', run: () => navigator.clipboard.writeText([when.format(e.at), LEVELS[e.level][0], nameOf(m), e.title, e.action, e.userName, e.channel && `#${e.channel}`].filter(Boolean).join(' | ')).then(() => say('Entry Copied')) },
      { label: `Only ${nameOf(m)}`, icon: 'filter', group: 'Filter', run: () => add('modules', m.id) },
      e.userId && { label: `Only ${e.userName}`, icon: 'user', group: 'Filter', run: () => add('users', e.userId) },
      { label: `Only ${LEVELS[e.level][0]}`, icon: LEVELS[e.level][1], group: 'Filter', run: () => add('levels', e.level) },
      m.fields && { label: `Open ${nameOf(m)}`, icon: 'next', group: 'Module', run: () => (location.hash = link(m.id)) }]), onkeydown: (k) => {
      if (k.key === 'Enter') return look(i);
      const by = { ArrowDown: 1, ArrowUp: -1 }[k.key];
      if (!by || !entries[i + by]) return;
      k.preventDefault();
      list.reveal(i + by);
      list.row(i + by)?.focus({ preventScroll: true });
      if (open && innerWidth >= 1100) look(i + by);
    } }, shown.map((id) => h('div', { className: `c-${id}`, role: 'cell' }, CELL[id](e))));
  }
  function describe(e) {
    const [, before, after] = /^Before:\n([^]*)\n\nAfter:\n([^]*)$/.exec(e.text ?? '') ?? [];
    const line = (name, value) => value && h('div', {}, h('dt', {}, name), h('dd', {}, value));
    return h('div', { className: 'facts' }, h('div', { className: 'facts-head' }, chip(moduleOf(e.moduleId), '', true), h('div', {}, h('strong', {}, e.title), h('small', {}, nameOf(moduleOf(e.moduleId))))),
      after && h('div', { className: 'change' }, h('del', {}, before), h('ins', {}, after)),
      h('dl', {}, line('Level', level(e.level)), line('Time', when.format(e.at)), line('Member', e.userName), line('Channel', e.channel && `#${e.channel}`), line('Action', e.action && words(e.action)), !after && line('Message', e.text)),
      moduleOf(e.moduleId).fields && h('a', { className: 'button plain wide', href: link(e.moduleId) }, `Open ${nameOf(moduleOf(e.moduleId))}`));
  }
  /** What there is to know about an entry: beside the table where there is room, over it where there isn't. */
  function look(i) {
    const e = entries[i];
    if (!e) return;
    const was = open;
    open = e;
    list.row(entries.indexOf(was))?.classList.remove('open');
    list.row(i)?.classList.add('open');
    if (innerWidth < 1100) return void openSheet({ title: 'Entry', content: describe(e), onclose: () => ((open = null), list.row(i)?.classList.remove('open')) });
    const isNew = detail.hidden;
    detail.hidden = false;
    detail.replaceChildren(h('div', { className: 'section-head' }, h('h2', {}, 'Entry'), h('button', { type: 'button', className: 'icon-button', 'aria-label': 'Close', onclick: shut }, icon('close'))), describe(e));
    if (isNew) enter(detail, { x: 80 });
    else enter(detail.lastChild, { y: entries.indexOf(was) < i ? 20 : -20, kind: 'soft' });
  }
  function shut() {
    list.row(entries.indexOf(open))?.classList.remove('open');
    open = null;
    exit(detail, { x: 60 }).then(() => {
      detail.hidden = true;
      detail.inert = false;
      for (const a of detail.getAnimations()) a.cancel();
    });
  }

  // ---------- Loading ----------
  async function load(skip) {
    if (asked.has(skip)) return;
    asked.add(skip);
    const id = run;
    const { search, levels, modules, users, days, sort, ascending } = query;
    // Later pages are read as of the first one, so that new entries don't push others to a place that was already read.
    const wanted = { q: search, level: levels, module: modules, member: users, days, sort, order: ascending ? 'asc' : 'desc', skip, take: TAKE, upto: skip ? upTo : 0 };
    const found = await ask(`log?${new URLSearchParams(Object.entries(wanted).filter(([, v]) => String(v) && v !== 0))}`, 'GET', undefined, stop.signal).catch((error) => error);
    if (id !== run) return;
    // The gray rows stay, and fill in once there is room for another request.
    if (found.status === 429) {
      status.textContent = `${found.message.split('.')[0]}. Continuing in ${found.wait} seconds.`;
      return void setTimeout(() => id === run && (asked.delete(skip), load(skip)), found.wait * 1000);
    }
    if (found instanceof Error) {
      asked.delete(skip);
      if (skip) return void say('Some Entries Failed to Load', { detail: found.message, bad: true });
      status.textContent = '';
      scroller.hidden = true;
      return showEmpty('warning', 'Failed to load the logs', found.message, 'Try Again', start);
    }
    for (const e of found.entries) if (e.userId) people.set(e.userId, e.userName);
    if (skip === 0) {
      entries = Array(found.total);
      upTo = found.upTo;
      const { logDays } = settingsPage.settings;
      status.textContent = `${found.total.toLocaleString()} ${found.total === 1 ? 'entry' : 'entries'}${query.days ? ` in the ${DAYS.find(([d]) => d === query.days)[1].toLowerCase()}` : ''}. Kept for ${logDays} ${logDays === 1 ? 'day' : 'days'}.`;
      const isFiltered = !!(query.search || query.levels.length || query.modules.length || query.users.length || query.days);
      if (found.total) empty.hidden = true;
      else if (isFiltered) showEmpty('search', 'No results', 'Remove a filter or extend the time range.', 'Clear Filters', clear);
      else showEmpty('logs', 'No log entries yet', 'Bot activity and website changes appear here.', 'Refresh', start);
      scroller.hidden = !found.total;
    }
    found.entries.forEach((e, i) => (entries[skip + i] = e));
    if (skip === 0) {
      list.reset({ count: found.total, size: size() });
      stagger(list.rows(), { y: 18, kind: 'soft' });
    } else for (const row of list.refresh(skip, skip + TAKE - 1)) enter(row, { kind: 'soft' });
  }
  function start() {
    run++;
    // The bot doesn't finish a search that nobody waits for.
    stop.abort();
    stop = new AbortController();
    status.textContent = query.search ? 'Searching…' : 'Loading…';
    asked = new Set();
    entries = [];
    scroller.hidden = false;
    empty.hidden = true;
    scroller.scrollTop = 0;
    list.reset({ count: 14, size: size() });
    drawHead();
    drawChips();
    load(0);
  }
  const sortBy = (sort, ascending) => (Object.assign(query, { sort, ascending }), start());

  // ---------- Search and filters ----------
  const chips = h('div', { className: 'chips' });
  const NAMES = { levels: (v) => LEVELS[v][0], modules: (v) => nameOf(moduleOf(v)), users: (v) => people.get(v) ?? v };
  function drawChips() {
    const had = new Set([...chips.children].map((c) => c.dataset.id));
    const active = Object.keys(NAMES).flatMap((key) => query[key].map((v) => [key, v]));
    chips.replaceChildren(...active.map(([key, v]) => {
      const token = h('span', { className: 'token', 'data-id': `${key}${v}` }, key === 'modules' ? chip(moduleOf(v), 'mini', true) : icon(key === 'levels' ? LEVELS[v][1] : 'user'), h('span', {}, NAMES[key](v)), h('button', { type: 'button', 'aria-label': `Remove ${NAMES[key](v)}`, onclick: () => exit(token, { scale: 0.7 }).then(() => ((query[key] = query[key].filter((o) => o !== v)), start())) }, icon('close')));
      if (!had.has(token.dataset.id)) enter(token, { x: -12, scale: 0.8, kind: 'pop' });
      return token;
    }), ...(active.length > 1 ? [h('button', { type: 'button', className: 'text-button', 'data-id': 'clear', onclick: () => clear() }, 'Clear All')] : []));
    chips.hidden = !active.length;
    for (const button of [byLevel, byModule, byTime]) button.show();
  }
  const filter = (name, key, options, multiple = true) => {
    const button = h('button', { type: 'button', className: 'filter', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: button, title: name, options, multiple, selected: [query[key]].flat(), onpick: (v) => ((query[key] = v), start()) }) });
    button.show = () => {
      const on = multiple ? query[key].length : query[key] !== 0;
      button.classList.toggle('set', !!on);
      button.replaceChildren(multiple ? name : options.find((o) => o.value === query[key]).label, ...(multiple && on ? [h('b', {}, on)] : []), icon('down'));
    };
    return button;
  };
  const byLevel = filter('Level', 'levels', LEVELS.slice(1).map(([label, i], n) => ({ value: n + 1, label, icon: i })));
  const byModule = filter('Module', 'modules', server.modules.map((m) => ({ value: m.id, label: nameOf(m), mark: () => chip(m, 'mini', true) })));
  const byTime = filter('Time', 'days', DAYS.filter(([d]) => d <= settingsPage.settings.logDays).map(([value, label]) => ({ value, label, icon: 'clock' })), false);
  const SORTS = [['time', false, 'Newest First'], ['time', true, 'Oldest First'], ['level', false, 'Most Serious First'], ['member', true, 'Member, A to Z'], ['module', true, 'Module, A to Z'], ['channel', true, 'Channel, A to Z']];
  const order = h('button', { type: 'button', className: 'filter sort', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: order, title: 'Sort', options: SORTS.map(([, , label], i) => ({ value: i, label })), selected: [SORTS.findIndex(([s, a]) => s === query.sort && a === query.ascending)], onpick: (i) => sortBy(SORTS[i][0], SORTS[i][1]) }) }, 'Sort', icon('down'));

  // Typing also offers what could be meant: a module, a level or a member.
  const hints = h('div', { className: 'suggest', role: 'listbox', id: 'log-hints', popover: 'manual', 'aria-label': 'Filters' });
  const known = [...server.modules.map((m) => ({ key: 'modules', value: m.id, label: nameOf(m), kind: 'Module', mark: () => chip(m, 'mini', true) })), ...LEVELS.slice(1).map(([label, i], n) => ({ key: 'levels', value: n + 1, label, kind: 'Level', mark: () => icon(i) }))];
  /** Members come from the log itself, so people who left can be found too. */
  let seen = [];
  async function askPeople(text) {
    const found = text ? await ask(`log/people?${new URLSearchParams({ q: text })}`).catch(() => []) : [];
    if (text !== input.value.trim() || document.activeElement !== input) return;
    for (const { id, name } of found) people.set(id, name);
    seen = found.map(({ id, name }) => ({ key: 'users', value: id, label: name, kind: 'Member', mark: () => icon('user') }));
    if (seen.length) offer();
  }
  let [offered, lit, timer] = [[], -1, 0];
  const hideHints = () => (hints.isConnected && hints.matches(':popover-open') && hints.hidePopover(), (offered = []), (lit = -1));
  const light = (i) => (hints.children[lit]?.classList.remove('active'), (lit = i), hints.children[i]?.classList.add('active'));
  function take(o) {
    input.value = query.search = '';
    hideHints();
    add(o.key, o.value);
  }
  function offer() {
    const text = input.value.trim().toLowerCase();
    offered = text ? [...known, ...seen].filter((k) => k.label.toLowerCase().includes(text)).sort((a, b) => b.label.toLowerCase().startsWith(text) - a.label.toLowerCase().startsWith(text)).slice(0, 6) : [];
    lit = -1;
    if (!offered.length) return hideHints();
    hints.replaceChildren(...offered.map((o, i) => h('div', { className: 'option', role: 'option', onpointerdown: (e) => (e.preventDefault(), take(o)), onpointermove: () => lit !== i && light(i) }, o.mark(), h('span', { className: 'option-text' }, h('span', { className: 'option-label' }, o.label)), h('small', {}, `Only this ${o.kind.toLowerCase()}`))));
    const isNew = !hints.matches(':popover-open');
    if (isNew) hints.showPopover();
    const at = rectOf(input);
    const width = Math.max(at.width, 280);
    Object.assign(hints.style, { left: `${Math.max(8, Math.min(at.left, view.width - width - 8))}px`, top: `${at.bottom + 8}px`, width: `${width}px`, maxHeight: `${Math.max(100, view.height - at.bottom - 20)}px` });
    if (isNew) enter(hints, { y: -8, kind: 'soft' });
  }
  const input = h('input', { type: 'search', placeholder: innerWidth < 1100 ? 'Member, module or level' : 'Search or filter logs', 'aria-label': 'Search Logs', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'log-hints', autocomplete: 'off', oninput: () => (offer(), clearTimeout(timer), (timer = setTimeout(() => ((query.search = input.value.trim()), start(), askPeople(query.search)), 250))), onblur: () => setTimeout(hideHints, 120), onkeydown: (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (by && offered.length) (e.preventDefault(), light((lit + by + offered.length) % offered.length));
    if (e.key === 'Enter' && offered[lit]) (e.preventDefault(), clearTimeout(timer), take(offered[lit]));
    if (e.key === 'Escape') hideHints();
  } });
  function clear() {
    Object.assign(query, { search: '', levels: [], modules: [], users: [], days: 0 });
    input.value = '';
    start();
  }

  const arrange = h('button', { type: 'button', className: 'icon-button arrange', 'aria-label': 'Columns', 'data-tip': 'Columns', 'aria-haspopup': 'dialog', onclick: () => openColumns(arrange) }, icon('columns'));
  list = virtual(scroller, { count: 14, size: 64, draw, seen: (first, last) => entries.length && [first, last].forEach((i) => load(Math.floor(i / TAKE) * TAKE)) });
  new ResizeObserver(lay).observe(table);
  queueMicrotask(() => (lay(), start()));
  return page('Logs', 'logs-page',
    h('header', { className: 'head', 'data-in': '' }, h('span', { className: 'chip big' }, icon('logs')), h('div', {}, title('Logs'), status)),
    h('div', { className: 'tools', 'data-in': '' }, h('span', { className: 'search-box' }, icon('search'), input, hints), byLevel, byModule, byTime, order, h('span', { className: 'push' }), arrange, h('button', { type: 'button', className: 'icon-button', 'aria-label': 'Refresh', 'data-tip': 'Refresh', onclick: start }, icon('refresh'))),
    chips,
    h('div', { className: 'logs-body', 'data-in': '' }, table, detail));
}
