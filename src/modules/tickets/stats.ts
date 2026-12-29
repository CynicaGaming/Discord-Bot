import { EmbedBuilder } from 'discord.js';
import type { Ticket } from './data.ts';

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function duration(ms: number) {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'Less than a minute';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.round(minutes / 1440)} days`;
}

const count = (values: (string | number)[]) => {
  const totals = new Map<string | number, number>();
  for (const value of values) totals.set(value, (totals.get(value) ?? 0) + 1);
  return [...totals].sort((a, b) => b[1] - a[1]);
};

export function statsEmbed(tickets: Ticket[], days: number, targetMinutes: number, color: number) {
  const replied = tickets.filter((t) => t.first_reply_at);
  const closed = tickets.filter((t) => t.closed_at);
  const rated = tickets.filter((t) => t.rating);
  const embed = new EmbedBuilder().setTitle(`Tickets in the Last ${days === 1 ? 'Day' : `${days} Days`}`).setColor(color);
  const field = (name: string, value: string, inline = true) => embed.addFields({ name, value, inline });

  field('Opened', `${tickets.length}`);
  field('Closed', `${closed.length}`);
  if (replied.length) field('Median First Reply', duration(median(replied.map((t) => t.first_reply_at! - t.opened_at))));
  if (closed.length) field('Median Time to Close', duration(median(closed.map((t) => t.closed_at! - t.opened_at))));
  // Only tickets that were answered or are already late. A new one isn't a miss yet.
  const target = targetMinutes * 60_000;
  const targeted = tickets.flatMap((t) => {
    const took = (t.first_reply_at ?? Date.now()) - t.opened_at;
    return target && (t.first_reply_at || (t.status === 'open' && took > target)) ? [took <= target] : [];
  });
  if (targeted.length) field('Answered on Time', `${Math.round((100 * targeted.filter(Boolean).length) / targeted.length)}%`);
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
  // As timestamps, so everyone sees their own time zone.
  const busiest = count(tickets.map((t) => Math.floor((t.opened_at / 3_600_000) % 24))).slice(0, 3);
  if (busiest.length) field('Busiest Hours', busiest.map(([h, n]) => `<t:${Number(h) * 3600}:t> (${n})`).join(', '), false);
  return embed;
}
