// Charts of days: the one on the overview, and a module's report.
import { ask } from './data.js';
import { clamp, h, mine } from './dom.js';
import { enter, isQuiet } from './motion.js';
import { segments } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attributes, ...children) => {
  const element = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attributes)) element.setAttribute(k, v);
  element.append(...children);
  return element;
};
const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const month = new Intl.DateTimeFormat(undefined, { month: 'short' });
const dayRange = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
/**
 * A soft line with a point and a date for each day, under its title. Point at a day to read it. perDay: [{ at, to, count }], where `to` is
 * the last day of a point that stands for several. unit: one, and more than one. isLevel: how many there are, not how many came.
 */
export function dayChart(name, unit, perDay, { isLevel } = {}) {
  const [W, H, n] = [640, 150, perDay.length];
  const counts = perDay.map((d) => d.count);
  const low = isLevel ? Math.max(0, Math.min(...counts) - Math.max(2, (Math.max(...counts) - Math.min(...counts)) / 2)) : 0;
  const most = (Math.max(low + 4, ...counts) - low) * 1.15;
  // Every day has a column of its own with its point in the middle, and half a column stays free at both ends (.spark-days has the same).
  const points = perDay.map((d, i) => [((i + 1) / (n + 1)) * W, H - 6 - ((d.count - low) / most) * (H - 20)]);
  // Smooth, and never past the highest and lowest day.
  const d = `M0 ${points[0][1]}${points.map(([x, y], i) => (i ? `C${(x + points[i - 1][0]) / 2} ${points[i - 1][1]} ${(x + points[i - 1][0]) / 2} ${y} ${x} ${y}` : `L${x} ${y}`)).join('')}L${W} ${points.at(-1)[1]}`;
  const tenths = (count) => Math.round(count * 10) / 10;
  const total = tenths(isLevel ? counts.at(-1) : counts.reduce((sum, count) => sum + count, 0));
  const of = (count) => unit[tenths(count) === 1 ? 0 : 1];
  const usual = `${of(total)}, ${dayRange.formatRange(perDay[0].at, perDay.at(-1).to ?? perDay.at(-1).at)}`;
  const number = h('strong', {}, total.toLocaleString());
  const label = h('span', { className: 'soft' }, usual);
  const dots = points.map(([x, y]) => {
    const dot = h('i', { className: 'spark-point' });
    Object.assign(dot.style, { left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });
    return dot;
  });
  // More dates than fit are left out evenly, counted from today.
  const apart = Math.ceil(n / 14);
  const days = perDay.map((p, i) => h('span', { className: (n - 1 - i) % apart ? 'unsaid' : '' }, h('small', {}, (p.to ? month : weekday).format(p.at)), h('b', {}, new Date(p.at).getDate())));
  let lit = -1;
  const at = (i) => {
    if (i === lit) return;
    for (const list of [dots, days]) (list[lit]?.classList.remove('lit'), list[i]?.classList.add('lit'));
    lit = i;
    number.textContent = (i < 0 ? total : tenths(perDay[i].count)).toLocaleString();
    label.textContent = i < 0 ? usual : `${of(perDay[i].count)}, ${perDay[i].to ? dayRange.formatRange(perDay[i].at, perDay[i].to) : dayName.format(perDay[i].at)}`;
  };
  const line = svg('path', { d, class: 'spark-line', pathLength: 1 });
  const under = (e) => { const box = chart.getBoundingClientRect(); at(clamp(Math.floor(((e.clientX - box.left) / box.width) * (n + 1) - 0.5), 0, n - 1)); };
  const chart = h('div', { className: `spark${n > 14 ? ' many' : ''}`, tabIndex: 0, role: 'group', 'aria-label': `${name} per day. Use the left and right arrow keys.`, onpointerdown: under, onpointermove: under, onpointerleave: () => at(-1), onblur: () => at(-1), onkeydown: (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) (e.preventDefault(), at(lit < 0 ? (by > 0 ? 0 : n - 1) : clamp(lit + by, 0, n - 1)));
  } },
    // The area goes on under the dates, down to the edge of the card.
    h('div', { className: 'spark-plot' }, svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('path', { d: `${d}V${H * 2}H0Z`, class: 'spark-area' }), line), dots),
    h('div', { className: 'spark-days' }, days));
  if (!isQuiet()) {
    line.animate([{ strokeDasharray: '0 1' }, { strokeDasharray: '1 0' }], { duration: 480, easing: 'cubic-bezier(.3, 0, .1, 1)' });
    dots.forEach((dot, i) => dot.animate([{ scale: 0 }, { scale: 1 }], { duration: 260, delay: 40 + i * 12, fill: 'backwards', easing: 'cubic-bezier(.3, 1.7, .5, 1)' }));
  }
  chart.style.setProperty('--days', n);
  return h('section', { className: 'pulse', 'data-in': '' }, h('div', { className: 'pulse-words' }, h('h2', {}, name), h('p', { 'aria-live': 'polite' }, number, ' ', label)), chart);
}

// The long ones are whole weeks, so that every point stands for as many days.
const PERIODS = [['7', '7 Days'], ['30', '30 Days'], ['91', '3 Months'], ['364', '1 Year']].map(([value, label]) => ({ value, label }));
// A day has no time zone here: it is the server's.
const dayOf = (day) => new Date(`${day}T00:00`).getTime();

/** What a module has counted: its numbers, a chart of the one that is picked, and who is at the top. Asked for once it is looked at. */
export function reportView(module) {
  let days = mine.get('report-days', '30');
  let open = 0;
  let asked = 0;
  const box = h('div', { className: 'report' });
  const ghost = () => [h('div', { className: 'pulse pulse-ghost' }, h('span', { className: 'bone' }), h('span', { className: 'bone' }))];
  function draw({ since, charts }) {
    const { label, unit, points, isLevel, tops = [] } = charts[open];
    const figure = (chart, i) => h('button', { type: 'button', className: 'figure', 'aria-pressed': String(i === open), onclick: () => {
      open = i;
      draw({ since, charts });
      box.querySelectorAll('.figure')[i].focus({ preventScroll: true });
    } }, h('span', {}, chart.label), h('strong', {}, chart.value), chart.note && h('small', {}, chart.note));
    box.replaceChildren(...[
      h('div', { className: 'figures', role: 'group', 'aria-label': 'Statistics' }, charts.map(figure)),
      dayChart(label, unit, points.map(({ from, to, value }) => ({ at: dayOf(from), ...(to !== from && { to: dayOf(to) }), count: value })), { isLevel }),
      since > points[0].from && h('p', { className: 'soft since' }, `Counting since ${new Date(dayOf(since)).toLocaleDateString(undefined, { dateStyle: 'long' })}.`),
      tops.length > 0 && h('div', { className: 'tops' }, tops.map(({ title, rows }) => h('section', { className: 'group' }, h('div', { className: 'section-head' }, h('h2', {}, title)),
        rows.length ? h('ol', {}, rows.map(({ name, value, share }) => h('li', { style: `--share: ${share}` }, h('span', { 'data-clip': '' }, name), h('b', {}, value)))) : h('p', { className: 'nothing' }, 'Nothing yet.')))),
    ].filter(Boolean));
  }
  async function load() {
    const turn = ++asked;
    if (!box.querySelector('.figures')) box.replaceChildren(...ghost());
    try {
      const found = await ask(`modules/${module.id}/report?days=${days}`);
      if (turn !== asked) return;
      if (!found.since) return box.replaceChildren(h('p', { className: 'nothing' }, module.enabled ? 'Nothing yet.' : `Install ${module.name} to start counting.`));
      draw(found);
      enter(box, { y: 0 });
    } catch (error) {
      if (turn === asked) box.replaceChildren(h('p', { className: 'nothing' }, error.message));
    }
  }
  const period = segments({ label: 'Period', value: days, options: PERIODS, onchange: (value) => (mine.set('report-days', (days = value)), load()) });
  const view = h('div', { className: 'report-page' }, period, box);
  new IntersectionObserver(([{ isIntersecting }], watch) => isIntersecting && (watch.disconnect(), load())).observe(view);
  return view;
}
