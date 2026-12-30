// When administrators are there to answer, in the server's time zone.
import { DAY, MINUTE } from '../../core/time.ts';
import { clockIn, includesDay, zoneOf } from '../../core/zone.ts';
import type { Desk } from './channel.ts';
import type { TicketSettings } from './settings.ts';

export function isOpen(hours: TicketSettings['hours'], zone: string, at: number) {
  const local = clockIn(zone, at);
  const [day, minute] = [local.getUTCDay(), local.getUTCHours() * 60 + local.getUTCMinutes()];
  return hours.some(({ days, opens, closes }) => {
    const [from, to] = [Number(opens), Number(closes)];
    if (from < to) return includesDay(days, day) && minute >= from && minute < to;
    // Past midnight, or all day long if both are the same. The morning belongs to the day before.
    return (includesDay(days, day) && minute >= from) || (includesDay(days, (day + 6) % 7) && minute < to);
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
