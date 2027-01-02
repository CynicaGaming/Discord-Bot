// The Invites page: who invited the most members, whom they invited, and every invite of the server.
import { api, server } from './data.js';
import { h, isPhone } from './dom.js';
import { drawForm } from './form.js';
import { icon } from './icons.js';
import { enter } from './motion.js';
import { picker } from './picking.js';
import { outside, title } from './start.js';
import { openMenu, openSheet, say, segments } from './ui.js';

const DAYS = [[0, 'All Time'], [7, 'Last 7 Days'], [30, 'Last 30 Days'], [90, 'Last 90 Days'], [365, 'Last Year']];
const AGES = [[1800, '30 Minutes'], [3600, '1 Hour'], [21600, '6 Hours'], [43200, '12 Hours'], [86400, '1 Day'], [604800, '7 Days'], [0, 'Never']];
const STATUS = { counted: 'Counted', waiting: 'Waiting', left: 'Left', young: 'Account Too New' };
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const until = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Asks the bot, and returns what draws the page. */
export async function openPage(path) {
  const top = await api(path);
  // Members only read the leaderboard.
  const first = top.isManager ? await api(`${path}/links`) : top;
  const name = top.isManager ? 'Invites' : 'Invite Leaderboard';
  return () => {
    const { status, tools, body } = view(path, first, top.isManager);
    return outside(name, h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title(name), status), tools), h('div', { 'data-in': '' }, body));
  };
}
/** The same, as the parts of a tab of the module. */
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(`${path}/links`));
}

function view(path, first, isManager = true) {
  let [days, isLinks, run] = [0, isManager, 0];
  const status = h('p', { className: 'soft', role: 'status' });
  const box = h('div', { className: 'invite-list' });
  const period = h('button', { type: 'button', className: 'filter', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: period, title: 'Period', options: DAYS.map(([value, label]) => ({ value, label })), selected: [days], onpick: (v) => ((days = v), load()) }) }, h('span', {}, DAYS[0][1]), icon('down'));
  const which = segments({ label: 'Show', value: 'links', options: [{ value: 'links', label: 'Active Invites' }, { value: 'top', label: 'Leaderboard' }], onchange: (v) => ((isLinks = v === 'links'), load()) });
  const picks = first.canManage && picker({
    path: `${path}/links`, box, names: ['Invite', 'Invites'], load: () => load(), hint: "The server's custom link can't be deleted", why: 'The bot needs the Manage Server permission.', title: (code) => `Delete ${code}?`,
    text: ({ length }) => `The ${length === 1 ? 'link stops' : 'links stop'} working. Members who joined with ${length === 1 ? 'it' : 'them'} still count. This can't be undone.`,
  });
  const table = (name, names, rows, top = (head) => head) => h('div', { className: `tickets ${name}` }, top(h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, names.map((n) => h('span', {}, n)))), rows);
  const cell = (name, label, value) => h('span', { className: name }, value != null && h('span', { className: 'unseen' }, `${label}: `), value);
  const nothing = (sign, text, detail) => h('div', { className: 'tickets' }, h('div', { className: 'empty' }, icon(sign), h('strong', {}, text), detail && h('p', { className: 'soft' }, detail)));

  function drawTop({ total, entries, unknown }) {
    status.textContent = `${total.toLocaleString()} ${total === 1 ? 'member' : 'members'} invited others${unknown ? `. ${unknown.toLocaleString()} joined with an unknown invite` : ''}`;
    if (!total) return box.replaceChildren(nothing('user', 'No invites yet', 'Members who join from now on appear here.'));
    box.replaceChildren(table('invite-top', ['Rank', 'Username', 'Counted', 'Waiting', 'Left', 'Too New'], entries.map((e, i) => h(isManager ? 'button' : 'div', { className: 'ticket-row', ...(isManager && { type: 'button', 'aria-haspopup': 'dialog', onclick: () => showPeople(e) }) },
      h('span', { className: 'i-rank' }, i + 1), h('strong', { className: 'i-name' }, e.name), cell('i-counted', 'Counted', e.counted.toLocaleString()), cell('i-more', 'Waiting', e.waiting.toLocaleString()), cell('i-more', 'Left', e.left.toLocaleString()), cell('i-more', 'Account Too New', e.young.toLocaleString())))));
    if (total > entries.length) box.append(h('p', { className: 'soft' }, `The first ${entries.length} are shown.`));
  }
  function drawLinks({ links }) {
    fillLinks(links);
    if (picks) picks.count();
  }
  function fillLinks(links) {
    status.textContent = links ? `${links.length.toLocaleString()} ${links.length === 1 ? 'invite' : 'invites'}` : '';
    if (!links) return box.replaceChildren(nothing('warning', 'Invites unavailable', 'The bot needs the Manage Server permission.'));
    if (!links.length) return box.replaceChildren(nothing('link', 'No active invites'));
    box.replaceChildren(table('invite-links', ['Invite', 'Created By', 'Channel', 'Uses', 'Active', 'Expires'], links.map((l) => line(l, h('div', { className: 'ticket-row' },
      h('button', { type: 'button', className: 'i-code', 'data-tip': 'Copy Link', onclick: () => copy(l.code) }, l.code),
      cell('i-by', 'Created By', l.isCustom ? 'Custom Link' : l.by), cell('i-more', 'Channel', l.channel && `#${l.channel}`), cell('i-uses', 'Uses', `${l.uses.toLocaleString()}${l.maxUses ? ` / ${l.maxUses}` : ''}`), cell('i-more', 'Active', l.stayed.toLocaleString()),
      h('span', { className: 'i-more i-until' }, l.expiresAt ? until.format(l.expiresAt) : 'Never')))), picks ? picks.top : undefined));
  }
  const line = (l, row) => (picks ? picks.line(l.code, l.code, row, l.isCustom) : row);
  const copy = (code) => navigator.clipboard.writeText(`https://discord.gg/${code}`).then(() => say('Link Copied'));
  function openNew() {
    const values = { channel: null, age: 604800, uses: 0 };
    const form = drawForm({
      channel: { type: 'channel', voice: true, label: 'Channel' },
      age: { type: 'choice', label: 'Expires After', options: AGES.map(([value, label]) => ({ value, label })) },
      uses: { type: 'number', label: 'Maximum Uses', help: '0 for no limit.', min: 0, max: 100 },
    }, values, { changed() {} }).map((s) => s.element);
    const button = h('button', { type: 'button', className: 'button', onclick: async () => {
      button.disabled = true;
      try {
        const { code } = await api(`${path}/links`, 'POST', values);
        close();
        say('Invite Created', { detail: `discord.gg/${code}`, action: ['Copy Link', () => copy(code)] });
        load();
      } catch (error) {
        say('Not Created', { detail: error.message, bad: true });
      }
      button.disabled = false;
    } }, 'Create Invite');
    const close = openSheet({ title: 'New Invite', middle: !isPhone(), content: form, foot: button });
  }
  async function showPeople(e) {
    try {
      const { people } = await api(`${path}/by/${e.id}`);
      openSheet({ title: `Invited by ${e.name}`, middle: !isPhone(), content: h('ul', { className: 'invited' }, people.map((p) => h('li', {}, h('div', {}, h('strong', {}, p.name), h('small', {}, `${day.format(p.joinedAt)}${p.code ? `, ${p.code}` : ''}`)), h('span', { className: `badge${p.status === 'counted' ? ' counted' : ''}` }, STATUS[p.status])))) });
    } catch (error) {
      say('Failed to Load', { detail: error.message, bad: true });
    }
  }
  async function load() {
    const id = ++run;
    // What is selected is no longer shown after this.
    if (picks) picks.clear();
    period.hidden = isLinks;
    adding.hidden = !isLinks;
    period.firstChild.textContent = DAYS.find(([d]) => d === days)[1];
    period.classList.toggle('set', days > 0);
    try {
      const found = await api(isLinks ? `${path}/links` : `${path}?days=${days}`);
      if (id !== run) return;
      (isLinks ? drawLinks : drawTop)(found);
      enter(box, { y: 0 });
    } catch (error) {
      if (id === run) say('Failed to Load', { detail: error.message, bad: true });
    }
  }
  // The form offers the server's channels, which are only known inside its dashboard.
  const adding = h('div', { className: 'link-buttons' }, picks && picks.button, first.canManage && server?.id === path.split('/')[1] && h('button', { type: 'button', className: 'button', 'aria-haspopup': 'dialog', onclick: openNew }, icon('plus'), 'New Invite'));
  period.hidden = isManager;
  (isManager ? drawLinks : drawTop)(first);
  return { status, tools: adding, body: h('div', { className: 'tickets-view' }, h('div', { className: 'tools' }, isManager && which, period), box) };
}
