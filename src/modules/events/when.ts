// Times as people type them, and when an event comes again. Both on the clocks of the server.
import { parseLength } from '../../core/time.ts';
import { asIfIn, clockIn } from '../../core/zone.ts';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Such as "friday 8pm", "tomorrow 20:00", "2026-12-31 20:00", "8:30 pm" or "2h" from now. null if it isn't a time. */
export function momentOf(text: string, zone: string, now = Date.now()): number | null {
  const typed = text.trim().toLowerCase();
  const length = parseLength(typed.replace(/^in\s+/, ''));
  if (length) return now + length;
  const found = /^(?:(today|tomorrow|[a-z]{3,9}|\d{4}-\d{1,2}-\d{1,2})(?:,?\s+(?:at\s+)?|t))?(\d{1,2})(?::(\d\d))?\s*(am|pm)?$/.exec(typed);
  if (!found) return null;
  const [, day, h, m, half] = found;
  // "8" alone could be anything.
  if (!m && !half) return null;
  let hour = Number(h);
  const minute = Number(m ?? 0);
  if (minute > 59 || (half ? hour < 1 || hour > 12 : hour > 23)) return null;
  if (half) hour = (hour % 12) + (half === 'pm' ? 12 : 0);

  const today = clockIn(zone, now);
  const at = (days: number) => asIfIn(zone, Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, hour, minute));
  if (!day) return at(0) > now ? at(0) : at(1);
  if (day === 'today') return at(0);
  if (day === 'tomorrow') return at(1);
  if (/^\d/.test(day)) return readClock(`${day.split('-').map((part) => part.padStart(2, '0')).join('-')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, zone);
  const weekday = DAYS.findIndex((name) => name.startsWith(day));
  if (weekday < 0) return null;
  const ahead = (weekday - today.getUTCDay() + 7) % 7;
  return ahead || at(0) > now ? at(ahead) : at(7);
}

/** What the website's date field holds, such as 2026-12-31T20:00. */
export function readClock(text: string, zone: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(text)) return null;
  const utc = Date.parse(`${text}Z`);
  // February 30 would become March 2.
  if (Number.isNaN(utc) || new Date(utc).toISOString().slice(0, 16) !== text) return null;
  return asIfIn(zone, utc);
}

/** When it comes again, at the same time of day. day: of the month it was first on, so the 31st doesn't become the 28th for good. */
export function nextOf(starts: number, repeats: string, day: number, zone: string) {
  const c = clockIn(zone, starts);
  const [year, month, date] = [c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate()];
  const on = (m: number, d: number) => asIfIn(zone, Date.UTC(year, m, d, c.getUTCHours(), c.getUTCMinutes()));
  if (repeats !== 'monthly') return on(month, date + ({ daily: 1, weekly: 7, biweekly: 14 }[repeats] ?? 7));
  return on(month + 1, Math.min(day, new Date(Date.UTC(year, month + 2, 0)).getUTCDate()));
}
