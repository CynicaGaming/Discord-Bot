// The Leaderboard tab of Levels.
import { api, server } from './data.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { stagger } from './motion.js';
import { outside, title } from './start.js';
import { say } from './ui.js';

/** Asks the bot, and returns what draws the page. */
export async function openPage(path) {
  const first = await api(path);
  return () => {
    const { status, body } = view(path, first);
    return outside('Leaderboard', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Leaderboard'), status)), h('div', { 'data-in': '' }, body));
  };
}
/** The same, as the parts of a tab of the module. */
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(path));
}

function view(path, first) {
  let shown = 0;
  const status = h('p', { className: 'soft', role: 'status' });
  const rows = h('div', {});
  const cell = (name, label, value) => h('span', { className: name }, h('span', { className: 'unseen' }, `${label}: `), value);
  const row = (e) => h('div', { className: 'ticket-row' }, h('span', { className: 'i-rank' }, e.rank), h('span', { className: 'l-who' }, h('strong', { className: 'i-name' }, e.name), e.hasLeft && h('span', { className: 'badge' }, 'Left')),
    cell('i-counted', 'Level', e.level.toLocaleString()), cell('i-uses', 'XP', e.xp.toLocaleString()), cell('i-more', 'XP to Next Level', e.next.toLocaleString()));
  const more = h('button', { type: 'button', className: 'button plain', onclick: async () => {
    more.disabled = true;
    await api(`${path}?skip=${shown}`).then(draw, (error) => say('Failed to Load', { detail: error.message, bad: true }));
    more.disabled = false;
  } }, 'Show More');
  function draw({ total, entries }) {
    const fresh = entries.map(row);
    rows.append(...fresh);
    if (shown) stagger(fresh, { y: 16, kind: 'soft' });
    shown += entries.length;
    status.textContent = `${total.toLocaleString()} ${total === 1 ? 'member' : 'members'} with XP`;
    more.hidden = !entries.length || shown >= total;
  }
  draw(first);
  const list = first.total ? h('div', { className: 'tickets level-list' }, h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['Rank', 'Username', 'Level', 'XP', 'To Next Level'].map((n) => h('span', {}, n))), rows)
    : h('div', { className: 'tickets level-list' }, h('div', { className: 'empty' }, icon('levels'), h('strong', {}, 'No XP earned yet')));
  return { status, body: h('div', { className: 'tickets-view' }, h('div', { className: 'invite-list' }, list, more)) };
}
