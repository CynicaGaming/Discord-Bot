// Checkboxes in front of the rows of a list, and the button that deletes what is selected.
import { api } from './data.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { ask, say } from './ui.js';

/** What is said before something with a message in Discord is deleted. open: how many of them are still running. */
export function farewell(what, count, open) {
  const running = open && (count === 1 ? ' It is still running.' : ` ${open.toLocaleString()} of them ${open === 1 ? 'is' : 'are'} still running.`);
  return `${count === 1 ? 'Its message' : 'Their messages'} and ${what} are deleted too.${running || ''} This can't be undone.`;
}

/**
 * box: what the rows are in. names: one and many of them. title and text: what is asked first, for the selected numbers.
 * why: said about those that couldn't be deleted. hint: shown at a row that can't be selected.
 */
export function picker({ path, box, names: [one, many], title, text, why, hint, load }) {
  /** Only what is shown can be selected, so nothing is deleted unseen. */
  const chosen = new Set();
  const boxes = () => [...box.querySelectorAll('.ticket-pick:not(.ticket-top) > .ticket-tick input:not(:disabled)')];
  const tick = (label, props) => h('label', { className: 'ticket-tick', ...(props.disabled && { 'data-tip': hint }) }, h('input', { type: 'checkbox', 'aria-label': label, ...props }));
  const pick = (number, isOn) => chosen[isOn ? 'add' : 'delete'](number);
  const everyone = tick('Select All', { onchange: (e) => {
    for (const one of boxes()) (one.checked = e.target.checked, pick(Number(one.value), one.checked));
    count();
  } });
  const button = h('button', { type: 'button', className: 'button danger', hidden: true, onclick: () => {
    const numbers = [...chosen];
    const isOne = numbers.length === 1;
    ask({ title: isOne ? title(numbers[0]) : `Delete ${numbers.length} ${many}?`, text: text(numbers), yes: 'Delete', sign: 'trash', onyes: async () => {
      button.disabled = true;
      try {
        const { deleted } = await api(`${path}/delete`, 'POST', { numbers });
        const left = numbers.length - deleted;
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
    line: (number, label, row, disabled = false) => h('div', { className: 'ticket-pick' }, tick(`Select ${label}`, { value: number, disabled, onchange: (e) => (pick(number, e.target.checked), count()) }), row),
  };
}
