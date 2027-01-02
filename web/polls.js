// The Polls page: all of them, the results of one, and starting, ending and deleting.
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
const badge = (status) => h('span', { className: `badge${status === 'open' ? ' counted' : ''}` }, status === 'open' ? 'Open' : 'Ended');
const counted = (n) => `${n.toLocaleString()} ${n === 1 ? 'vote' : 'votes'}`;

/** Asks the bot, and returns what draws the page. */
export async function openPage(address) {
  const path = address.split('/').slice(0, 3).join('/');
  const first = await api(path);
  return () => {
    const { status, tools, body } = view(path, first);
    return outside('Polls', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Polls'), status), tools), h('div', { 'data-in': '' }, body));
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
    path, box, names: ['Poll', 'Polls'], load: () => load(), why: 'Check the logs, then try again.', title: () => 'Delete the Poll?',
    text: (numbers) => farewell('votes', numbers.length, shown.filter((x) => numbers.includes(x.number) && x.status === 'open').length),
  });
  function draw({ entries }) {
    shown = entries;
    picks.clear();
    const open = entries.filter((p) => p.status === 'open').length;
    status.textContent = `${entries.length.toLocaleString()} ${entries.length === 1 ? 'poll' : 'polls'}${open ? `, ${open} open` : ''}`;
    if (!entries.length) {
      picks.count();
      return box.replaceChildren(h('div', { className: 'tickets' }, h('div', { className: 'empty' }, icon('polls'), h('strong', {}, 'No polls yet'))));
    }
    box.replaceChildren(h('div', { className: 'tickets giveaway-list' },
      picks.top(h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['Question', 'Status', 'Votes', 'Top Choice', 'Ends'].map((n) => h('span', {}, n)))),
      entries.map((p) => picks.line(p.number, p.question, h('button', { type: 'button', className: 'ticket-row', 'aria-haspopup': 'dialog', onclick: () => openOne(p.number) },
        h('strong', { className: 'i-name' }, p.question), badge(p.status), cell('i-uses', 'Votes', p.count.toLocaleString()), cell('i-more', 'Top Choice', p.leading.join(', ')), cell('i-more', 'Ends', p.endsAt && when.format(p.endsAt)))))));
    picks.count();
  }
  const load = () => api(path).then(draw, (error) => say('Failed to Load', { detail: error.message, bad: true }));

  /** One poll, with its results and what can still be done about it. */
  async function openOne(number) {
    const content = h('div', { className: 'giveaway' });
    let close;
    const fill = async () => {
      const p = await api(`${path}/${number}`);
      const act = (what, done) => async () => {
        content.inert = true;
        const isDone = await api(`${path}/${number}/${what}`, 'POST', {}).then(() => (say(done), true), (error) => say("That Didn't Work", { detail: error.message, bad: true }));
        content.inert = false;
        if (isDone && what === 'delete') close();
        await Promise.all([what !== 'delete' && fill().catch(() => {}), load()]);
      };
      const isOpen = p.status === 'open';
      const fact = (name, ...value) => h('div', {}, h('dt', {}, name), h('dd', {}, ...value));
      const [allowed, ignored] = p.roles;
      content.replaceChildren(...[
        p.description && h('div', {}, format(p.description, {})),
        h('dl', { className: 'facts' }, fact('Status', badge(p.status)), p.channel && fact('Channel', `#${p.channel}`), fact('Host', p.host), fact('Started', when.format(p.startedAt)), fact(isOpen ? 'Ends' : 'Ended', p.endsAt ? when.format(p.endsAt) : 'When an administrator ends it'),
          fact('Multiple Choices', p.multiple ? 'Yes' : 'No'), fact('Anonymous Votes', p.anonymous ? 'Yes' : 'No'), isOpen && p.hidden && fact('Results', 'Hidden until it ends'),
          allowed.length > 0 && fact('Allowed Roles', allowed.join(', ')), ignored.length > 0 && fact('Ignored Roles', ignored.join(', '))),
        h('div', { className: 'link-buttons' },
          isOpen && h('button', { type: 'button', className: 'button', onclick: () => ask({ title: 'End the Poll?', text: "Nobody can vote afterwards. This can't be undone.", yes: 'End Poll', sign: 'check', bad: false, onyes: act('end', 'Poll Ended') }) }, 'End Poll'),
          h('a', { className: 'button plain', href: p.url, target: '_blank', rel: 'noreferrer' }, 'Open in Discord'),
          h('button', { type: 'button', className: 'button danger', onclick: () => ask({ title: 'Delete the Poll?', text: farewell('votes', 1, isOpen ? 1 : 0), yes: 'Delete', onyes: act('delete', 'Poll Deleted') }) }, 'Delete')),
        h('h3', {}, counted(p.total).replace('v', 'V')),
        h('ol', { className: 'poll-results' }, p.choices.map(({ name, count, share, voters }) => h('li', {},
          h('div', { className: 'poll-bar', style: `--share: ${share}` }, h('span', {}, format(name, {})), h('b', {}, `${Math.round(share * 100)}% (${count.toLocaleString()})`)),
          voters?.length > 0 && h('ul', { className: 'entrants' }, voters.map((who) => h('li', {}, who)), count > voters.length && h('li', {}, `${(count - voters.length).toLocaleString()} more`))))),
      ].filter(Boolean));
      return p;
    };
    try {
      const { question } = await fill();
      close = openSheet({ title: question, content });
    } catch (error) {
      say('Failed to Load', { detail: error.message, bad: true });
    }
  }

  function openNew() {
    const values = { ...newItem(first.fields), ...structuredClone(first.values) };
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
        say('Poll Started');
        load();
      } catch (error) {
        say('Not Started', { detail: error.message, bad: true });
      }
      button.disabled = false;
    } }, 'Start Poll');
    const close = openSheet({ title: 'New Poll', className: 'new-giveaway', content: [...form, h('h3', {}, 'Preview'), h('div', { className: 'discord' }, feed)], foot: button });
  }

  draw(first);
  enter(box, { y: 0 });
  // The form offers the server's channels, which are only known inside its dashboard.
  const isInside = server?.id === path.split('/')[1];
  return { status, tools: h('div', { className: 'link-buttons' }, picks.button, isInside && h('button', { type: 'button', className: 'button', 'aria-haspopup': 'dialog', onclick: openNew }, icon('plus'), 'New Poll')), body: h('div', { className: 'tickets-view' }, box) };
}
