// The Quotes page: every quote in a table, and adding, editing and deleting them.
import { api, server } from './data.js';
import { h, isPhone } from './dom.js';
import { icon } from './icons.js';
import { format } from './message.js';
import { stagger } from './motion.js';
import { picker } from './picking.js';
import { outside, title } from './start.js';
import { ask, openSheet, say } from './ui.js';

// A day is the same everywhere, so it is written without a time zone.
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

/** Asks the bot, and returns what draws the page. */
export async function openPage(address) {
  const path = address.split('/').slice(0, 3).join('/');
  const first = await api(path);
  return () => {
    const { status, tools, body } = view(path, first);
    return outside('Quotes', h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title('Quotes'), status), tools), h('div', { 'data-in': '' }, body));
  };
}
/** The same, as the parts of a tab of the module. */
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(path));
}

function view(path, first) {
  let [search, shown, run, timer] = ['', 0, 0, 0];
  const status = h('p', { className: 'soft', role: 'status' });
  const rows = h('div', {});
  const cell = (name, label, value) => h('span', { className: name }, h('span', { className: 'unseen' }, `${label}: `), value);
  const picks = first.canManage && picker({
    path, box: rows, names: ['Quote', 'Quotes'], load: () => load(), why: 'Check the logs, then try again.', title: (number) => `Delete Quote ${number}?`, text: () => "This can't be undone.",
  });
  const line = (q) => (picks ? picks.line(q.number, `Quote ${q.number}`, row(q)) : row(q));
  const row = (q) => h('button', { type: 'button', className: 'ticket-row', 'aria-haspopup': 'dialog', onclick: () => openOne(q) },
    h('span', { className: 'i-rank' }, q.number), h('span', { className: 'q-text' }, q.text), cell('q-source', 'Source', q.source), cell('i-more', 'Quoted By', q.by), cell('i-more', 'Date', day.format(new Date(q.day))));
  const more = h('button', { type: 'button', className: 'button plain', onclick: () => load(shown) }, 'Show More');
  function draw({ total, entries }, skip = 0) {
    shown = skip + entries.length;
    status.textContent = `${total.toLocaleString()} ${total === 1 ? 'quote' : 'quotes'}`;
    const fresh = entries.map(line);
    if (picks && !skip) picks.clear();
    if (skip) rows.append(...fresh);
    else rows.replaceChildren(...(total ? fresh : [h('div', { className: 'empty' }, icon(search ? 'search' : 'quotes'), h('strong', {}, search ? 'No results' : 'No quotes yet'))]));
    if (skip) stagger(fresh, { y: 16, kind: 'soft' });
    more.hidden = !entries.length || shown >= total;
    if (picks) picks.count();
  }
  async function load(skip = 0) {
    const id = ++run;
    try {
      const found = await api(`${path}?${new URLSearchParams({ q: search, skip })}`);
      if (id === run) draw(found, skip);
    } catch (error) {
      if (id === run) say('Failed to Load', { detail: error.message, bad: true });
    }
  }

  function openOne(q) {
    const close = openSheet({ title: `Quote ${q.number}`, middle: !isPhone(), content: h('div', { className: 'quote-open' }, h('div', { className: 'q-full' }, format(q.text, {})),
      h('dl', { className: 'facts' }, [['Source', q.source], ['Quoted By', q.by], ['Date', day.format(new Date(q.day))]].map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))))),
    foot: first.canManage && [
      h('button', { type: 'button', className: 'button danger', onclick: () => ask({ title: `Delete Quote ${q.number}?`, text: "This can't be undone.", yes: 'Delete', sign: 'trash', onyes: () => api(`${path}/${q.number}`, 'DELETE').then(() => (close(), say('Quote Deleted'), load()), (error) => say('Not Deleted', { detail: error.message, bad: true })) }) }, icon('trash'), 'Delete'),
      h('button', { type: 'button', className: 'button', onclick: () => (close(), openForm(q)) }, 'Edit')] });
  }

  /** q: the one to change, or nothing for a new one. */
  function openForm(q) {
    const names = h('datalist', { id: 'quote-sources' });
    let wait;
    const text = h('textarea', { id: 'quote-text', maxLength: 1500, value: q?.text ?? '' });
    const source = h('input', { id: 'quote-source', type: 'text', maxLength: 70, autocomplete: 'off', placeholder: q?.source ?? '', oninput: () => {
      clearTimeout(wait);
      wait = setTimeout(async () => {
        const { sources } = await api(`${path}/sources?${new URLSearchParams({ q: source.value })}`).catch(() => ({ sources: [] }));
        names.replaceChildren(...sources.map((s) => h('option', { value: s.username }, s.name)));
      }, 250);
    } });
    source.setAttribute('list', names.id);
    const date = h('input', { id: 'quote-date', type: 'date', value: q?.day ?? '' });
    const help = (words) => h('p', { className: 'help' }, words);
    const send = h('button', { type: 'button', className: 'button', onclick: async () => {
      send.disabled = true;
      try {
        const { number, problem } = await api(q ? `${path}/${q.number}` : path, q ? 'PUT' : 'POST', { text: text.value, source: source.value, date: date.value });
        close();
        say(q ? 'Quote Saved' : `Quote ${number} Added`, problem ? { detail: problem, bad: true } : {});
        load();
      } catch (error) {
        say(q ? 'Not Saved' : 'Not Added', { detail: error.message, bad: true });
      }
      send.disabled = false;
    } }, q ? 'Save' : 'Add Quote');
    const close = openSheet({ title: q ? `Edit Quote ${q.number}` : 'New Quote', middle: !isPhone(), foot: send, content: h('div', { className: 'quote-form' },
      h('label', { htmlFor: text.id }, 'Quote'), text, h('label', { htmlFor: source.id }, 'Source'), help(q ? `Member or name. Leave empty for ${q.source}.` : 'Member or name.'), source, names, h('label', { htmlFor: date.id }, 'Date'), !q && help('Today if empty.'), date) });
    text.focus();
  }

  const input = h('input', { type: 'search', placeholder: 'Search text and sources', 'aria-label': 'Search Quotes', oninput: () => ((search = input.value.trim()), clearTimeout(timer), (timer = setTimeout(load, 300))) });
  const head = h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['Number', 'Quote', 'Source', 'Quoted By', 'Date'].map((n) => h('span', {}, n)));
  draw(first);
  return { status, tools: h('div', { className: 'link-buttons' }, picks && picks.button, first.canAdd && h('button', { type: 'button', className: 'button', 'aria-haspopup': 'dialog', onclick: () => openForm() }, icon('plus'), 'New Quote')),
    body: h('div', { className: 'tickets-view' }, h('div', { className: 'tools' }, h('span', { className: 'search-box' }, icon('search'), input)),
      h('div', { className: 'invite-list' }, h('div', { className: 'tickets quote-list' }, picks ? picks.top(head) : head, rows), more)) };
}
