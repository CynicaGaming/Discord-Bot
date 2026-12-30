// What each level takes, as src/modules/levels/curve.ts works it out. A test compares the two.

/** A line through every point, without dips or bumps between them. After the last it goes on as steeply as it got there, but never down. */
export function through(points) {
  const n = points.length;
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangents = points.map((_, i) => (i === 0 ? slopes[0] : i === n - 1 ? slopes.at(-1) : slopes[i - 1] * slopes[i] <= 0 ? 0 : (2 * slopes[i - 1] * slopes[i]) / (slopes[i - 1] + slopes[i])));
  const [endX, endY] = points.at(-1);
  const after = Math.max(0, tangents.at(-1));
  const line = (x) => {
    if (x > endX) return endY + (x - endX) * after;
    const i = Math.max(0, points.findIndex(([px]) => px >= x) - 1);
    const [[x0, y0], [x1, y1]] = [points[i], points[i + 1]];
    const w = x1 - x0;
    const t = (x - x0) / w;
    return (2 * t ** 3 - 3 * t ** 2 + 1) * y0 + (t ** 3 - 2 * t ** 2 + t) * w * tangents[i] + (-2 * t ** 3 + 3 * t ** 2) * y1 + (t ** 3 - t ** 2) * w * tangents[i + 1];
  };
  return Object.assign(line, { after });
}

/** How much XP a level takes with these settings: a function from the level. */
export function costOf({ curve, levelXp, growth, curvePoints }) {
  if (curve === 'custom' && curvePoints?.length > 1) {
    const line = through(curvePoints);
    return (level) => Math.max(1, Math.round(line(level)));
  }
  return curve === 'linear' ? () => levelXp : (level) => Math.round(levelXp * (1 + growth / 100) ** (level - 1));
}
