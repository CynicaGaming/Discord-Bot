export type Curve = { curve: string; levelXp: number };

/** How much more each level takes than the one before it, on the exponential curve. */
const GROWTH = 1.1;

/** All the XP it takes to reach a level from nothing. */
export const xpFor = ({ curve, levelXp }: Curve, level: number) =>
  curve === 'linear' ? levelXp * level : Math.round((levelXp * (GROWTH ** level - 1)) / (GROWTH - 1));

export function levelAt(curve: Curve, xp: number) {
  if (curve.curve === 'linear') return Math.floor(xp / curve.levelXp);
  let level = 0;
  while (xpFor(curve, level + 1) <= xp) level++;
  return level;
}
