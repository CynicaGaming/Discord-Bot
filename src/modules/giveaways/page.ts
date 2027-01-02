import type { GuildMember } from 'discord.js';
import { HttpError } from '../../core/http.ts';
import type { PageRequest } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import { cancel, end, endOf, find, pick, readNew, remove, removeAll, start, urlOf } from './actions.ts';
import { giveaways } from './data.ts';
import { announcement, type Desk } from './post.ts';
import { newFields } from './settings.ts';

const MOST = 500;

/** An announcement, for the website to draw. */
function described(message: ReturnType<typeof announcement>) {
  const [embed] = message.embeds;
  return { content: message.content, embed: embed && 'toJSON' in embed ? embed.toJSON() : null, buttons: message.components.flatMap((r) => r.toJSON().components.map((c) => ('label' in c ? { label: c.label, style: c.style } : {}))) };
}

/** The Giveaways page: all of them, one with everyone who joined, and what administrators can do. */
export async function answer(desk: Desk, { member, method, path: [id = '', what], body }: PageRequest & { member: GuildMember }) {
  const { store, guild, settings } = desk;
  const data = giveaways(store);
  if (method === 'POST') {
    const input = await body();
    if (id === 'preview') {
      // Drawn while someone is still typing, so what is missing is left out.
      const typed = readNew(desk, member, { ...input, prize: String(input.prize ?? '').trim() || 'Prize', image: /^https?:\/\/./i.test(String(input.image)) ? input.image : '' }, false);
      return described(announcement(desk, { ...typed, number: 0, host_id: member.id, status: 'open', ends_at: endOf(typed) }, 0));
    }
    if (id === 'delete') return removeAll(desk, input.numbers, member);
    if (!id) return { number: (await start(desk, member, input)).number };
    if (what === 'pick') await pick(desk, Number(id), member, typeof input.instead === 'string' ? input.instead : null);
    else if (what === 'end') await end(desk, Number(id), member);
    else if (what === 'cancel') await cancel(desk, Number(id), member);
    else if (what === 'delete') await remove(desk, Number(id), member);
    else throw new HttpError(404, 'Not found.');
    return {};
  }
  if (method !== 'GET' || what) throw new HttpError(404, 'Not found.');
  if (id) {
    const g = find(desk, Number(id));
    const [winners, entrants] = [data.winners(guild.id, g.number), data.entrants(guild.id, g.number, MOST)];
    const names = await namesOf(desk, [g.host_id, ...winners, ...entrants]);
    return {
      number: g.number, prize: g.prize, status: g.status, places: g.winners, startedAt: g.created_at, endsAt: g.ends_at, url: urlOf(g), host: nameOf(names, g.host_id), channel: guild.channels.cache.get(g.channel_id)?.name ?? null,
      winners: winners.map((who) => ({ id: who, name: nameOf(names, who) })), total: data.count(guild.id, g.number), entrants: entrants.map((who) => nameOf(names, who)),
    };
  }
  const list = data.list(guild.id, 200).map((g) => ({ ...g, won: data.winners(guild.id, g.number) }));
  const names = await namesOf(desk, list.flatMap((g) => g.won));
  return {
    fields: newFields, channel: settings.channel,
    entries: list.map((g) => ({ number: g.number, prize: g.prize, status: g.status, endsAt: g.ends_at, count: data.count(guild.id, g.number), winners: g.won.map((who) => nameOf(names, who)) })),
  };
}
