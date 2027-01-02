// A form in a sheet, with one button that sends it. What is wrong stays next to where it is, and nothing typed is lost by accident.
import { markProblem } from './form.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { openSheet } from './ui.js';

/** read: what is in the form now. submit: sends it, and throws if it is refused. done: what follows, with the answer. */
export function formSheet({ yes, content, read, submit, done, ...more }) {
  const before = JSON.stringify(read());
  const words = h('span', {});
  const problem = h('p', { className: 'form-problem', role: 'alert', hidden: true }, icon('warning'), words);
  const body = h('div', { oninput: () => (problem.hidden = true) }, content);
  const button = h('button', { type: 'button', className: 'button', onclick: async () => {
    button.disabled = true;
    problem.hidden = true;
    try {
      const answer = await submit();
      close();
      done(answer);
    } catch (error) {
      if (!markProblem(body, error.message)) {
        words.textContent = error.message;
        problem.hidden = false;
      }
    }
    button.disabled = false;
  } }, yes);
  const close = openSheet({ ...more, content: body, foot: [problem, button], isDirty: () => JSON.stringify(read()) !== before });
}
