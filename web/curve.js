// The XP curve, drawn by hand: drag a point, click the line for another, or start from a ready one.
import { clamp, h, isPhone } from './dom.js';
import { icon } from './icons.js';
import { isQuiet } from './motion.js';
import { costOf, through } from './steps.js';
import { segments } from './ui.js';

// There is no highest level. These are only how far the drawing goes.
const REACH = [50, 100, 200];
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attributes = {}, ...children) => {
  const element = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attributes)) element.setAttribute(k, v);
  element.append(...children);
  return element;
};
const cost = costOf;
/** The most XP a level can take. The same as in src/core/form.ts. */
const MOST = 1e9;
const nice = (n) => { const p = 10 ** Math.floor(Math.log10(n)); return Math.ceil((n / p) * 2) / 2 * p; };
const short = (n) => (n >= 1e12 ? `${+(n / 1e12).toFixed(1)}T` : n >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : Math.round(n).toLocaleString());
const time = (minutes) => (minutes < 90 ? `${Math.max(1, Math.round(minutes))} min` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} hours` : minutes < 730 * 1440 ? `${Math.round(minutes / 1440)} days` : `${short(minutes / 525600)} years`);

export function curveEditor(settings, changed) {
  const least = isPhone() ? 310 : 640;
  const [H, L, R, T, B] = isPhone() ? [230, 46, 12, 16, 30] : [300, 52, 16, 18, 34];
  let W = least;
  let top = 0;
  /** How the height follows the XP: 1 is evenly. Less gives the low levels more room, or a steep curve would hide them all at the bottom. */
  let bend = 1;
  const lastPoint = () => (settings.curve === 'custom' ? settings.curvePoints.at(-1)[0] : 0);
  let LAST = REACH.find((r) => r >= lastPoint()) ?? lastPoint();
  let level = 20;
  let held = -1;
  let pressed = { i: -1, at: 0 };
  /** The point whose XP can be typed. */
  let picked = 0;
  const x = (l) => L + ((l - 1) / (LAST - 1)) * (W - L - R);
  const y = (v) => H - B - (Math.max(0, v) / top) ** bend * (H - T - B);
  /** The XP at a height, from 0 at the bottom to 1. */
  const xpAt = (height) => top * clamp(height, 0, 1) ** (1 / bend);
  const levelAt = (px) => clamp(1 + ((px - L) / (W - L - R)) * (LAST - 1), 1, LAST);

  const grid = s('g', { class: 'curve-grid' });
  const area = s('path', { class: 'curve-area' });
  const line = s('path', { class: 'curve-line' });
  const beyond = s('path', { class: 'curve-line beyond' });
  const hair = s('line', { class: 'curve-hair', y1: T, y2: H - B });
  const dot = s('circle', { class: 'curve-dot', r: 5 });
  const knobs = s('g');
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'curve', role: 'group', 'aria-label': 'XP Curve' }, grid, area, beyond, line, hair, dot, knobs);
  const facts = h('dl', { className: 'curve-facts', 'aria-live': 'polite' });
  const kinds = segments({ label: 'Start From', value: settings.curve, options: [{ value: 'linear', label: 'Linear' }, { value: 'exponential', label: 'Exponential' }, { value: 'custom', label: 'Custom' }], onchange: (v) => {
    if (v === 'custom') own();
    settings.curve = v;
    fly();
    changed();
  } });
  const reach = segments({ label: 'Show Levels Up To', value: LAST, options: REACH.map((r) => ({ value: r, label: String(r) })), onchange: (v) => {
    LAST = v;
    level = Math.min(level, LAST);
    fly();
  } });
  const after = h('p', { className: 'help curve-after' });
  const hint = h('p', { className: 'help' });
  const which = h('span', {});
  const unit = h('span', { className: 'soft' });
  const first = h('input', { type: 'text', inputMode: 'numeric', 'aria-label': 'XP for Level 1', oninput: () => {
    const typed = Number(first.value.replace(/\D/g, '')) || 0;
    if (settings.curve === 'custom') settings.curvePoints[picked][1] = clamp(typed, 1, MOST);
    if (settings.curve !== 'custom' || !picked) settings.levelXp = clamp(typed, 10, 100000);
    fly(true);
    changed();
  } });
  const growth = h('input', { type: 'text', inputMode: 'numeric', 'aria-label': 'Growth per Level, in Percent', oninput: () => {
    settings.growth = clamp(Number(growth.value.replace(/\D/g, '')) || 0, 1, 20);
    fly(true);
    changed();
  } });
  const growing = h('label', { className: 'curve-first' }, h('span', {}, 'Growth'), growth, h('span', { className: 'soft' }, '%'));
  /** Turns the curve that is shown into points that can be moved. */
  function own() {
    const now = cost(settings);
    // A steep one takes more points to follow.
    if (settings.curve !== 'custom') settings.curvePoints = (bend < 1 ? [1, LAST * 0.17, LAST * 0.33, LAST * 0.5, LAST * 0.67, LAST * 0.83, LAST] : [1, LAST * 0.3, LAST * 0.6, LAST * 0.8]).map(Math.round).map((l) => [l, Math.min(MOST, now(l))]);
  }
  const point = (e) => {
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return [levelAt(at.x), xpAt((H - B - at.y) / (H - T - B))];
  };
  function setPoint(i, l, v) {
    const p = settings.curvePoints;
    picked = i;
    const lowest = i ? p[i - 1][0] + 1 : 1;
    const highest = Math.min(LAST, i < p.length - 1 ? p[i + 1][0] - 1 : LAST);
    p[i] = [i === 0 ? 1 : Math.round(clamp(l, lowest, highest)), Math.round(clamp(v, 1, Math.min(top, MOST)))];
    if (i === 0) settings.levelXp = clamp(p[0][1], 10, 100000);
    kinds.set('custom');
    settings.curve = 'custom';
    level = p[i][0];
    draw();
    changed();
  }
  function knob(i) {
    const [l, v] = settings.curvePoints[i];
    const isEnd = i === 0 || i === settings.curvePoints.length - 1;
    const g = s('g', { class: `curve-knob${held === i ? ' held' : ''}${picked === i ? ' picked' : ''}`, tabindex: 0, role: 'slider', 'aria-label': `Level ${l}${isEnd ? '' : ', Delete removes it'}`, 'aria-valuenow': v, 'aria-valuetext': `${v} XP`, transform: `translate(${x(l)} ${y(v)})` }, s('circle', { r: 22, class: 'curve-reach' }), s('circle', { r: 9 }));
    g.addEventListener('focus', () => pick(i));
    g.addEventListener('keydown', (e) => {
      const step = (to) => { const next = xpAt((v / top) ** bend + to / 100) - v; return to * Math.max(1, Math.abs(next)); };
      const by = { ArrowUp: [0, step(1)], ArrowDown: [0, step(-1)], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (by) (e.preventDefault(), setPoint(i, l + by[0], v + by[1]), knobs.children[i]?.focus());
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isEnd) (e.preventDefault(), drop(i));
    });
    return g;
  }
  function pick(i) {
    if (picked === i) return;
    picked = i;
    [...knobs.children].forEach((k, at) => k.classList.toggle('picked', at === i));
    level = settings.curvePoints[i][0];
    name();
    mark();
  }
  /** What the box for the XP is about. */
  function name() {
    const [l, v] = settings.curve === 'custom' ? settings.curvePoints[picked] : [1, cost(settings)(1)];
    const isLinear = settings.curve === 'linear';
    which.textContent = isLinear ? '' : `Level ${l}`;
    which.hidden = isLinear;
    unit.textContent = isLinear ? 'XP per Level' : 'XP';
    first.setAttribute('aria-label', isLinear ? 'XP per Level' : `XP for Level ${l}`);
    if (document.activeElement !== first) first.value = v.toLocaleString();
  }
  const drop = (i) => ((picked = 0), settings.curvePoints.splice(i, 1), fly(), changed());
  svg.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.curve-knob');
    const [l, v] = point(e);
    if (g) {
      const i = [...knobs.children].indexOf(g);
      // Points are drawn again after a click, so the browser never sees two on the same one.
      const isDouble = pressed.i === i && e.timeStamp - pressed.at < 400;
      pressed = { i, at: isDouble ? 0 : e.timeStamp };
      if (isDouble && i > 0 && i < settings.curvePoints.length - 1) return drop(i);
      pick((held = i));
    } else {
      // On the line itself a new point starts, and is held right away.
      const now = cost(settings)(Math.round(l));
      if (Math.abs(y(now) - y(v)) > 22) return;
      own();
      settings.curve = 'custom';
      kinds.set('custom');
      const p = settings.curvePoints;
      if (p.length > 7 || p.some(([q]) => Math.abs(q - l) < LAST / 30)) return draw();
      held = p.findIndex(([q]) => q > l);
      if (held < 0) held = p.length;
      picked = held;
      p.splice(held, 0, [Math.round(l), Math.min(now, MOST)]);
      draw();
    }
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    const [l, v] = point(e);
    if (held >= 0) return setPoint(held, l, v);
    level = Math.round(l);
    mark();
  });
  const release = () => held >= 0 && ((held = -1), fly());
  svg.addEventListener('pointerup', release);
  svg.addEventListener('pointercancel', release);

  function mark() {
    const now = cost(settings);
    let total = 0;
    for (let l = 1; l <= level; l++) total += now(l);
    for (const [k, v] of [['x1', x(level)], ['x2', x(level)]]) hair.setAttribute(k, v);
    dot.setAttribute('cx', x(level));
    dot.setAttribute('cy', y(now(level)));
    const messages = Math.ceil(total / Math.max(1, settings.xp));
    facts.replaceChildren(...[['Level', level], ['This Level', `${short(now(level))} XP`], ['In Total', `${short(total)} XP`], ['Messages', short(messages)], ['At the Fastest', time((messages * settings.cooldown) / 60)]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
  }
  function draw() {
    const now = cost(settings);
    const d = Array.from({ length: LAST }, (_, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)} ${y(Math.min(top, now(i + 1))).toFixed(1)}`).join('');
    // Solid as far as the points go, dashed where it goes on by itself.
    const end = lastPoint() || LAST;
    const path = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i).filter((l) => l === from || now(l) <= top).map((l, i) => `${i ? 'L' : 'M'}${x(l).toFixed(1)} ${y(now(l)).toFixed(1)}`).join('');
    line.setAttribute('d', path(1, Math.min(end, LAST)));
    beyond.setAttribute('d', end < LAST ? path(end, LAST) : '');
    const more = settings.curve === 'custom' ? Math.round(through(settings.curvePoints).after) : 0;
    after.replaceChildren(h('strong', {}, 'There is no highest level. '), settings.curve === 'linear' ? 'Every level takes the same XP.' : settings.curve === 'exponential' ? `Each level takes ${settings.growth}% more XP than the one before.` : more ? `After level ${end}, each one takes ${short(more)} XP more than the one before.` : `After level ${end}, every one takes ${short(now(end))} XP.`);
    area.setAttribute('d', `${d}L${x(LAST)} ${H - B}L${x(1)} ${H - B}Z`);
    // Round numbers at about even heights.
    grid.replaceChildren(...[0, ...(bend < 1 ? [0.25, 0.5, 0.75].map((height) => nice(xpAt(height))) : [top / 2]), top].flatMap((v) => [s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { x: L - 12, y: y(v) + 4, 'text-anchor': 'end' }, short(v))]), ...[1, ...[1, 2, 3, 4, 5].map((i) => (i * LAST) / 5)].map((l) => s('text', { x: x(l), y: H - 10, 'text-anchor': 'middle' }, l === 1 ? 'Level 1' : l)));
    // Zoomed in, or on another curve, the point may not be there.
    if (settings.curve !== 'custom' || !(settings.curvePoints[picked]?.[0] <= LAST)) picked = 0;
    hint.textContent = settings.curve === 'custom' ? 'Drag a point, or select it and type its XP. Click the line to add a point, or double-click a point to remove it.' : 'Click the line to draw your own curve.';
    knobs.replaceChildren(...(settings.curve === 'custom' ? settings.curvePoints.filter(([l]) => l <= LAST).map((_, i) => knob(i)) : []));
    name();
    if (document.activeElement !== growth) growth.value = settings.growth;
    growing.hidden = settings.curve !== 'exponential';
    mark();
  }
  /** Goes over to the new scale smoothly. */
  let run = 0;
  function fly(isTyping = false) {
    const costs = Array.from({ length: LAST }, (_, i) => cost(settings)(i + 1)).sort((a, b) => a - b);
    const most = costs.at(-1);
    // Bent so that the middle one of all levels is at least a third of the way up.
    const bendTo = Math.min(1, Math.log(3) / Math.log(most / costs[LAST >> 1]) || 1);
    // Points need room to be dragged up. Without any, the curve fills the picture.
    const goal = nice(most * (settings.curve === 'custom' ? 1.18 ** (1 / bendTo) : 1.02));
    const bendFrom = top ? bend : bendTo;
    const from = top || goal;
    const id = ++run;
    const start = performance.now();
    const frame = (now) => {
      if (id !== run) return;
      const t = isQuiet() || !top ? 1 : clamp((now - start) / 420, 0, 1);
      const done = 1 - (1 - t) ** 3;
      top = from + (goal - from) * done;
      bend = bendFrom + (bendTo - bendFrom) * done;
      draw();
      if (t < 1) requestAnimationFrame(frame);
    };
    frame(start);
  }
  fly();
  // With more room it gets wider, but not taller, and its words stay as large as they are.
  new ResizeObserver(([{ contentRect }]) => {
    const next = Math.max(least, Math.round(contentRect.width * 1.1));
    if (!contentRect.width || next === W) return;
    W = next;
    requestAnimationFrame(() => (svg.setAttribute('viewBox', `0 0 ${W} ${H}`), draw()));
  }).observe(svg);
  const box = h('div', { className: 'curve-box' },
    h('div', { className: 'curve-tools' }, kinds, h('div', { className: 'curve-starts' }, h('label', { className: 'curve-first' }, which, first, unit), growing)), svg,
    h('div', { className: 'curve-tools' }, after, h('div', { className: 'curve-first curve-reaches' }, h('span', {}, 'Show Up To'), reach)), facts,
    hint);
  box.refresh = mark;
  return box;
}
