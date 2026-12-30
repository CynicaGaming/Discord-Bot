/** A level, and the XP that this one level takes. */
export type Point = [level: number, xp: number];
/** growth: how many percent more each level takes than the one before it, on the exponential curve. */
export type Curve = { curve: string; levelXp: number; growth: number; curvePoints?: readonly Point[] };

/**
 * A line through every point, without dips or bumps between them. After the last one it goes on as steeply as it got there,
 * but never down, because there is no highest level. web/steps.js draws the same line.
 */
function through(points: readonly Point[]) {
  const n = points.length;
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangents = points.map((_, i) =>
    i === 0 ? slopes[0]
    : i === n - 1 ? slopes[n - 2]
    : slopes[i - 1] * slopes[i] <= 0 ? 0
    : (2 * slopes[i - 1] * slopes[i]) / (slopes[i - 1] + slopes[i]));
  const at = (x: number) => {
    const i = Math.max(0, points.findIndex(([px]) => px >= x) - 1);
    const [[x0, y0], [x1, y1]] = [points[i], points[i + 1]];
    const w = x1 - x0;
    const t = (x - x0) / w;
    return (2 * t ** 3 - 3 * t ** 2 + 1) * y0 + (t ** 3 - 2 * t ** 2 + t) * w * tangents[i] + (-2 * t ** 3 + 3 * t ** 2) * y1 + (t ** 3 - t ** 2) * w * tangents[i + 1];
  };
  return { at, after: Math.max(0, tangents[n - 1]) };
}

/** What every level up to the last point takes in total. Asked for with every message, so it's worked out once per curve. */
const known = new WeakMap<readonly Point[], { sums: number[]; after: number }>();
function sumsOf(points: readonly Point[]) {
  const found = known.get(points);
  if (found) return found;
  const { at, after } = through(points);
  const sums = [0];
  for (let level = 1; level <= points.at(-1)![0]; level++) sums.push(sums[level - 1] + Math.max(1, Math.round(at(level))));
  const made = { sums, after };
  known.set(points, made);
  return made;
}

/** All the XP it takes to reach a level from nothing. */
export function xpFor({ curve, levelXp, growth, curvePoints }: Curve, level: number) {
  if (curve === 'linear') return levelXp * level;
  if (curve === 'custom' && curvePoints && curvePoints.length > 1) {
    const { sums, after } = sumsOf(curvePoints);
    const last = sums.length - 1;
    if (level <= last) return sums[level];
    const more = level - last;
    return sums[last] + Math.round(more * curvePoints.at(-1)![1] + (after * more * (more + 1)) / 2);
  }
  return Math.round((levelXp * ((1 + growth / 100) ** level - 1)) / (growth / 100));
}

export function levelAt(curve: Curve, xp: number) {
  if (curve.curve === 'linear') return Math.floor(xp / curve.levelXp);
  // Halves its way there, since a flat curve can have millions of levels.
  let [low, high] = [0, 1];
  while (xpFor(curve, high) <= xp) [low, high] = [high, high * 2];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (xpFor(curve, middle) <= xp) low = middle;
    else high = middle;
  }
  return low;
}
