// The Tickets page: every ticket of a server, what was written in it, and everything as files.
import { refresh } from './app.js';
import { api, link, server } from './data.js';
import { h, isPhone } from './dom.js';
import { editor } from './editor.js';
import { icon } from './icons.js';
import { format } from './message.js';
import { isQuiet, stagger } from './motion.js';
import { page } from './pages.js';
import { outside, title } from './start.js';
import { openTabs } from './state.js';
import { ask, avatar, openMenu, openSheet, say, segments, toggle } from './ui.js';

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

/** The columns, and how each is sorted at the first click: a minus is descending. */
const COLUMNS = [['Number', '-number'], ['Type', 'type'], ['Channel', 'channel'], ['Username', 'member'], ['Status', 'status'], ['Priority', '-priority'], ['Assigned To', 'assigned'], ['Rating', '-rating'], ['Opened', '-opened']];
const usual = () => ({ q: '', status: [], type: [], assigned: [], days: 0, order: '-number' });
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
  /** The numbers of those that are selected. Only what is shown can be, so nothing is deleted unseen. */
  const chosen = new Set();
  const boxes = () => [...rows.querySelectorAll('input:not(:disabled)')];
  const tick = (label, props) => h('label', { className: 'ticket-tick', ...(props.disabled && { 'data-tip': 'Only closed tickets can be deleted' }) }, h('input', { type: 'checkbox', 'aria-label': label, ...props }));
  const everyone = first.canDelete && tick('Select All', { onchange: (e) => {
    for (const box of boxes()) (box.checked = e.target.checked, chosen[box.checked ? 'add' : 'delete'](Number(box.value)));
    count();
  } });
  const deleting = first.canDelete && h('button', { type: 'button', className: 'button danger', hidden: true, onclick: askDelete }, icon('trash'), 'Delete');
  function count() {
    if (!deleting) return;
    const [all, box] = [boxes(), everyone.firstChild];
    deleting.hidden = !chosen.size;
    Object.assign(box, { checked: chosen.size > 0 && chosen.size === all.length, indeterminate: chosen.size > 0 && chosen.size < all.length, disabled: !all.length });
  }
  function askDelete() {
    const numbers = [...chosen];
    const isOne = numbers.length === 1;
    ask({ title: isOne ? `Delete Ticket ${numberOf({ number: numbers[0] })}?` : `Delete ${numbers.length} Tickets?`, yes: 'Delete', sign: 'trash',
      text: `This deletes ${isOne ? 'its' : 'their'} answers, conversation, files and rating, and the channel in Discord if it is still there. This can't be undone.`,
      onyes: async () => {
        deleting.disabled = true;
        try {
          const { deleted } = await api(`${home}/delete`, 'POST', { numbers });
          const left = numbers.length - deleted;
          say(isOne && deleted ? 'Ticket Deleted' : `${deleted} ${deleted === 1 ? 'Ticket' : 'Tickets'} Deleted`, left ? { detail: `${left} couldn't be deleted. They may have been reopened.`, bad: true } : undefined);
        } catch (error) {
          say('Not Deleted', { detail: error.message, bad: true });
        }
        deleting.disabled = false;
        load();
      } });
  }
  const line = (t) => first.canDelete ? h('div', { className: 'ticket-pick' }, tick(`Select ${numberOf(t)}`, { value: t.number, disabled: t.status === 'open', onchange: (e) => (chosen[e.target.checked ? 'add' : 'delete'](t.number), count()) }), row(t)) : row(t);
  const row = (t) => h('a', { className: 'ticket-row', href: `${address}/${t.number}` },
    h('strong', { className: 't-number' }, numberOf(t)), h('span', { className: 't-type' }, t.type), h('span', { className: 't-channel' }, t.channelName && `#${t.channelName}`), h('span', { className: 't-member' }, t.member), badge(t),
    cell('priority', 'Priority', PRIORITY[t.priority] ?? t.priority), cell('assigned', 'Assigned To', t.assigned), cell('rating', 'Rating', t.rating && `${t.rating} / 5`),
    h('time', { className: 't-opened', dateTime: new Date(t.openedAt).toISOString() }, day.format(t.openedAt)));
  const isFiltered = () => !!(query.q || query.status.length || query.type.length || query.assigned.length || query.days);

  function draw({ total, entries }, skip) {
    shown = skip + entries.length;
    status.textContent = `${total.toLocaleString()} ${total === 1 ? 'ticket' : 'tickets'} in ${first.server.name}`;
    if (!skip) chosen.clear();
    const fresh = entries.map(line);
    if (skip) rows.append(...fresh);
    else rows.replaceChildren(...(total ? fresh : [h('div', { className: 'empty' }, icon(isFiltered() ? 'search' : 'tickets'), h('strong', {}, isFiltered() ? 'No results' : 'No tickets yet'), isFiltered() && h('button', { type: 'button', className: 'button plain small', onclick: clear }, 'Clear Filters'))]));
    if (skip) stagger(fresh, { y: 16, kind: 'soft' });
    more.hidden = shown >= total;
    count();
  }
  async function load(skip = 0) {
    const id = ++run;
    for (const button of filters) button.show();
    drawHead();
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
      button.replaceChildren(h('span', {}, multiple ? name : options.find((o) => o.value === query[key])?.label ?? name), count ? h('b', {}, count) : '', icon('down'));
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
    // Only where there is no room for the headers.
    filter('Sort', 'order', choices([['-number', 'Newest First'], ['number', 'Oldest First'], ['-priority', 'Most Urgent First'], ['member', 'Username, A to Z'], ['type', 'Type, A to Z'], ['-rating', 'Best Rated First']]), false),
  ];
  filters.at(-1).classList.add('ticket-sort');
  const head = h('div', { className: 'ticket-row ticket-head' });
  function drawHead() {
    const by = query.order.replace(/^-/, '');
    head.replaceChildren(...COLUMNS.map(([name, start]) => {
      const isSorted = start.replace(/^-/, '') === by;
      const now = isSorted ? (query.order === by ? 'ascending' : 'descending') : 'none';
      const next = isSorted ? (query.order === by ? `-${by}` : by) : start;
      return h('div', { 'data-sort': now }, h('button', { type: 'button', 'aria-label': `Sort by ${name}${isSorted ? `, now ${now}` : ''}`, onclick: async () => {
        query.order = next;
        await load();
        head.children[COLUMNS.findIndex(([n]) => n === name)].firstChild.focus({ preventScroll: true });
      } }, name, icon('down')));
    }));
  }
  drawHead();
  const input = h('input', { type: 'search', placeholder: 'Number, username, channel or reason', 'aria-label': 'Search Tickets', value: query.q, oninput: () => ((query.q = input.value.trim()), clearTimeout(timer), (timer = setTimeout(load, 300))) });
  const exporting = first.canExport && h('button', { type: 'button', className: 'button', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: exporting, title: 'Export', options: FILES, search: false, onpick: (v) => {
    if (v === 'link') return openLink(home);
    const wanted = paramsOf(query);
    h('a', { href: `/api/${home}/export?${v}&${wanted}`, download: '' }).click();
  } }) }, 'Export', icon('down'));
  draw(first, 0);
  return { status, tools: (deleting || exporting) && h('div', { className: 'link-buttons' }, deleting, exporting), body: h('div', { className: 'tickets-view' },
    h('div', { className: 'tools ticket-tools' }, h('span', { className: 'search-box' }, icon('search'), input), filters),
    h('div', { className: 'tickets' },
      h('div', { className: 'ticket-pick ticket-top' }, everyone, head), rows), more) };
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

const text = (value) => format(value ?? '', {});
const sizeOf = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);
/** Pictures to look at, and everything else to save. Without an address, only the name is left. */
const filesOf = (files) => files?.length > 0 && h('div', { className: 'talk-files' }, files.map((f) => {
  if (!f.url) return h('span', { className: 'talk-file' }, icon('image'), f.name);
  const save = (className, ...content) => h('a', { className, href: f.url, download: f.name, target: '_blank', rel: 'noopener' }, ...content);
  if (!f.isPicture) return save('talk-file', icon('down'), h('span', {}, f.name), h('small', {}, sizeOf(f.size)));
  const image = (props) => h('img', { src: f.url, alt: f.name, width: f.width, height: f.height, ...props });
  const small = h('button', { type: 'button', className: 'talk-picture', 'aria-label': `Enlarge ${f.name}`, onclick: () => openSheet({ title: f.name, middle: true, className: 'enlarged', content: image(), foot: save('button plain', 'Download') }) },
    image({ loading: 'lazy', onerror: () => small.replaceWith(h('span', { className: 'talk-file' }, icon('image'), f.name)) }));
  return small;
}));
const said = (m) => h('li', { className: m.isNote ? 'note-item' : '' }, avatar(m.name, '', m.picture), h('div', { className: 'talk-body' }, h('div', { className: 'talk-head' }, h('strong', {}, m.name), m.isNote && h('span', { className: 'badge' }, 'Note'), m.by !== 'member' && h('span', { className: 'badge' }, 'Bot'), h('time', { dateTime: new Date(m.at).toISOString() }, when.format(m.at))), text(m.text),
  m.embeds?.map((e) => h('div', { className: 'talk-box' }, e.title && h('strong', {}, text(e.title)), text(e.description), e.fields?.map((f) => [h('strong', {}, text(f.name)), text(f.value)]), e.footer && h('small', {}, e.footer))),
  filesOf(m.files)));

/** What was typed but not sent, by ticket, so that it is still there after a look elsewhere. The same for files. */
const drafts = new Map();
const attached = new Map();
/** Tickets where a note is being written. It is remembered, so that a page that is drawn again never turns a note into a reply. */
const noting = new Set();
function replyBox(home, t, add) {
  const ticket = `${home}/${t.number}`;
  const isNote = () => noting.has(ticket);
  // Each has a text and files of its own, so nothing private ends up in a reply.
  const slot = () => `${ticket} ${isNote()}`;
  const place = h('div', {});
  const chips = h('div', { className: 'talk-files' });
  const word = h('span', {}, 'Send');
  const send = h('button', { type: 'button', className: 'button', onclick: post }, icon('send'), word);
  const files = () => attached.get(slot()) ?? [];
  function write(value) {
    drafts.set(slot(), value);
    place.replaceChildren(editor({ id: 'reply', field: { label: isNote() ? 'Note' : 'Reply', multiline: true, maxLength: 2000 }, value, set: (now) => (drafts.set(slot(), now), dress()), describe: { 'aria-label': isNote() ? 'Note' : 'Reply', placeholder: isNote() ? 'Reply to administrators' : `Reply to ${t.member}` }, attach: () => input.click() }));
    dress();
  }
  let isSending = false;
  const dress = () => (send.disabled = isSending || !(drafts.get(slot())?.trim() || files().length));
  function hold(list) {
    attached.set(slot(), list);
    chips.replaceChildren(...list.map((file) => {
      const picture = /^image\/(png|jpeg|gif|webp|avif)$/.test(file.type) && h('img', { src: URL.createObjectURL(file), alt: '', onload: (e) => URL.revokeObjectURL(e.target.src) });
      return h('span', { className: 'talk-file' }, picture || icon('image'), h('span', {}, file.name), h('small', {}, sizeOf(file.size)), h('button', { type: 'button', 'aria-label': `Remove ${file.name}`, onclick: () => hold(files().filter((f) => f !== file)) }, icon('close')));
    }));
    chips.hidden = !list.length;
    dress();
  }
  /** Takes what fits, and says what doesn't. */
  function attach(more) {
    const { each, all, files: most } = t.limits;
    const list = [...files()];
    const left = [];
    for (const file of more) {
      const total = list.reduce((sum, f) => sum + f.size, file.size);
      if (file.size > each || total > all || list.length >= most) left.push(file.name);
      else list.push(file);
    }
    if (left.length) say(left.length === 1 ? 'File Not Attached' : 'Files Not Attached', { detail: `${left.join(', ')}. Discord takes ${most} files of up to ${each / 2 ** 20} MB each, and the website ${all / 2 ** 20} MB together.`, bad: true });
    hold(list);
  }
  async function post() {
    if (send.disabled) return;
    isSending = true;
    word.textContent = files().length ? 'Uploading…' : 'Sending…';
    dress();
    place.inert = chips.inert = mode.inert = true;
    try {
      const form = new FormData();
      form.append('text', drafts.get(slot()) ?? '');
      for (const file of files()) form.append('files', file, file.name);
      const { messages } = await api(`${ticket}/${isNote() ? 'note' : 'reply'}`, 'POST', form);
      write('');
      hold([]);
      add(messages);
    } catch (error) {
      say('Not Sent', { detail: error.message, bad: true });
    }
    isSending = false;
    word.textContent = isNote() ? 'Add Note' : 'Send';
    place.inert = chips.inert = mode.inert = false;
    dress();
    place.querySelector('textarea').focus({ preventScroll: true });
  }
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => (attach(input.files), (input.value = '')) });
  const saved = t.replies.length > 0 && h('button', { type: 'button', className: 'button plain', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: saved, title: 'Saved Replies', options: t.replies.map((r, value) => ({ value, label: r.name })), onpick: (i) => {
    const now = drafts.get(slot())?.trimEnd();
    write([now, t.replies[i].text].filter(Boolean).join('\n').slice(0, 2000));
  } }) }, 'Saved Replies', icon('down'));
  const mode = segments({ label: 'Write a', value: isNote() ? 'note' : 'reply', options: [{ value: 'reply', label: 'Reply' }, { value: 'note', label: 'Note' }], onchange: (v) => (noting[v === 'note' ? 'add' : 'delete'](ticket), turn()) });
  function turn() {
    box.classList.toggle('as-note', isNote());
    word.textContent = isNote() ? 'Add Note' : 'Send';
    if (saved) saved.hidden = isNote();
    write(drafts.get(slot()) ?? '');
    hold(files());
  }
  /** As in Discord: Enter sends, Shift and Enter starts a new line. Keyboards on a touch screen have no such pair, so there it is always a new line. */
  function onKey(e) {
    // Prevented: Enter picked a suggestion. Composing: it picked a word, in languages that are typed that way.
    if (e.key !== 'Enter' || e.shiftKey || e.defaultPrevented || e.isComposing || !e.target.matches('textarea')) return;
    if (matchMedia('(hover: none) and (pointer: coarse)').matches && !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    post();
  }
  const box = h('div', { className: 'reply', onkeydown: onKey,
    onpaste: (e) => e.clipboardData.files.length && !isSending && (e.preventDefault(), attach(e.clipboardData.files)),
    ondragover: (e) => e.dataTransfer.types.includes('Files') && (e.preventDefault(), box.classList.add('over')), ondragleave: () => box.classList.remove('over'),
    ondrop: (e) => {
      box.classList.remove('over');
      if (e.dataTransfer.files.length && !isSending) (e.preventDefault(), attach(e.dataTransfer.files));
    } }, mode, place, chips, input, h('div', { className: 'link-buttons' }, send, saved));
  turn();
  return box;
}

const ACTS = { approve: ['Approve', 'check', 'Approve This Request?', 'Approved'], deny: ['Reject', 'close', 'Reject This Request?', 'Rejected'], claim: ['Claim', 'user', '', 'Claimed'], reassign: ['Reassign', 'user', '', 'Reassigned'], priority: ['', '', '', 'Priority Changed'], type: ['', '', '', 'Moved'], rename: ['', '', '', 'Renamed'], add: ['', '', '', 'Member Added'], remove: ['', '', '', 'Member Removed'], close: ['Close', 'power', 'Close This Ticket?', 'Closed'], reopen: ['Reopen', 'refresh', '', 'Reopened'], delete: ['Delete Now', 'trash', '', 'Channel Deleted'] };
/** The colors that these have in Discord. An application is ended by a decision, so closing it is the quiet way out. */
const lookOf = (what, t) => ({ approve: 'button good', deny: 'button danger', delete: 'button danger', claim: 'button', close: t.can.includes('approve') ? 'button plain' : 'button danger' }[what] ?? 'button plain');
/** Everything that can be done to a ticket. Buttons that end it ask for a reason first. list: the address of all tickets. */
function actions(home, t, list) {
  const box = h('div', { className: 'head-tools ticket-actions' });
  async function run(what, value) {
    box.inert = true;
    try {
      const { said, isGone } = await api(`${home}/${t.number}/do`, 'POST', { what, value });
      say(`Ticket ${ACTS[what][3]}`, { detail: said !== 'Renamed.' ? said : undefined });
      if (isGone) return void (location.hash = list);
    } catch (error) {
      say('Not Changed', { detail: error.message, bad: true });
    }
    box.inert = false;
    // Also after a failure, which may come from someone else's change.
    if (box.isConnected) refresh();
  }
  function askReason(what) {
    const [label, sign, name] = ACTS[what];
    const input = h('input', { type: 'text', id: 'reason', maxLength: 500, autocomplete: 'off', onkeydown: (e) => e.key === 'Enter' && go() });
    const go = () => (close(), run(what, input.value));
    const close = openSheet({ title: name, middle: true, className: 'ask', content: h('div', { className: 'reason' }, h('label', { className: 'label', htmlFor: 'reason' }, 'Reason'), h('p', { className: 'help' }, t.told[what] === false ? 'Optional. Only administrators can see it.' : 'Optional. The member can see it.'), input),
      foot: [h('button', { type: 'button', className: 'button plain', onclick: () => close() }, 'Cancel'), h('button', { type: 'button', className: what === 'approve' ? 'button good' : 'button danger', onclick: go }, icon(sign), label)] });
    input.focus();
  }
  /** Those who handle this type, and nobody. Typing finds the ones the bot hasn't seen yet. */
  const finder = (list) => async (q) => (await api(`${home}/${t.number}/${list}?${new URLSearchParams({ q })}`)).people.map((p) => ({ value: p.id, label: p.name, detail: p.detail !== p.name ? p.detail : undefined }));
  function askPerson(anchor) {
    const find = finder('people');
    find('').then((people) => openMenu({ anchor, title: 'Reassign', options: [{ value: '', label: 'Nobody' }, ...people.filter((p) => p.label !== t.assigned)], find, onpick: (id) => run('reassign', id) }), (error) => say('Failed to Load', { detail: error.message, bad: true }));
  }
  const pick = (title, options, now, what) => {
    const button = h('button', { type: 'button', className: 'detail-edit', 'aria-haspopup': 'listbox', 'aria-label': `${title}: ${options.find((o) => o.value === now)?.label ?? now}, Change`, onclick: () => openMenu({ anchor: button, title, options, selected: [now], onpick: (v) => v !== now && run(what, v) }) }, options.find((o) => o.value === now)?.label ?? now, icon('down'));
    return button;
  };
  /** Those who were added to the ticket, next to whoever opened it. */
  function members() {
    const more = h('button', { type: 'button', className: 'member-add', 'aria-haspopup': 'listbox', 'aria-label': 'Add Member', 'data-tip': 'Add Member', onclick: () => openMenu({ anchor: more, title: 'Add Member', options: [], find: finder('members'), onpick: (id) => run('add', id) }) }, icon('plus'));
    return h('div', { className: 'member-tags' }, t.members.map((m) => h('span', { className: 'member-tag' }, m.name, t.canAdd && h('button', { type: 'button', 'aria-label': `Remove ${m.name}`, onclick: () => run('remove', m.id) }, icon('close')))), t.canAdd && more);
  }
  function askName() {
    const input = h('input', { type: 'text', id: 'channel-name', maxLength: 100, value: t.channelName, autocomplete: 'off', onkeydown: (e) => e.key === 'Enter' && go() });
    const go = () => (close(), input.value.trim() && input.value.trim() !== t.channelName && run('rename', input.value));
    const close = openSheet({ title: 'Rename Channel', middle: true, className: 'ask', content: h('div', { className: 'reason' }, h('label', { className: 'label', htmlFor: 'channel-name' }, 'Name'), h('p', { className: 'help' }, 'Discord allows two renames every ten minutes.'), input),
      foot: [h('button', { type: 'button', className: 'button plain', onclick: () => close() }, 'Cancel'), h('button', { type: 'button', className: 'button', onclick: go }, 'Rename')] });
    input.select();
  }
  const askDelete = () => ask({ title: 'Delete the Channel?', yes: 'Delete Now', sign: 'trash', onyes: () => run('delete'),
    text: `This deletes the ticket's channel in Discord and can't be undone. The ticket can't be reopened afterward. ${t.canDownload ? 'Its saved conversation stays on this page.' : 'Its conversation isn\u2019t saved here and will be lost.'}` });
  box.append(...t.can.map((what) => h('button', { type: 'button', className: lookOf(what, t), onclick: (e) => (what === 'delete' ? askDelete() : what === 'reassign' ? askPerson(e.currentTarget) : ACTS[what][2] ? askReason(what) : run(what)) }, icon(ACTS[what][1]), ACTS[what][0])),
    ...(t.channel ? [h('a', { className: 'button plain', href: t.channel.url, target: '_blank', rel: 'noopener' }, 'Open in Discord')] : []));
  return { buttons: t.channel && box, members: (t.canAdd || t.members.length > 0) && members(),
    priority: t.channel ? pick('Priority', Object.entries(PRIORITY).map(([value, label]) => ({ value, label })), t.priority, 'priority') : PRIORITY[t.priority] ?? t.priority,
    type: t.types.length ? pick('Type', t.types.map((o) => ({ value: o.id, label: o.name })), t.types.some((o) => o.id === t.typeId) ? t.typeId : t.type, 'type') : t.type,
    channel: t.channelName && (t.channel ? h('button', { type: 'button', className: 'detail-edit', 'aria-label': `Channel: ${t.channelName}, Rename`, onclick: askName }, `#${t.channelName}`, icon('pencil')) : `#${t.channelName}`) };
}

/** inside: the server and the module, when it is open in the dashboard. */
function ticketPage(home, t, inside) {
  const line = (name, value) => value && h('div', {}, h('dt', {}, name), h('dd', {}, value));
  const at = (time) => time && when.format(time);
  const list = h('ol', { className: 'talk', role: 'log', 'aria-label': 'Conversation' });
  const nothing = h('p', { className: 'soft' }, !t.messages ? (t.status === 'open' ? 'The conversation is saved when the ticket closes.' : 'No conversation is saved for this ticket.') : t.status === 'open' ? 'Nothing was written yet.' : 'Nothing was written in this ticket.');
  const seen = new Set();
  /** New ones at the end. Whoever is there stays there. */
  function add(messages) {
    const fresh = messages.filter((m) => !m.id || !seen.has(m.id));
    if (!fresh.length) return;
    for (const m of fresh) seen.add(m.id);
    const end = answerBox || list;
    const isAtEnd = list.isConnected && end.getBoundingClientRect().bottom < innerHeight + 80;
    const items = fresh.map(said);
    list.append(...items);
    nothing.remove();
    if (!list.isConnected) return;
    stagger(items, { y: 14, kind: 'soft' });
    if (isAtEnd) end.scrollIntoView({ block: 'end', behavior: isQuiet() ? 'auto' : 'smooth' });
  }
  const answerBox = t.replies && replyBox(home, t, add);
  add(t.messages ?? []);
  const talk = [list, !t.messages?.length && nothing, answerBox];
  const name = `Ticket ${numberOf(t)}`;
  const heading = title(`${numberOf(t)} ${t.type}`);
  const { buttons, priority, type, channel, members } = actions(home, t, inside ? `#${inside.server}/${inside.module}` : `#${home}`);
  const body = h('div', { className: 'tickets-view', 'data-in': '' }, h('div', { className: 'ticket' },
      h('aside', { className: 'panel' }, h('h2', {}, 'Details'), h('dl', {}, line('Number', numberOf(t)), line('Channel', channel), line('Type', type), line('Status', badge(t)), line('Priority', priority), line('Username', t.member), line('Members', members), line('Assigned To', t.assigned), line('Opened', at(t.openedAt)), line('First Reply', at(t.firstReplyAt)),
        line('Closed', at(t.closedAt)), line('Closed By', t.closedBy), line('Reason', t.closeReason), line('Rating', t.rating && `${t.rating} / 5`), line('Comment', t.comment))),
      h('div', { className: 'ticket-main' },
        t.answers?.length > 0 && h('section', { className: 'panel' }, h('h2', {}, 'Form Answers'), h('dl', { className: 'answers' }, t.answers.map((a) => h('div', {}, h('dt', {}, a.question), h('dd', {}, a.answer, filesOf(a.files)))))),
        h('section', { className: 'panel' }, h('div', { className: 'talk-title' }, h('h2', {}, 'Conversation'), t.canDownload && h('a', { className: 'button plain small', href: `/api/${home}/${t.number}/transcript`, download: '' }, 'Download Transcript')), talk))));
  /** Asks for news every few seconds, for as long as the page is open and looked at. */
  const leave = () => clearInterval(timer);
  let [last, lastNote, isAsking] = [t.last, t.lastNote, false];
  const timer = t.last && setInterval(async () => {
    if (document.hidden || isAsking) return;
    isAsking = true;
    try {
      const news = await api(`${home}/${t.number}/new?after=${last}&note=${lastNote}`);
      [last, lastNote] = [news.last, news.lastNote];
      add(news.messages);
      if (news.state !== t.state) (leave(), refresh());
    } catch (error) {
      // Too many requests, or the bot restarts. The next try may work.
      if ([401, 403, 404].includes(error.status)) leave();
    }
    isAsking = false;
  }, 4000);
  if (inside) {
    // The way back leads to the list, whichever tab was open before.
    openTabs.set(inside.module, 'Tickets');
    return Object.assign(page(name, 'module', h('nav', { className: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { className: 'back', href: `#${inside.server}/${inside.module}` }, icon('back'), h('span', {}, 'Tickets'))),
      h('header', { className: 'head', 'data-in': '' }, h('div', {}, heading), buttons), body), { leave });
  }
  return Object.assign(outside(name, h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, h('a', { className: 'text-button', href: `#${home}` }, icon('back'), 'Tickets'), heading, h('p', { className: 'soft' }, t.server.name)), buttons), body), { leave });
}
