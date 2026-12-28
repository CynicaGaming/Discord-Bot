// Lists that are put in order by hand. The row is lifted, tilts and follows with a little lag, and the others spring out of its way.
// The grip works with a finger, the whole row with a mouse, and the arrow keys on the grip.
import { isQuiet, SPRING } from './motion.js';

/**
 * box holds the rows. move(from, to) changes the order and draws the rows again. rows: which of its children are rows.
 */
export function sortable(box, { rows = '.entry', move }) {
  const all = () => [...box.querySelectorAll(`:scope > ${rows}`)];
  let busy = false;

  box.addEventListener('dragstart', (e) => e.preventDefault());
  box.addEventListener('pointerdown', (event) => {
    const row = event.target.closest(rows);
    const grip = event.target.closest('.grip');
    if (event.button || busy || !row || row.parentElement !== box || all().length < 2) return;
    // Buttons and switches in the row keep working, and a finger on the row scrolls.
    if (!grip && (event.pointerType === 'touch' || event.target.closest('button, input, .switch'))) return;
    if (grip) event.preventDefault();
    start(event, row, grip ? 2 : 7);
  });
  box.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    const row = e.target.closest(rows);
    if (!by || !e.target.closest('.grip') || !row) return;
    const from = all().indexOf(row);
    if (!all()[from + by]) return;
    e.preventDefault();
    settle(from, from + by, null);
    all()[from + by].querySelector('.grip').focus();
  });

  /** Changes the order and lets every row slide from where it was. */
  function settle(from, to, held) {
    const before = all().map((r) => r.getBoundingClientRect().top);
    if (from !== to) move(from, to);
    const order = before.map((_, i) => i);
    order.splice(to, 0, ...order.splice(from, 1));
    all().forEach((r, i) => {
      if (isQuiet()) return;
      const wasAt = held && i === to ? held : { top: before[order[i]], tilt: 0 };
      const by = wasAt.top - r.getBoundingClientRect().top;
      if (Math.abs(by) < 0.5 && !wasAt.tilt) return;
      const [easing, duration] = i === to ? SPRING.pop : SPRING.slide;
      r.animate([{ transform: `translateY(${by}px) rotate(${wasAt.tilt}deg) scale(${held && i === to ? 1.02 : 1})`, zIndex: i === to ? 2 : 1 }, { transform: 'none', zIndex: i === to ? 2 : 1 }], { duration, easing });
    });
  }

  function start(event, row, slack) {
    const list = all();
    const from = list.indexOf(row);
    const places = list.map((r) => ({ top: r.offsetTop, height: r.offsetHeight }));
    const step = places[from].height + (places[1].top - places[0].top - places[0].height);
    let page = box;
    while (page && !(page.scrollHeight > page.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(page).overflowY))) page = page.parentElement;
    const scrolled = page?.scrollTop ?? 0;
    const stop = new AbortController();
    const signal = { signal: stop.signal };
    let [on, to, aim, at, tilt, frame, y] = [false, from, 0, 0, 0, 0, event.clientY];

    function follow() {
      const edge = page && page.getBoundingClientRect();
      // Near an edge the page scrolls along.
      if (edge) page.scrollTop += y < edge.top + 70 ? -9 : y > edge.bottom - 110 ? 9 : 0;
      aim = Math.max(places[0].top - places[from].top - 14, Math.min(places.at(-1).top + places.at(-1).height - places[from].top - places[from].height + 14, y - event.clientY + (page?.scrollTop ?? 0) - scrolled));
      const speed = aim - at;
      at += speed * (isQuiet() ? 1 : 0.34);
      tilt += ((isQuiet() ? 0 : -2.2 + Math.max(-3, Math.min(3, speed * 0.09))) - tilt) * 0.2;
      row.style.transform = `translateY(${at}px) rotate(${tilt}deg) scale(1.02)`;
      const middle = places[from].top + at + places[from].height / 2;
      const next = places.reduce((best, p, i) => (Math.abs(p.top + p.height / 2 - middle) < Math.abs(places[best].top + places[best].height / 2 - middle) ? i : best), from);
      if (next !== to) {
        to = next;
        list.forEach((other, i) => other !== row && (other.style.translate = i > from && i <= to ? `0 ${-step}px` : i < from && i >= to ? `0 ${step}px` : '0 0'));
      }
      frame = requestAnimationFrame(follow);
    }
    function end(keep) {
      stop.abort();
      cancelAnimationFrame(frame);
      if (!on) return;
      busy = false;
      const held = { top: row.getBoundingClientRect().top, tilt };
      // The others already stand where they will be, so only the row has a way to go.
      box.classList.remove('sorting');
      row.classList.remove('dragging');
      for (const r of list) r.style.translate = r.style.transform = '';
      const target = keep ? to : from;
      if (target !== from) move(from, target);
      const now = all()[target];
      if (!isQuiet()) now.animate([{ transform: `translateY(${held.top - now.getBoundingClientRect().top}px) rotate(${tilt}deg) scale(1.02)`, zIndex: 2 }, { transform: 'none', zIndex: 2 }], { duration: SPRING.pop[1], easing: SPRING.pop[0] });
      // Letting go isn't a click on what is under the pointer.
      const swallow = (e) => (e.preventDefault(), e.stopPropagation());
      addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', swallow, { capture: true }), 50);
    }
    addEventListener('pointermove', (e) => {
      y = e.clientY;
      if (on || Math.abs(y - event.clientY) < slack) return;
      on = busy = true;
      row.classList.add('dragging');
      box.classList.add('sorting');
      getSelection().removeAllRanges();
      frame = requestAnimationFrame(follow);
    }, signal);
    addEventListener('pointerup', () => end(true), signal);
    addEventListener('pointercancel', () => end(false), signal);
    addEventListener('keydown', (e) => e.key === 'Escape' && (e.preventDefault(), end(false)), signal);
  }
}
