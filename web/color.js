// The color picker: a field for shade, a bar for hue, the exact number, and colors that are ready to use.
import { clamp, h, mine } from './dom.js';
import { icon } from './icons.js';
import { enter } from './motion.js';
import { brand, server } from './data.js';
import { readHex, toHex, toHsv } from './hsv.js';
import { colorOf, openPop } from './ui.js';

const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
/** Any CSS color as numbers from 0 to 1. */
export function toRgb(css) {
  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = css;
  pen.fillRect(0, 0, 1, 1);
  return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255);
}
const hex = (rgb) => `#${rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
/** From a color as #rrggbb to [hue, saturation, value], and back. */
const split = (color) => { const { hue, saturation, value } = toHsv(color); return [hue, saturation, value]; };
const join = ([hue, saturation, value]) => toHex(hue, saturation, value);
const rgbOf = (color) => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
const DISCORD = ['#5865f2', '#57f287', '#fee75c', '#eb459e', '#ed4245', '#ffffff', '#2b2d31', '#111214'];

/** A slider or a field that is moved by pointer and arrow keys. at(x, y) gets both from 0 to 1. */
function surface(className, label, at, keys) {
  const knob = h('i', { className: 'knob' });
  const box = h('div', { className, tabIndex: 0, role: 'slider', 'aria-label': label, onkeydown: (e) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (by) (e.preventDefault(), keys(...by));
  }, onpointerdown: (e) => {
    box.setPointerCapture(e.pointerId);
    move(e);
    box.classList.add('held');
  }, onpointermove: (e) => box.hasPointerCapture(e.pointerId) && move(e), onlostpointercapture: () => box.classList.remove('held') }, knob);
  const move = (e) => {
    const r = box.getBoundingClientRect();
    at(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1));
  };
  box.knob = knob;
  return box;
}

/** opaque: a hex color comes in and goes out, at every change. */
export function colorBoard(value, onchange, usual, auto) {
  let hsv = split(value);
  const field = surface('shade', 'Shade', (x, y) => change([hsv[0], x, 1 - y]), (x, y) => change([hsv[0], clamp(hsv[1] + x, 0, 1), clamp(hsv[2] - y, 0, 1)]));
  const bar = surface('hue', 'Hue', (x) => change([x * 359.9, hsv[1] || 0.7, hsv[2] || 0.9]), (x, y) => change([clamp(hsv[0] + (x - y) * 360, 0, 359.9), hsv[1], hsv[2]]));
  const text = h('input', { type: 'text', value, maxLength: 7, spellcheck: false, 'aria-label': 'Hex Color', oninput: () => readHex(text.value) && change(split(readHex(text.value)), true, -1, false, readHex(text.value)), onblur: () => (text.value = join(hsv)) });
  const parts = ['Red', 'Green', 'Blue'].map((name, i) => h('label', {}, h('span', {}, name[0]), h('input', { type: 'text', inputMode: 'numeric', maxLength: 3, 'aria-label': name, oninput: (e) => {
    const rgb = rgbOf(join(hsv));
    rgb[i] = clamp(Number(e.target.value) || 0, 0, 255);
    change(split(hex(rgb.map((v) => v / 255))), false, i);
  } })));
  const well = h('span', { className: 'well' });
  const swatches = (name, list) => list.length > 0 && h('div', { className: 'swatches' }, h('span', { className: 'soft' }, name), h('div', {}, list.map((c) => {
    const swatch = h('button', { type: 'button', 'aria-label': c, 'data-tip': c, onclick: () => (change(split(c), false, -1, false, c), enter(swatch, { scale: 0.7, kind: 'pop' })) });
    swatch.style.background = c;
    return swatch;
  })));
  function change(next, isTyping = false, typed = -1, isFirst = false, exact = null) {
    // Gray and black have no hue, so they keep the one that was there.
    hsv = next[1] ? next : [hsv[0], next[1], next[2]];
    const color = exact ?? join(hsv);
    const rgb = rgbOf(color);
    board.style.setProperty('--picked', color);
    board.style.setProperty('--pure', join([hsv[0], 1, 1]));
    Object.assign(field.knob.style, { left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` });
    bar.knob.style.left = `${hsv[0] / 3.6}%`;
    field.setAttribute('aria-valuetext', color);
    bar.setAttribute('aria-valuenow', Math.round(hsv[0]));
    if (!isTyping) text.value = color;
    parts.forEach((p, i) => i !== typed && (p.lastChild.value = rgb[i]));
    if (!isFirst) onchange(color);
  }
  const board = h('div', { className: 'color-board' }, field, h('div', { className: 'color-line' }, well, bar,
    'EyeDropper' in window && h('button', { type: 'button', className: 'icon-button', 'aria-label': 'Pick a Color From the Screen', 'data-tip': 'Pick a Color From the Screen', onclick: () => new EyeDropper().open().then(({ sRGBHex }) => change(split(readHex(sRGBHex) ?? value)), () => {}) }, icon('dropper'))),
  h('div', { className: 'color-numbers' }, text, ...parts),
  auto && h('button', { type: 'button', className: 'button plain small', onclick: () => (change(split(auto), false, -1, true, auto), onchange('')) }, 'Use Default Embed Color'),
  swatches('Usual', usual ? [usual] : []), swatches('Recent', mine.get('colors', [])),
  // Discord's black means that a role has no color.
  swatches('Your Roles', [...new Set(server.roles.map((r) => r.color))].filter((c) => c !== '#000000').slice(0, 24)),
  swatches('Modules', [...new Set(brand.modules.filter((m) => colorOf(m.look)).map((m) => hex(toRgb(colorOf(m.look)))))].slice(0, 15)), swatches('Discord', DISCORD));
  change(hsv, false, -1, true);
  return board;
}

/** The button for a color setting. It opens the board and shows what is picked. auto: the color that stands in for none. */
export function colorButton({ id, label, value, usual, auto, set }) {
  const name = h('span', {});
  const show = (c) => (button.style.setProperty('--picked', c || auto), (name.textContent = c || 'Default'));
  const button = h('button', { type: 'button', id, className: 'pick pick-color', 'aria-label': `${label}, ${value || 'Default'}`, onclick: () => openPop({ anchor: button, title: label, width: 312, content: colorBoard(value || auto, (c) => ((value = c), show(c), set(c)), usual, auto), onclose: () => value && mine.set('colors', [value, ...mine.get('colors', []).filter((c) => c !== value)].slice(0, 8)) }) }, h('i', { className: 'well' }), name, icon('down'));
  show(value);
  return button;
}
