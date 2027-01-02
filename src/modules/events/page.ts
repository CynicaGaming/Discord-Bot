import type { GuildMember } from 'discord.js';
import { describeButtons } from '../../core/embed.ts';
import { HttpError } from '../../core/http.ts';
import type { PageRequest } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import { HOUR } from '../../core/time.ts';
import { minuteIn, nameOfZone, zoneOf } from '../../core/zone.ts';
import { asInput, cancel, create, edit, find, lineup, readEvent, remove, removeAll, urlOf } from './actions.ts';
import { events } from './data.ts';
import { announcement, goingTo, lineupOf, type Desk } from './post.ts';
import { eventFields, repeatOf } from './settings.ts';

/** The Events page: all of them, one with its sign-ups, and what administrators can do. */
export async function answer(desk: Desk, { member, method, path: [id = '', what], body }: PageRequest & { member: GuildMember }) {
  const { store, guild, settings } = desk;
  const data = events(store);
  const zone = zoneOf(store, guild.id);
  const soon = () => minuteIn(zone, Math.ceil(Date.now() / HOUR) * HOUR + 24 * HOUR).replace(' ', 'T');
  if (method === 'POST') {
    const input = await body();
    if (id === 'preview') {
      // Drawn while someone is still typing, so what is missing is filled in.
      const filled = { ...input, name: String(input.name ?? '').trim() || 'Event', starts: input.starts || soon() };
      const before = what ? find(desk, Number(what)) : undefined;
      const { channel, ...read } = readEvent(desk, member, filled, { before, enabled: false });
      const e = { ...read, guild_id: guild.id, number: 0, host_id: member.id, channel_id: channel ?? '', message_id: null, native_id: null, reminded: 0, status: 'open' as const };
      const message = announcement(desk, e, before ? lineup(desk, before) : lineupOf(e, []));
      return { content: message.content, embed: message.embeds[0] && 'toJSON' in message.embeds[0] ? message.embeds[0].toJSON() : null, buttons: describeButtons(message).map(({ options, ...b }) => b) };
    }
    if (id === 'delete') return removeAll(desk, input.ids, member);
    if (!id) return { number: (await create(desk, member, input)).number };
    if (what === 'edit') await edit(desk, Number(id), member, input);
    else if (what === 'skip' || what === 'cancel') await cancel(desk, Number(id), member, what === 'cancel');
    else if (what === 'delete') await remove(desk, Number(id), member);
    else throw new HttpError(404, 'Not found.');
    return {};
  }
  if (method !== 'GET' || what) throw new HttpError(404, 'Not found.');
  if (id) {
    const e = find(desk, Number(id));
    const people = lineup(desk, e);
    const names = await namesOf(desk, [e.host_id, ...people.spots.flatMap((s) => [...s.going, ...s.waiting]), ...people.maybe, ...people.no]);
    const named = (ids: string[]) => ids.map((who) => nameOf(names, who));
    return {
      number: e.number, name: e.name, description: e.description, location: e.location, status: e.status, startsAt: e.starts_at, endsAt: e.ends_at, repeats: e.repeats === 'never' ? null : repeatOf(e.repeats), limit: e.limited, url: urlOf(e) ?? null,
      host: nameOf(names, e.host_id), channel: guild.channels.cache.get(e.channel_id)?.name ?? null, values: asInput(desk, e), names: Object.fromEntries([...names.keys()].map((who) => [who, nameOf(names, who)])),
      lists: [
        ...people.spots.map((s) => ({ name: s.name, limit: s.limit, people: named(s.going) })),
        { name: 'Waitlist', limit: 0, people: named(people.spots.flatMap((s) => s.waiting)) }, { name: 'Maybe', limit: 0, people: named(people.maybe) }, { name: "Can't Go", limit: 0, people: named(people.no) },
      ].filter((list, i) => i < people.spots.length || list.people.length),
    };
  }
  return {
    fields: { ...eventFields, starts: { ...eventFields.starts, help: `Time zone: ${nameOfZone(zone)}` } }, values: { channel: settings.channel, starts: soon() },
    entries: data.list(guild.id, 200).map((e) => ({ number: e.number, name: e.name, status: e.status, startsAt: e.starts_at, repeats: e.repeats === 'never' ? '' : repeatOf(e.repeats), count: goingTo(lineup(desk, e)).length, limit: e.limited })),
  };
}
