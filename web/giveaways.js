// The Giveaways page: all of them, who joined and who won, and starting, ending, picking and deleting.
import { api, me, newItem, server } from './data.js';
import { h, isPhone } from './dom.js';
import { drawForm } from './form.js';
import { icon } from './icons.js';
import { message } from './message.js';
import { enter } from './motion.js';
import { farewell, picker } from './picking.js';
import { outside, title } from './start.js';
import { ask, openSheet, say } from './ui.js';

const STATUS = { open: 'Open', closed: 'Entries Closed', done: 'Ended', cancelled: 'Cancelled' };
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const badge = (status) => h('span', { className: `badge${status === 'open' ? ' counted' : status === 'closed' ? ' open' : ''}` }, STATUS[status]);

/** Asks the bot, and returns what draws the page. */
export async function openPage(address) {
  const path = address.split('/').slice(0, 3).join('/');
  const first = await api(path);
  return () => {
    const { status, tools, body } = view(path, first);
    return outside('Giveaways', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Giveaways'), status), tools), h('div', { 'data-in': '' }, body));
  };
}
/** The same, as the parts of a tab of the module. */
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(path));
}

function view(path, first) {
  const status = h('p', { className: 'soft', role: 'status' });
  const box = h('div', { className: 'invite-list' });
  const cell = (name, label, value) => h('span', { className: name }, value && h('span', { className: 'unseen' }, `${label}: `), value);
  let shown = [];
  const picks = picker({
    path, box, names: ['Giveaway', 'Giveaways'], load: () => load(), why: 'Check the logs, then try again.', title: () => 'Delete the Giveaway?',
    text: (numbers) => farewell('entries', numbers.length, shown.filter((x) => numbers.includes(x.number) && (x.status === 'open' || x.status === 'closed')).length),
  });
  function draw({ entries }) {
    shown = entries;
    picks.clear();
    const open = entries.filter((g) => g.status === 'open').length;
    status.textContent = `${entries.length.toLocaleString()} ${entries.length === 1 ? 'giveaway' : 'giveaways'}${open ? `, ${open} open` : ''}`;
    if (!entries.length) {
      picks.count();
      return box.replaceChildren(h('div', { className: 'tickets' }, h('div', { className: 'empty' }, icon('giveaways'), h('strong', {}, 'No giveaways yet'))));
    }
    box.replaceChildren(h('div', { className: 'tickets giveaway-list' },
      picks.top(h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['Prize', 'Status', 'Entries', 'Winners', 'Ends'].map((n) => h('span', {}, n)))),
      entries.map((g) => picks.line(g.number, g.prize, h('button', { type: 'button', className: 'ticket-row', 'aria-haspopup': 'dialog', onclick: () => openOne(g.number) },
        h('strong', { className: 'i-name' }, g.prize), badge(g.status), cell('i-uses', 'Entries', g.count.toLocaleString()), cell('i-more', 'Winners', g.winners.join(', ')), cell('i-more', 'Ends', g.endsAt && when.format(g.endsAt)))))));
    picks.count();
  }
  const load = () => api(path).then(draw, (error) => say('Failed to Load', { detail: error.message, bad: true }));

  /** One giveaway, with what can still be done about it. */
  async function openOne(number) {
    const content = h('div', { className: 'giveaway' });
    let close;
    const fill = async () => {
      const g = await api(`${path}/${number}`);
      const act = (what, done, body = {}) => async () => {
        content.inert = true;
        const isDone = await api(`${path}/${number}/${what}`, 'POST', body).then(() => (say(done), true), (error) => say("That Didn't Work", { detail: error.message, bad: true }));
        content.inert = false;
        if (isDone && what === 'delete') close();
        await Promise.all([what !== 'delete' && fill().catch(() => {}), load()]);
      };
      const isWaiting = g.status === 'open' || g.status === 'closed';
      const what = g.places === 1 ? 'Pick Winner' : 'Pick Winners';
      const fact = (name, ...value) => h('div', {}, h('dt', {}, name), h('dd', {}, ...value));
      content.replaceChildren(
        h('dl', { className: 'facts' }, fact('Status', badge(g.status)), g.channel && fact('Channel', `#${g.channel}`), fact('Host', g.host), fact('Started', when.format(g.startedAt)), fact(g.status === 'open' ? 'Ends' : 'Ended', g.endsAt ? when.format(g.endsAt) : 'When a winner is picked'), fact('Number of Winners', g.places)),
        h('div', { className: 'link-buttons' },
          isWaiting && h('button', { type: 'button', className: 'button', disabled: !g.total, onclick: () => ask({ title: `${what}?`, text: `Winners are drawn at random and notified at once.${g.status === 'open' ? ' This closes entries.' : ''}`, yes: what, sign: 'check', bad: false, onyes: act('pick', g.places === 1 ? 'Winner Picked' : 'Winners Picked') }) }, what),
          g.status === 'open' && h('button', { type: 'button', className: 'button plain', onclick: () => ask({ title: 'Close Entries?', text: "Nobody can join afterwards. This can't be undone.", yes: 'Close Entries', sign: 'check', bad: false, onyes: act('end', 'Entries Closed') }) }, 'Close Entries'),
          isWaiting && h('button', { type: 'button', className: 'button plain', onclick: () => ask({ title: 'Cancel the Giveaway?', text: "It ends without a winner. This can't be undone.", yes: 'Cancel Giveaway', onyes: act('cancel', 'Giveaway Cancelled') }) }, 'Cancel Giveaway'),
          h('a', { className: 'button plain', href: g.url, target: '_blank', rel: 'noreferrer' }, 'Open in Discord'),
          h('button', { type: 'button', className: 'button danger', onclick: () => ask({ title: 'Delete the Giveaway?', text: farewell('entries', 1, isWaiting ? 1 : 0), yes: 'Delete', onyes: act('delete', 'Giveaway Deleted') }) }, 'Delete')),
        ...(g.winners.length ? [h('h3', {}, g.winners.length === 1 ? 'Winner' : 'Winners'), h('ul', { className: 'invited' }, g.winners.map((w) => h('li', {}, h('strong', {}, w.name),
          h('button', { type: 'button', className: 'button plain small', onclick: () => ask({ title: `Replace ${w.name}?`, text: 'Someone else is drawn at random and notified at once.', yes: 'Pick Again', sign: 'check', bad: false, onyes: act('pick', 'Winner Replaced', { instead: w.id }) }) }, 'Pick Again'))))] : []),
        h('h3', {}, `${g.total.toLocaleString()} ${g.total === 1 ? 'Entry' : 'Entries'}`),
        g.total ? h('ul', { className: 'entrants' }, g.entrants.map((name) => h('li', {}, name))) : h('p', { className: 'soft' }, 'Nobody has joined yet.'),
        g.total > g.entrants.length ? h('p', { className: 'soft' }, `The first ${g.entrants.length.toLocaleString()} are shown.`) : '');
      return g;
    };
    try {
      const { prize } = await fill();
      close = openSheet({ title: prize, content });
    } catch (error) {
      say('Failed to Load', { detail: error.message, bad: true });
    }
  }

  function openNew() {
    const values = { ...newItem(first.fields), channel: first.channel };
    const ids = Object.fromEntries([[me.user.id, me.user.name], ...server.roles.map((r) => [r.id, r.name]), ...server.channels.map((c) => [c.id, c.name])]);
    const feed = h('div', { className: 'discord-feed' });
    let [run, timer] = [0, 0];
    async function preview() {
      const id = ++run;
      const look = await api(`${path}/preview`, 'POST', values).catch(() => null);
      // While something is still being typed wrong, the last good one stays.
      if (look && id === run) feed.replaceChildren(message(look, ids));
    }
    const form = drawForm(first.fields, values, { changed: () => (clearTimeout(timer), (timer = setTimeout(preview, 300))) }).map((s) => s.element);
    preview();
    const button = h('button', { type: 'button', className: 'button', onclick: async () => {
      button.disabled = true;
      try {
        await api(path, 'POST', values);
        close();
        say('Giveaway Started');
        load();
      } catch (error) {
        say('Not Started', { detail: error.message, bad: true });
      }
      button.disabled = false;
    } }, 'Start Giveaway');
    const close = openSheet({ title: 'New Giveaway', className: 'new-giveaway', content: [...form, h('h3', {}, 'Preview'), h('div', { className: 'discord' }, feed)], foot: button });
  }

  draw(first);
  enter(box, { y: 0 });
  // The form offers the server's channels, which are only known inside its dashboard.
  const isInside = server?.id === path.split('/')[1];
  return { status, tools: h('div', { className: 'link-buttons' }, picks.button, isInside && h('button', { type: 'button', className: 'button', 'aria-haspopup': 'dialog', onclick: openNew }, icon('plus'), 'New Giveaway')), body: h('div', { className: 'tickets-view' }, box) };
}
