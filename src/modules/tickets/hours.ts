// When administrators are there to answer, in the server's time zone.
import { DAY, MINUTE } from '../../core/time.ts';
import { zoneOf } from '../../core/zone.ts';
import type { Desk } from './channel.ts';
import type { TicketSettings } from './settings.ts';

const DAYS: Record<string, number[]> = { every: [0, 1, 2, 3, 4, 5, 6], weekdays: [1, 2, 3, 4, 5], weekends: [0, 6] };

export function isOpen(hours: TicketSettings['hours'], zone: string, at: number) {
  // What the clocks there show, as if it were UTC.
  const local = new Date(`${new Date(at).toLocaleString('sv', { timeZone: zone })}Z`);
  const [day, minute] = [local.getUTCDay(), local.getUTCHours() * 60 + local.getUTCMinutes()];
  return hours.some(({ days, opens, closes }) => {
    const on = DAYS[days] ?? [Number(days)];
    const [from, to] = [Number(opens), Number(closes)];
    if (from < to) return on.includes(day) && minute >= from && minute < to;
    // Past midnight, or all day long if both are the same. The morning belongs to the day before.
    return (on.includes(day) && minute >= from) || (on.includes((day + 6) % 7) && minute < to);
  });
}

/** When administrators are back, or null if they are there now. */
export function awayUntil({ settings, store, guild }: Desk, now = Date.now()) {
  if (!settings.hoursOn || !settings.hours.length) return null;
  const zone = zoneOf(store, guild.id);
  if (isOpen(settings.hours, zone, now)) return null;
  // The clocks of every time zone are full at a quarter of an hour.
  const step = 15 * MINUTE;
  for (let at = Math.ceil(now / step) * step; at <= now + 8 * DAY; at += step) if (isOpen(settings.hours, zone, at)) return at;
  return null;
}
