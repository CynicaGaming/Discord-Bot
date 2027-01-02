// The Events page: all of them, the sign-ups of one, and creating, changing and cancelling.
import { api, me, newItem, server } from './data.js';
import { h } from './dom.js';
import { drawForm } from './form.js';
import { icon } from './icons.js';
import { format, message } from './message.js';
import { enter } from './motion.js';
import { farewell, picker } from './picking.js';
import { outside, title } from './start.js';
import { ask, openSheet, say } from './ui.js';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const NAMES = { open: 'Planned', done: 'Ended', cancelled: 'Cancelled' };
const badge = (status) => h('span', { className: `badge${status === 'open' ? ' counted' : ''}` }, NAMES[status]);
const ofLimit = (count, limit) => `${count.toLocaleString()}${limit ? `/${limit.toLocaleString()}` : ''}`;

/** Asks the bot, and returns what draws the page. */
export async function openPage(address) {
  const path = address.split('/').slice(0, 3).join('/');
  const first = await api(path);
  return () => {
    const { status, tools, body } = view(path, first);
    return outside('Events', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Events'), status), tools), h('div', { 'data-in': '' }, body));
  };
}
/** The same, as the parts of a tab of the module. */
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(path));
}

function view(path, first) {
  // The form offers the server's channels, which are only known inside its dashboard.
  const isInside = server?.id === path.split('/')[1];
  const status = h('p', { className: 'soft', role: 'status' });
  const box = h('div', { className: 'invite-list' });
  const cell = (name, label, value) => h('span', { className: name }, value && h('span', { className: 'unseen' }, `${label}: `), value);
  let shown = [];
  const sayFirst = (count, planned) => farewell('sign-ups', count, planned, 'still planned');
  const picks = picker({
    path, box, names: ['Event', 'Events'], load: () => load(), why: 'Check the logs, then try again.', title: () => 'Delete the Event?',
    text: (ids) => sayFirst(ids.length, shown.filter((e) => ids.includes(e.number) && e.status === 'open').length),
  });
  function draw({ entries }) {
    shown = entries;
    picks.clear();
    const open = entries.filter((e) => e.status === 'open').length;
    status.textContent = `${entries.length.toLocaleString()} ${entries.length === 1 ? 'event' : 'events'}${open ? `, ${open} planned` : ''}`;
    if (!entries.length) {
      picks.count();
      return box.replaceChildren(h('div', { className: 'tickets' }, h('div', { className: 'empty' }, icon('events'), h('strong', {}, 'No events yet'))));
    }
    box.replaceChildren(h('div', { className: 'tickets giveaway-list' },
      picks.top(h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['Name', 'Status', 'Going', 'Repeats', 'Starts'].map((n) => h('span', {}, n)))),
      entries.map((e) => picks.line(e.number, e.name, h('button', { type: 'button', className: 'ticket-row', 'aria-haspopup': 'dialog', onclick: () => openOne(e.number) },
        h('strong', { className: 'i-name' }, e.name), badge(e.status), cell('i-uses', 'Going', ofLimit(e.count, e.limit)), cell('i-more', 'Repeats', e.repeats), cell('i-more', 'Starts', when.format(e.startsAt)))))));
    picks.count();
  }
  const load = () => api(path).then(draw, (error) => say('Failed to Load', { detail: error.message, bad: true }));

  /** One event, with who signed up and what can still be done about it. */
  async function openOne(number) {
    const content = h('div', { className: 'giveaway' });
    let close;
    const fill = async () => {
      const e = await api(`${path}/${number}`);
      const act = (what, done) => async () => {
        content.inert = true;
        const isDone = await api(`${path}/${number}/${what}`, 'POST', {}).then(() => (say(done), true), (error) => say("That Didn't Work", { detail: error.message, bad: true }));
        content.inert = false;
        if (isDone && what === 'delete') close();
        await Promise.all([what !== 'delete' && fill().catch(() => {}), load()]);
      };
      const isOpen = e.status === 'open';
      const fact = (name, ...value) => h('div', {}, h('dt', {}, name), h('dd', {}, ...value));
      const people = (names) => h('ul', { className: 'entrants' }, names.map((who) => h('li', {}, who)));
      content.replaceChildren(...[
        e.description && h('div', {}, format(e.description, {})),
        h('dl', { className: 'facts' }, fact('Status', badge(e.status)), fact('Starts', when.format(e.startsAt)), fact('Ends', when.format(e.endsAt)), e.repeats && fact('Repeats', e.repeats), e.location && fact('Location', e.location), e.channel && fact('Channel', `#${e.channel}`), fact('Host', e.host)),
        h('div', { className: 'link-buttons' },
          isOpen && isInside && h('button', { type: 'button', className: 'button', onclick: () => (close(), openForm(e)) }, 'Edit'),
          e.url && h('a', { className: 'button plain', href: e.url, target: '_blank', rel: 'noreferrer' }, 'Open in Discord'),
          isOpen && e.repeats && h('button', { type: 'button', className: 'button plain', onclick: () => ask({ title: 'Skip This Date?', text: `${when.format(e.startsAt)} is cancelled, and the next date is posted. Everyone who is going is notified.`, yes: 'Skip Date', onyes: act('skip', 'Date Skipped') }) }, 'Skip This Date'),
          isOpen && h('button', { type: 'button', className: 'button plain', onclick: () => ask({ title: 'Cancel the Event?', text: `Everyone who is going is notified.${e.repeats ? ' It no longer repeats.' : ''} This can't be undone.`, yes: 'Cancel Event', onyes: act('cancel', 'Event Cancelled') }) }, 'Cancel Event'),
          h('button', { type: 'button', className: 'button danger', onclick: () => ask({ title: 'Delete the Event?', text: sayFirst(1, isOpen ? 1 : 0), yes: 'Delete', onyes: act('delete', 'Event Deleted') }) }, 'Delete')),
        ...e.lists.flatMap((list) => [h('h3', {}, `${list.name} (${ofLimit(list.people.length, list.limit)})`), list.people.length ? people(list.people) : h('p', { className: 'soft' }, 'Nobody yet')]),
      ].filter(Boolean));
      return e;
    };
    try {
      const { name } = await fill();
      close = openSheet({ title: name, content });
    } catch (error) {
      say('Failed to Load', { detail: error.message, bad: true });
    }
  }

  /** e: the event to change. Without one, it is new. */
  function openForm(e) {
    const values = { ...newItem(first.fields), ...structuredClone(e?.values ?? first.values) };
    const ids = { ...e?.names, ...Object.fromEntries([[me.user.id, me.user.name], ...server.roles.map((r) => [r.id, r.name]), ...server.channels.map((c) => [c.id, c.name])]) };
    const feed = h('div', { className: 'discord-feed' });
    let [run, timer] = [0, 0];
    async function preview() {
      const id = ++run;
      const look = await api(`${path}/preview${e ? `/${e.number}` : ''}`, 'POST', values).catch(() => null);
      // While something is still being typed wrong, the last good one stays.
      if (look && id === run) feed.replaceChildren(message(look, ids));
    }
    const form = drawForm(first.fields, values, { changed: () => (clearTimeout(timer), (timer = setTimeout(preview, 300))) }).map((s) => s.element);
    preview();
    const button = h('button', { type: 'button', className: 'button', onclick: async () => {
      button.disabled = true;
      try {
        await api(e ? `${path}/${e.number}/edit` : path, 'POST', values);
        close();
        say(e ? 'Event Saved' : 'Event Created');
        load();
      } catch (error) {
        say(e ? 'Not Saved' : 'Not Created', { detail: error.message, bad: true });
      }
      button.disabled = false;
    } }, e ? 'Save Event' : 'Create Event');
    const close = openSheet({ title: e ? 'Edit Event' : 'New Event', className: 'new-giveaway', content: [...form, h('h3', {}, 'Preview'), h('div', { className: 'discord' }, feed)], foot: button });
  }

  draw(first);
  enter(box, { y: 0 });
  return { status, tools: h('div', { className: 'link-buttons' }, picks.button, isInside && h('button', { type: 'button', className: 'button', 'aria-haspopup': 'dialog', onclick: () => openForm() }, icon('plus'), 'New Event')), body: h('div', { className: 'tickets-view' }, box) };
}
