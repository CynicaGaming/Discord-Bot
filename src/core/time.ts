const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const UNITS = [['year', 365 * DAY], ['month', 30 * DAY], ['day', DAY], ['hour', HOUR], ['minute', MINUTE], ['second', SECOND]] as const;

/** A length of time in its largest unit, such as "3 days". */
export function inWords(ms: number) {
  const [name, size] = UNITS.find(([, size]) => ms >= size) ?? UNITS[5];
  const n = Math.max(1, Math.floor(ms / size));
  return `${n} ${name}${n === 1 ? '' : 's'}`;
}

const SHORT: Record<string, number> = { s: SECOND, m: MINUTE, h: HOUR, d: DAY, w: 7 * DAY };

/** What someone typed as a length of time, such as "10m", "1h 30m" or "7 days", or null if it isn't one. */
export function parseLength(text: string) {
  const parts = [...text.toLowerCase().matchAll(/(\d{1,6})\s*(s|m|h|d|w)(?:ec(?:ond)?s?|in(?:ute)?s?|(?:ou)?rs?|ays?|eeks?)?(?=[\s\d,]|$)[\s,]*/g)];
  if (!parts.length || parts.map((p) => p[0]).join('') !== text.toLowerCase().trimStart()) return null;
  return parts.reduce((sum, [, n, unit]) => sum + Number(n) * SHORT[unit], 0) || null;
}
