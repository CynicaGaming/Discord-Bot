// A button that opens a color picker: an area for shade, a slider for hue, a code to type, and swatches.

import { toHex, toHsv, readHex } from './hsv.js';
import { h } from './lib.js';

const PRESETS = ['#ed4245', '#e67e22', '#f2b84b', '#57f287', '#1abc9c', '#3498db', '#5865f2', '#9b59b6', '#eb459e', '#ffffff', '#99aab5', '#23272a'];
const clamp = (n) => Math.min(1, Math.max(0, n));

/** groups: [[title, colors]] to offer besides the usual ones. */
export function colorField({ id, label, value, groups, onchange }) {
  // Kept apart from the color itself: gray and black have no hue, and would lose it.
  let hsv = toHsv(value);
  let panel;

  const chip = h('span', { className: 'chip' });
  const code = h('span', {});
  const button = h('button', { type: 'button', id, className: 'color', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => (panel ? close() : open()) }, chip, code);
  const box = h('div', { className: 'color-field' }, button);
  const show = () => {
    chip.style.background = value;
    code.textContent = value;
  };

  function open() {
    const thumb = h('div', { className: 'thumb', tabIndex: 0, role: 'slider', 'aria-label': 'Shade', 'aria-valuemin': 0, 'aria-valuemax': 100, onkeydown: onArrow });
    const area = h('div', { className: 'area', onpointerdown: onDrag, onpointermove: (event) => area.hasPointerCapture(event.pointerId) && onDrag(event) }, thumb);
    const hue = h('input', { type: 'range', className: 'hue', min: 0, max: 359, 'aria-label': 'Hue', oninput: () => change({ ...hsv, hue: hue.valueAsNumber }) });
    const typed = h('input', {
      maxLength: 7,
      spellcheck: false,
      autocomplete: 'off',
      'aria-label': 'Color Code',
      oninput: () => readHex(typed.value) && pick(readHex(typed.value), typed),
      onblur: () => (typed.value = value),
    });

    const draw = (source) => {
      show();
      area.style.setProperty('--hue', hsv.hue);
      thumb.style.left = `${hsv.saturation * 100}%`;
      thumb.style.top = `${(1 - hsv.value) * 100}%`;
      thumb.style.background = value;
      thumb.setAttribute('aria-valuenow', Math.round(hsv.value * 100));
      thumb.setAttribute('aria-valuetext', `Saturation ${Math.round(hsv.saturation * 100)}%, brightness ${Math.round(hsv.value * 100)}%`);
      hue.value = Math.round(hsv.hue);
      if (source !== typed) typed.value = value;
      for (const swatch of panel?.querySelectorAll('.swatches button') ?? []) swatch.setAttribute('aria-pressed', swatch.title === value);
    };
    const set = (next, source) => {
      value = next;
      draw(source);
      onchange(value);
    };
    function change(next) {
      hsv = next;
      set(toHex(hsv.hue, hsv.saturation, hsv.value));
    }
    function pick(hex, source) {
      const next = toHsv(hex);
      hsv = next.saturation ? next : { ...next, hue: hsv.hue };
      set(hex, source);
    }
    function onDrag(event) {
      if (event.button > 0) return;
      event.preventDefault();
      if (event.type === 'pointerdown') area.setPointerCapture(event.pointerId);
      thumb.focus();
      const { left, top, width, height } = area.getBoundingClientRect();
      change({ ...hsv, saturation: clamp((event.clientX - left) / width), value: clamp(1 - (event.clientY - top) / height) });
    }
    function onArrow(event) {
      const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? [];
      if (x === undefined) return;
      event.preventDefault();
      const step = event.shiftKey ? 0.1 : 0.01;
      change({ ...hsv, saturation: clamp(hsv.saturation + x * step), value: clamp(hsv.value + y * step) });
    }

    const swatches = ([title, colors]) =>
      colors.length > 0 &&
      h(
        'div',
        { role: 'group', 'aria-label': title },
        h('p', {}, title),
        h('div', { className: 'swatches' }, colors.map((color) => {
          const swatch = h('button', { type: 'button', title: color, 'aria-label': color, onclick: () => pick(color) });
          swatch.style.background = color;
          return swatch;
        })),
      );
    panel = h(
      'div',
      { className: 'color-panel', role: 'dialog', 'aria-label': `${label} Color` },
      area,
      hue,
      h(
        'div',
        { className: 'code' },
        typed,
        // Not in every browser, and only on a secure address.
        window.EyeDropper && h('button', { type: 'button', className: 'button plain', onclick: () => new EyeDropper().open().then(({ sRGBHex }) => pick(readHex(sRGBHex) ?? value), () => {}) }, 'Pick From Screen'),
      ),
      [...groups, ['Standard', PRESETS]].map(swatches),
    );
    box.append(panel);
    button.setAttribute('aria-expanded', 'true');
    draw();
    thumb.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
    document.addEventListener('pointerdown', onOutside);
    box.addEventListener('focusout', onLeave);
    box.addEventListener('keydown', onEscape);
  }

  function close() {
    document.removeEventListener('pointerdown', onOutside);
    box.removeEventListener('focusout', onLeave);
    box.removeEventListener('keydown', onEscape);
    // First, so that removing it doesn't count as leaving it.
    const old = panel;
    panel = null;
    old?.remove();
    button.setAttribute('aria-expanded', 'false');
  }
  const onOutside = (event) => !box.contains(event.target) && close();
  const onLeave = (event) => event.relatedTarget && !box.contains(event.relatedTarget) && close();
  function onEscape(event) {
    if (event.key !== 'Escape') return;
    close();
    button.focus();
  }

  show();
  return box;
}
