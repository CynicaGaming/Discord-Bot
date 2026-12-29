// The Invites page: who invited the most members, whom they invited, and every invite of the server.
import { api, server } from './data.js';
import { h, isPhone } from './dom.js';
import { icon } from './icons.js';
import { enter } from './motion.js';
import { outside, title } from './start.js';
import { ask, openMenu, openSheet, say, segments } from './ui.js';

const DAYS = [[0, 'All Time'], [7, 'Last 7 Days'], [30, 'Last 30 Days'], [90, 'Last 90 Days'], [365, 'Last Year']];
const STATUS = { counted: 'Counted', waiting: 'Waiting', left: 'Left', young: 'Account Too New' };
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const until = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Asks the bot, and returns what draws the page. */
export async function openPage(path) {
  const first = await api(path);
  return () => {
    const { status, tools, body } = view(path, first);
    return outside('Invites', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Invites'), status), tools), h('div', { 'data-in': '' }, body));
  };
}
/** The same, as the parts of a tab of the module. */
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(path));
}

function view(path, first) {
  let [days, isLinks, run] = [0, false, 0];
  const status = h('p', { className: 'soft', role: 'status' });
  const box = h('div', { className: 'invite-list' });
  const period = h('button', { type: 'button', className: 'filter', 'aria-haspopup': 'listbox', onclick: () => openMenu({ anchor: period, title: 'Period', options: DAYS.map(([value, label]) => ({ value, label })), selected: [days], onpick: (v) => ((days = v), load()) }) }, h('span', {}, DAYS[0][1]), icon('down'));
  const which = segments({ label: 'Show', value: 'top', options: [{ value: 'top', label: 'Leaderboard' }, { value: 'links', label: 'Active Invites' }], onchange: (v) => ((isLinks = v === 'links'), load()) });
  const table = (name, names, rows) => h('div', { className: `tickets ${name}` }, h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, names.map((n) => h('span', {}, n))), rows);
  const cell = (name, label, value) => h('span', { className: name }, value != null && h('span', { className: 'unseen' }, `${label}: `), value);
  const nothing = (sign, text, detail) => h('div', { className: 'tickets' }, h('div', { className: 'empty' }, icon(sign), h('strong', {}, text), detail && h('p', { className: 'soft' }, detail)));

  function drawTop({ total, entries, unknown }) {
    status.textContent = `${total.toLocaleString()} ${total === 1 ? 'member' : 'members'} invited others${unknown ? `. ${unknown.toLocaleString()} joined with an unknown invite` : ''}`;
    if (!total) return box.replaceChildren(nothing('user', 'No invites yet', 'Members who join from now on appear here.'));
    box.replaceChildren(table('invite-top', ['Rank', 'Username', 'Counted', 'Waiting', 'Left', 'Too New'], entries.map((e, i) => h('button', { type: 'button', className: 'ticket-row', 'aria-haspopup': 'dialog', onclick: () => showPeople(e) },
      h('span', { className: 'i-rank' }, i + 1), h('strong', { className: 'i-name' }, e.name), cell('i-counted', 'Counted', e.counted.toLocaleString()), cell('i-more', 'Waiting', e.waiting.toLocaleString()), cell('i-more', 'Left', e.left.toLocaleString()), cell('i-more', 'Account Too New', e.young.toLocaleString())))));
    if (total > entries.length) box.append(h('p', { className: 'soft' }, `The first ${entries.length} are shown.`));
  }
  function drawLinks({ links, canDelete }) {
    status.textContent = links ? `${links.length.toLocaleString()} ${links.length === 1 ? 'invite' : 'invites'}` : '';
    if (!links) return box.replaceChildren(nothing('warning', 'Invites unavailable', 'The bot needs the Manage Server permission.'));
    if (!links.length) return box.replaceChildren(nothing('link', 'No active invites'));
    box.replaceChildren(table('invite-links', ['Invite', 'Created By', 'Channel', 'Uses', 'Active', 'Expires', ''], links.map((l) => h('div', { className: 'ticket-row' },
      h('button', { type: 'button', className: 'i-code', 'data-tip': 'Copy Link', onclick: () => navigator.clipboard.writeText(`https://discord.gg/${l.code}`).then(() => say('Link Copied')) }, l.code),
      cell('i-by', 'Created By', l.isCustom ? 'Custom Link' : l.by), cell('i-more', 'Channel', l.channel && `#${l.channel}`), cell('i-uses', 'Uses', `${l.uses.toLocaleString()}${l.maxUses ? ` / ${l.maxUses}` : ''}`), cell('i-more', 'Active', l.stayed.toLocaleString()),
      h('span', { className: 'i-more i-until' }, l.expiresAt ? until.format(l.expiresAt) : 'Never'),
      canDelete && !l.isCustom ? h('button', { type: 'button', className: 'icon-button', 'aria-label': `Delete ${l.code}`, 'data-tip': 'Delete', onclick: () => remove(l) }, icon('trash')) : h('span', {})))));
  }
  const remove = (l) => ask({ title: `Delete ${l.code}?`, text: "The link stops working, and can't be restored. Members who joined with it still count.", yes: 'Delete', sign: 'trash', onyes: () => api(`${path}/links/${l.code}`, 'DELETE').then(() => (say('Invite Deleted'), load()), (error) => say('Not Deleted', { detail: error.message, bad: true })) });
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
    period.hidden = isLinks;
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
  drawTop(first);
  return { status, body: h('div', { className: 'tickets-view' }, h('div', { className: 'tools' }, which, period), box) };
}
