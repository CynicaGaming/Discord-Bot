// Outlines that CSS can't draw everywhere yet: corners with a bite taken out, and bars that make way for what is open.

/** A path through these points, each with its own roundness: [x, y, radius]. Bends inward and outward alike. */
export function round(points) {
  const n = points.length;
  const parts = points.map(([x, y, wanted = 0], i) => {
    const [px, py] = points[(i + n - 1) % n];
    const [qx, qy] = points[(i + 1) % n];
    const [a, b] = [Math.hypot(px - x, py - y) || 1, Math.hypot(qx - x, qy - y) || 1];
    const [ux, uy, vx, vy] = [(px - x) / a, (py - y) / a, (qx - x) / b, (qy - y) / b];
    const half = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy))) / 2;
    const slope = Math.tan(half);
    // Never more than half of the shorter side, so neighbors always fit.
    const reach = Math.min(slope > 100 ? 0 : wanted / slope, a / 2, b / 2);
    const r = reach * slope;
    const f = (v) => +v.toFixed(2);
    return `${i ? 'L' : 'M'}${f(x + ux * reach)} ${f(y + uy * reach)}${r > 0.05 && r < 5000 ? `A${f(r)} ${f(r)} 0 0 ${ux * vy - uy * vx < 0 ? 1 : 0} ${f(x + vx * reach)} ${f(y + vy * reach)}` : ''}`;
  });
  return `${parts.join('')}Z`;
}

/** How far the middle of a round button is from the corner it bites into. */
export const biteAt = (r) => r * Math.SQRT2;
/** A box with a round bite in its top corner. r: the radius of the bite. */
export function bitten(w, h, { r, corner = 'right', radius = 16, flat = false }) {
  const c = biteAt(r);
  const low = flat ? 0 : radius;
  // Where the bite meets the sides, it turns as softly as the corners do.
  const turn = Math.min(r, radius);
  return corner === 'right'
    ? round([[0, 0, radius], [w - c, 0, turn], [w - 2 * c, c, r], [w - c, 2 * c, r], [w, c, turn], [w, h, low], [0, h, low]])
    : round([[0, c, turn], [c, 2 * c, r], [2 * c, c, r], [c, 0, turn], [w, 0, radius], [w, h, low], [0, h, low]]);
}

const NS = 'http://www.w3.org/2000/svg';
/**
 * Gives an element an outline of any shape, behind what is in it. draw(width, height) returns the path.
 * The color is a drawn path. A blur behind it is a layer of its own, since browsers sometimes forget to clip one.
 */
export function skin(element, draw) {
  const fill = document.createElement('i');
  fill.className = 'skin';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'skin-edge');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(NS, 'path');
  svg.append(line);
  element.prepend(fill, svg);
  const paint = () => {
    const [w, h] = [element.offsetWidth, element.offsetHeight];
    if (!w || !h) return;
    const d = draw(w, h);
    fill.style.clipPath = `path("${d}")`;
    line.setAttribute('d', d);
  };
  new ResizeObserver(paint).observe(element);
  paint();
  return paint;
}
