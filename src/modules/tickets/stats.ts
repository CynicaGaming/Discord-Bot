import { EmbedBuilder } from 'discord.js';
import type { Ticket } from './data.ts';

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function duration(ms: number) {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'Under a minute';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.round(minutes / 1440)} days`;
}

const count = (values: (string | number)[]) => {
  const totals = new Map<string | number, number>();
  for (const value of values) totals.set(value, (totals.get(value) ?? 0) + 1);
  return [...totals].sort((a, b) => b[1] - a[1]);
};

export function statsEmbed(tickets: Ticket[], days: number, timezone: string, targets: Map<string, number>) {
  const replied = tickets.filter((t) => t.first_reply_at);
  const closed = tickets.filter((t) => t.closed_at);
  const rated = tickets.filter((t) => t.rating);
  const embed = new EmbedBuilder().setTitle(`Tickets In The Last ${days === 1 ? 'Day' : `${days} Days`}`).setColor(0xf2b84b);
  const field = (name: string, value: string, inline = true) => embed.addFields({ name, value, inline });

  field('Opened', `${tickets.length}`);
  field('Closed', `${closed.length}`);
  if (replied.length) field('Usual First Reply', duration(median(replied.map((t) => t.first_reply_at! - t.opened_at))));
  if (closed.length) field('Usual Time To Close', duration(median(closed.map((t) => t.closed_at! - t.opened_at))));
  // Only tickets that were answered or are already late. A new one isn't a miss yet.
  const targeted = tickets.flatMap((t) => {
    const target = (targets.get(t.type_id) ?? 0) * 60_000;
    const took = (t.first_reply_at ?? Date.now()) - t.opened_at;
    return target && (t.first_reply_at || (t.status === 'open' && took > target)) ? [took <= target] : [];
  });
  if (targeted.length) field('Answered In Time', `${Math.round((100 * targeted.filter(Boolean).length) / targeted.length)}%`);
  if (rated.length) field('Rating', `${(rated.reduce((sum, t) => sum + t.rating!, 0) / rated.length).toFixed(1)} ★ from ${rated.length}`);

  const types = count(tickets.map((t) => t.type_name)).slice(0, 5);
  if (types.length) field('By Type', types.map(([name, n]) => `${name}: ${n}`).join('\n'), false);
  const staff = count(tickets.flatMap((t) => t.claimed_by ?? [])).slice(0, 10);
  if (staff.length) {
    const line = ([id, n]: [string | number, number]) => {
      const scores = rated.filter((t) => t.claimed_by === id).map((t) => t.rating!);
      return `<@${id}>: ${n}${scores.length ? `, ${(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)} ★` : ''}`;
    };
    field('Claimed By', staff.map(line).join('\n'), false);
  }
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' });
  const busiest = count(tickets.map((t) => hour.format(t.opened_at))).slice(0, 3);
  if (busiest.length) field('Busiest Hours', busiest.map(([h, n]) => `${h}:00 (${n})`).join(', '), false);
  return embed;
}
