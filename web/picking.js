// Checkboxes in front of the rows of a list, and the button that deletes what is selected.
import { api } from './data.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { ask, say } from './ui.js';

/** What is said before something with a message in Discord is deleted. open: how many of them are still going on. */
export function farewell(what, count, open, state = 'still running') {
  const running = open && (count === 1 ? ` It is ${state}.` : ` ${open.toLocaleString()} of them ${open === 1 ? 'is' : 'are'} ${state}.`);
  return `${count === 1 ? 'Its message' : 'Their messages'} and ${what} are deleted too.${running || ''} This can't be undone.`;
}

/**
 * box: what the rows are in. names: one and many of them. title and text: what is asked first, for the selected ids.
 * why: said about those that couldn't be deleted. hint: shown at a row that can't be selected.
 */
export function picker({ path, box, names: [one, many], title, text, why, hint, load }) {
  /** Only what is shown can be selected, so nothing is deleted unseen. */
  const chosen = new Set();
  /** Numbers, or codes for what has no number. */
  const idOf = new WeakMap();
  const boxes = () => [...box.querySelectorAll('.ticket-pick:not(.ticket-top) > .ticket-tick input:not(:disabled)')];
  const tick = (label, props) => h('label', { className: 'ticket-tick', ...(props.disabled && { 'data-tip': hint }) }, h('input', { type: 'checkbox', 'aria-label': label, ...props }));
  const pick = (id, isOn) => chosen[isOn ? 'add' : 'delete'](id);
  const everyone = tick('Select All', { onchange: (e) => {
    for (const one of boxes()) (one.checked = e.target.checked, pick(idOf.get(one), one.checked));
    count();
  } });
  const button = h('button', { type: 'button', className: 'button danger', hidden: true, onclick: () => {
    const ids = [...chosen];
    const isOne = ids.length === 1;
    ask({ title: isOne ? title(ids[0]) : `Delete ${ids.length} ${many}?`, text: text(ids), yes: 'Delete', sign: 'trash', onyes: async () => {
      button.disabled = true;
      try {
        const { deleted } = await api(`${path}/delete`, 'POST', { ids });
        const left = ids.length - deleted;
        say(isOne && deleted ? `${one} Deleted` : `${deleted} ${deleted === 1 ? one : many} Deleted`, left ? { detail: `${left} couldn't be deleted. ${why}`, bad: true } : undefined);
      } catch (error) {
        say('Not Deleted', { detail: error.message, bad: true });
      }
      button.disabled = false;
      load();
    } });
  } }, icon('trash'), 'Delete');
  function count() {
    const all = boxes().length;
    button.hidden = !chosen.size;
    Object.assign(everyone.firstChild, { checked: chosen.size > 0 && chosen.size === all, indeterminate: chosen.size > 0 && chosen.size < all, disabled: !all });
  }
  return {
    button, count,
    clear: () => chosen.clear(),
    top: (head) => h('div', { className: 'ticket-pick ticket-top' }, everyone, head),
    line(id, label, row, disabled = false) {
      const box = tick(`Select ${label}`, { disabled, onchange: (e) => (pick(id, e.target.checked), count()) });
      idOf.set(box.firstChild, id);
      return h('div', { className: 'ticket-pick' }, box, row);
    },
  };
}
