// The Tickets page: every ticket of a server, what was written in it, and everything as files.
import { api, link, server } from './data.js';
import { h, isPhone } from './dom.js';
import { icon } from './icons.js';
import { format } from './message.js';
import { stagger } from './motion.js';
import { page } from './pages.js';
import { outside, title } from './start.js';
import { openTabs } from './state.js';
import { ask, openMenu, openSheet, say, toggle } from './ui.js';

const STATUS = [['open', 'Open'], ['closed', 'Closed'], ['approved', 'Approved'], ['denied', 'Rejected']];
const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
const DAYS = [[0, 'Any Time'], [7, 'Last 7 Days'], [30, 'Last 30 Days'], [90, 'Last 90 Days'], [365, 'Last Year']];
const FILES = [
  { value: 'as=csv&table=tickets', label: 'Tickets', group: 'CSV' }, { value: 'as=csv&table=answers', label: 'Form Answers', group: 'CSV' }, { value: 'as=csv&table=messages', label: 'Messages', group: 'CSV' },
  { value: 'link', label: 'Google Sheets', group: 'Live Link' },
  { value: 'as=postgres', label: 'PostgreSQL or SQLite', group: 'SQL' }, { value: 'as=mysql', label: 'MySQL or MariaDB', group: 'SQL' }, { value: 'as=sqlserver', label: 'SQL Server', group: 'SQL' },
];
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const badge = (t) => h('span', { className: `badge ${t.decision ?? t.status}` }, STATUS.find(([id]) => id === (t.decision ?? t.status))[1]);
/** As in the names of the channels. */
const numberOf = (t) => `#${String(t.number).padStart(4, '0')}`;

const usual = () => ({ q: '', status: [], type: [], assigned: [], days: 0, order: 'desc' });
/** What the list was set to, by page, so that it is still so after a look at a ticket. */
const kept = new Map();
const paramsOf = (query) => new URLSearchParams(Object.entries(query).filter(([, v]) => v !== 0 && String(v)));

/** Asks the bot, and returns what draws the page. isInside: a ticket within the dashboard. */
export async function openPage(path, isInside) {
  const [, server, module, number] = path.split('/');
  const home = `page/${server}/${module}`;
  if (number) {
    const ticket = await api(path);
    return () => ticketPage(home, ticket, isInside && { server, module });
  }
  const list = await listFor(home, `#${home}`);
  return () => {
    const { status, tools, body } = list();
    return outside('Tickets', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Tickets'), status), tools), h('div', { 'data-in': '' }, body));
  };
}

/** The same list, as the parts of a tab of the module. */
export const tab = async (module) => (await listFor(`page/${server.id}/${module.id}`, `${link(module.id)}/entry`))();

// ---------- The list ----------

/** entries: the address that the number of a ticket comes after. */
async function listFor(home, entries) {
  const query = kept.get(home) ?? usual();
  kept.set(home, query);
  const first = await api(`${home}?${paramsOf(query)}`);
  return () => listOf(home, entries, query, first);
}

function listOf(home, address, query, first) {
  let [shown, run, timer] = [0, 0, 0];
  const status = h('p', { className: 'soft', role: 'status' });
  const rows = h('div', { className: 'ticket-rows' });
  const more = h('button', { type: 'button', className: 'button plain', onclick: () => load(shown) }, 'Show More');
  const cell = (name, label, value) => h('span', { className: `t-${name}` }, value && h('span', { className: 'unseen' }, `${label}: `), value);
  const row = (t) => h('a', { className: 'ticket-row', href: `${address}/${t.number}` },
    h('strong', { className: 't-number' }, numberOf(t)), h('span', { className: 't-type' }, t.type), h('span', { className: 't-member' }, t.member), badge(t),
    cell('priority', 'Priority', PRIORITY[t.priority] ?? t.priority), cell('assigned', 'Assigned To', t.assigned), cell('rating', 'Rating', t.rating && `${t.rating} / 5`),
    h('time', { className: 't-opened', dateTime: new Date(t.openedAt).toISOString() }, day.format(t.openedAt)));
  const isFiltered = () => query.q || query.status.length || query.type.length || query.assigned.length || query.days;

  function draw({ total, entries }, skip) {
    shown = skip + entries.length;
    status.textContent = `${total.toLocaleString()} ${total === 1 ? 'ticket' : 'tickets'} in ${first.server.name}`;
    const fresh = entries.map(row);
    if (skip) rows.append(...fresh);
    else rows.replaceChildren(...(total ? fresh : [h('div', { className: 'empty' }, icon(isFiltered() ? 'search' : 'tickets'), h('strong', {}, isFiltered() ? 'No results' : 'No tickets yet'), isFiltered() && h('button', { type: 'button', className: 'button plain small', onclick: clear }, 'Clear Filters'))]));
    if (skip) stagger(fresh, { y: 16, kind: 'soft' });
    more.hidden = shown >= total;
  }
  async function load(skip = 0) {
    const id = ++run;
    for (const button of filters) button.show();
    try {
      const found = await api(`${home}?${paramsOf({ ...query, skip })}`);
      if (id === run) draw(found, skip);
    } catch (error) {
      if (id === run) say('Failed to Load', { detail: error.message, bad: true });
    }
  }
  function clear() {
    Object.assign(query, usual(), { order: query.order });
    input.value = '';
    load();
  }

  const filter = (name, key, options, multiple = true) => {
    const button = h('button', { type: 'button', className: 'filter', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: button, title: name, options, multiple, selected: [query[key]].flat(), onpick: (v) => ((query[key] = v), load()) }) });
    button.show = () => {
      const count = multiple ? query[key].length : 0;
      button.classList.toggle('set', multiple ? count > 0 : query[key] !== options[0].value);
      button.replaceChildren(h('span', {}, multiple ? name : options.find((o) => o.value === query[key]).label), count ? h('b', {}, count) : '', icon('down'));
    };
    button.show();
    return button;
  };
  const choices = (list) => list.map(([value, label]) => ({ value, label }));
  const filters = [
    filter('Status', 'status', choices(STATUS)),
    filter('Type', 'type', first.types.map(({ id, name }) => ({ value: id, label: name }))),
    filter('Assigned To', 'assigned', [{ value: 'none', label: 'Nobody' }, ...first.people.map(({ id, name }) => ({ value: id, label: name }))]),
    filter('Opened', 'days', choices(DAYS), false),
    filter('Sort', 'order', choices([['desc', 'Newest First'], ['asc', 'Oldest First']]), false),
  ];
  const input = h('input', { type: 'search', placeholder: 'Number, username, type or reason', 'aria-label': 'Search Tickets', value: query.q, oninput: () => ((query.q = input.value.trim()), clearTimeout(timer), (timer = setTimeout(load, 300))) });
  const exporting = first.canExport && h('button', { type: 'button', className: 'button', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: exporting, title: 'Export', options: FILES, search: false, onpick: (v) => {
    if (v === 'link') return openLink(home);
    const wanted = paramsOf(query);
    h('a', { href: `/api/${home}/export?${v}&${wanted}`, download: '' }).click();
  } }) }, 'Export', icon('down'));
  draw(first, 0);
  return { status, tools: exporting, body: h('div', { className: 'tickets-view' },
    h('div', { className: 'tools ticket-tools' }, h('span', { className: 'search-box' }, icon('search'), input), filters),
    h('div', { className: 'tickets' },
      h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['Number', 'Type', 'Username', 'Status', 'Priority', 'Assigned To', 'Rating', 'Opened'].map((name) => h('span', {}, name))), rows), more) };
}

// ---------- The link for Google Sheets ----------

async function openLink(home) {
  const box = h('div', { className: 'export-link' });
  const change = (...how) => api(`${home}/${how[0]}`, ...how.slice(1)).then(draw, (error) => say('Failed to Save', { detail: error.message, bad: true }));
  function draw({ path, isFull }) {
    const formula = (table) => `=IMPORTDATA("${location.origin}${path}${table}.csv")`;
    box.replaceChildren(...(path ? [
      h('p', { className: 'help' }, 'Paste a formula into an empty sheet. Google updates it about once an hour. The link always covers every ticket, regardless of filters.'),
      ...[['tickets', 'Tickets'], ...(isFull ? [['answers', 'Form Answers'], ['messages', 'Messages']] : [])].map(([table, name]) => h('div', { className: 'formula' }, h('strong', {}, name), h('code', {}, formula(table)),
        h('button', { type: 'button', className: 'button plain small', 'aria-label': `Copy the Formula for ${name}`, onclick: () => navigator.clipboard.writeText(formula(table)).then(() => say('Formula Copied')) }, icon('copy'), 'Copy'))),
      h('label', { className: 'row inline tappable' }, h('span', { className: 'label' }, 'Include Names and Messages'), toggle({ checked: isFull, label: 'Include Names and Messages', onchange: (on) => change('link', 'POST', { isFull: on }) })),
      h('p', { className: 'help' }, 'Anyone with the link can read this data without logging in.'),
      h('div', { className: 'link-buttons' }, h('button', { type: 'button', className: 'button plain', onclick: () => ask({ title: 'Replace the Link?', text: 'Sheets that use the current link stop updating.', yes: 'Replace', onyes: () => change('link/new', 'POST') }) }, icon('refresh'), 'New Link'),
        h('button', { type: 'button', className: 'button danger', onclick: () => ask({ title: 'Turn Off the Link?', text: 'Sheets that use it stop updating.', yes: 'Turn Off', onyes: () => change('link', 'DELETE') }) }, 'Turn Off')),
    ] : [
      h('p', { className: 'help' }, 'Creates a private link that Google Sheets reads by itself. Anyone with the link can read the data without logging in. Names and messages are left out unless you include them.'),
      h('button', { type: 'button', className: 'button', onclick: () => change('link', 'POST') }, icon('link'), 'Create Link'),
    ]));
  }
  try {
    draw(await api(`${home}/link`));
    openSheet({ title: 'Google Sheets', content: box, middle: !isPhone() });
  } catch (error) {
    say('Failed to Load', { detail: error.message, bad: true });
  }
}

// ---------- A ticket ----------

/** inside: the server and the module, when it is open in the dashboard. */
function ticketPage(home, t, inside) {
  const line = (name, value) => value && h('div', {}, h('dt', {}, name), h('dd', {}, value));
  const at = (time) => time && when.format(time);
  const text = (value) => format(value ?? '', {});
  const said = (m) => h('li', {}, h('div', { className: 'talk-head' }, h('strong', {}, m.name), m.by !== 'member' && h('span', { className: 'badge' }, 'Bot'), h('time', { dateTime: new Date(m.at).toISOString() }, when.format(m.at))), text(m.text),
    m.embeds?.map((e) => h('div', { className: 'talk-box' }, e.title && h('strong', {}, text(e.title)), text(e.description), e.fields?.map((f) => [h('strong', {}, text(f.name)), text(f.value)]), e.footer && h('small', {}, e.footer))),
    m.files?.map((file) => h('p', { className: 'talk-file' }, icon('image'), file)));
  const talk = t.messages?.length ? h('ol', { className: 'talk' }, t.messages.map(said))
    : h('p', { className: 'soft' }, t.messages ? 'Nothing was written in this ticket.' : t.status === 'open' ? 'The conversation is saved when the ticket closes.' : 'No conversation is saved for this ticket.');
  const name = `Ticket ${numberOf(t)}`;
  const heading = title(`${numberOf(t)} ${t.type}`);
  const open = t.channel && h('a', { className: 'button', href: t.channel.url, target: '_blank', rel: 'noopener' }, 'Open in Discord');
  const body = h('div', { className: 'tickets-view', 'data-in': '' }, h('div', { className: 'ticket' },
      h('aside', { className: 'panel' }, h('h2', {}, 'Details'), h('dl', {}, line('Number', numberOf(t)), line('Type', t.type), line('Status', badge(t)), line('Priority', PRIORITY[t.priority] ?? t.priority), line('Username', t.member), line('Assigned To', t.assigned), line('Opened', at(t.openedAt)), line('First Reply', at(t.firstReplyAt)),
        line('Closed', at(t.closedAt)), line('Closed By', t.closedBy), line('Reason', t.closeReason), line('Rating', t.rating && `${t.rating} / 5`), line('Comment', t.comment))),
      h('div', { className: 'ticket-main' },
        t.answers?.length > 0 && h('section', { className: 'panel' }, h('h2', {}, 'Form Answers'), h('dl', { className: 'answers' }, t.answers.map((a) => h('div', {}, h('dt', {}, a.question), h('dd', {}, a.answer))))),
        h('section', { className: 'panel' }, h('div', { className: 'talk-title' }, h('h2', {}, 'Conversation'), t.messages?.length > 0 && h('a', { className: 'button plain small', href: `/api/${home}/${t.number}/transcript`, download: '' }, 'Download Transcript')), talk))));
  if (inside) {
    // The way back leads to the list, whichever tab was open before.
    openTabs.set(inside.module, 'Tickets');
    return page(name, 'module', h('nav', { className: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { className: 'back', href: `#${inside.server}/${inside.module}` }, icon('back'), h('span', {}, 'Tickets'))),
      h('header', { className: 'head', 'data-in': '' }, h('div', {}, heading), open), body);
  }
  return outside(name, h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, h('a', { className: 'text-button', href: `#${home}` }, icon('back'), 'Tickets'), heading, h('p', { className: 'soft' }, t.server.name)), open), body);
}
