// Ban appeals: the form for a banned user, and the tab where moderators decide.
import { api, iconOf, server } from './data.js';
import { h, isPhone } from './dom.js';
import { icon } from './icons.js';
import { outside, title } from './start.js';
import { avatar, openSheet, say } from './ui.js';

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const STATUS = { open: 'Waiting', approved: 'Approved', rejected: 'Rejected' };
const badge = (status) => h('span', { className: `badge ${{ open: 'waiting', approved: 'approved', rejected: 'denied' }[status]}` }, STATUS[status]);
const facts = (rows) => h('dl', { className: 'facts' }, rows.filter(([, value]) => value).map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))));

/** For a banned user, at #appeal/<server>. */
export async function visitPage(path) {
  const found = await api(path).catch((error) => {
    if (error.status !== 404) throw error;
    return null;
  });
  return () => {
    if (!found) return outside('Ban Appeal', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Ban Appeal'), h('p', { className: 'soft' }, "You aren't banned from this server, or it doesn't accept appeals. Check that you are logged in with the banned account."))));
    const box = h('div', { className: 'appeal', 'data-in': '' });
    function draw({ canAppeal, last, againAt, longest }) {
      const text = h('textarea', { id: 'appeal-text', maxLength: longest, rows: 8 });
      const send = h('button', { type: 'button', className: 'button', onclick: async () => {
        send.disabled = true;
        try {
          draw(await api(path, 'POST', { text: text.value }));
          say('Appeal Sent');
        } catch (error) {
          say('Not Sent', { detail: error.message, bad: true });
        }
        send.disabled = false;
      } }, 'Send Appeal');
      box.replaceChildren(...[
        last && h('section', { className: 'appeal-last' }, h('div', { className: 'talk-head' }, h('strong', {}, 'Your Appeal'), badge(last.status)), h('p', { className: 'q-full' }, last.text), facts([['Sent', time.format(last.at)], ['Reason', last.reason], ['Appeal Again From', againAt && day.format(againAt)]])),
        canAppeal && h('div', { className: 'quote-form' }, h('label', { htmlFor: text.id }, 'Why should you be unbanned?'), text, h('div', { className: 'actions' }, send)),
      ].filter(Boolean));
    }
    draw(found);
    const { name } = found.server;
    return outside('Ban Appeal', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Ban Appeal'), h('p', { className: 'soft appeal-server' }, avatar(name, 'square tiny', iconOf(found.server)), name))), box);
  };
}

export async function openPage(address) {
  const path = address.split('/').slice(0, 3).join('/');
  const first = await api(path);
  return () => {
    const { status, tools, body } = view(path, first);
    return outside('Appeals', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Appeals'), status), tools), h('div', { 'data-in': '' }, body));
  };
}
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(path));
}

function view(path, first) {
  let shown = 0;
  const status = h('p', { className: 'soft', role: 'status' });
  const rows = h('div', {});
  const more = h('button', { type: 'button', className: 'button plain', onclick: () => load(shown) }, 'Show More');
  const row = (a) => h('button', { type: 'button', className: 'ticket-row', 'aria-haspopup': 'dialog', onclick: () => openOne(a) },
    h('strong', { className: 'i-name' }, a.user), h('span', { className: 'a-text' }, a.text), badge(a.status), h('span', { className: 'i-more' }, day.format(a.at)));
  function draw({ total, open, entries }, skip = 0) {
    shown = skip + entries.length;
    status.textContent = `${total.toLocaleString()} ${total === 1 ? 'appeal' : 'appeals'}${open ? `, ${open.toLocaleString()} waiting` : ''}`;
    if (skip) rows.append(...entries.map(row));
    else rows.replaceChildren(...(total ? entries.map(row) : [h('div', { className: 'empty' }, icon('user'), h('strong', {}, 'No appeals yet'))]));
    more.hidden = shown >= total || !entries.length;
  }
  const load = (skip = 0) => api(`${path}?skip=${skip}`).then((found) => draw(found, skip), (error) => say('Failed to Load', { detail: error.message, bad: true }));
  function openOne(a) {
    const reason = h('textarea', { id: 'appeal-reason', maxLength: 500, rows: 3 });
    const act = (approve) => async () => {
      try {
        await api(`${path}/${a.id}`, 'POST', { approve, reason: reason.value });
        close();
        say(approve ? 'Appeal Approved' : 'Appeal Rejected', { detail: approve ? `${a.user} is no longer banned.` : undefined });
      } catch (error) {
        say('Not Saved', { detail: error.message, bad: true });
      }
      load();
    };
    const close = openSheet({ title: a.user, middle: !isPhone(), content: h('div', { className: 'quote-open' }, h('div', { className: 'q-full' }, a.text),
      facts([['Sent', time.format(a.at)], ['Status', STATUS[a.status]], ['Decided By', a.by], ['Decided', a.decidedAt && time.format(a.decidedAt)], ['Reason', a.reason]]),
      a.status === 'open' && h('div', { className: 'quote-form' }, h('label', { htmlFor: reason.id }, 'Reason'), h('p', { className: 'help' }, 'Optional. The user can see it.'), reason)),
    foot: a.status === 'open' && [h('button', { type: 'button', className: 'button danger', onclick: act(false) }, 'Reject'), h('button', { type: 'button', className: 'button', onclick: act(true) }, 'Approve and Unban')] });
  }
  draw(first);
  const link = `${location.origin}/#appeal/${path.split('/')[1]}`;
  return { status, tools: h('button', { type: 'button', className: 'button plain', onclick: () => navigator.clipboard.writeText(link).then(() => say('Link Copied', { detail: link })) }, icon('link'), 'Copy Appeal Link'),
    body: h('div', { className: 'tickets-view' }, h('div', { className: 'invite-list' }, h('div', { className: 'tickets appeal-list' }, h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['Username', 'Appeal', 'Status', 'Sent'].map((n) => h('span', {}, n))), rows), more)) };
}
