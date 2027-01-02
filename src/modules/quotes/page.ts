import type { Guild, GuildMember } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { HttpError } from '../../core/http.ts';
import { named } from '../../core/log.ts';
import type { PageRequest } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import { isStaff } from '../../core/staff.ts';
import { dayIn, zoneOf } from '../../core/zone.ts';
import { LONGEST, LONGEST_NAME, save, searchMembers, sourceOf, timeOf, type Desk } from './actions.ts';
import { quotes, type Quote } from './data.ts';
import { change, drop, dropAll } from './manage.ts';

/** What someone typed in the form on the website. Nothing in it is trusted. */
async function filled(guild: Guild, input: Record<string, unknown>) {
  const [text, source, date] = ['text', 'source', 'date'].map((key) => (typeof input[key] === 'string' ? (input[key] as string) : ''));
  if (text.trim().length > LONGEST) throw new FormError(`A quote can have at most ${LONGEST} characters.`);
  if (source.trim().length > LONGEST_NAME) throw new FormError(`Source can have at most ${LONGEST_NAME} characters.`);
  return { text, author: await sourceOf(guild, source), date };
}

/** The Quotes page. Every member of the server reads it, and may do there what they may in Discord. */
export async function answer({ guild, ...desk }: Desk & { guild: Guild }, { member, method, path: [id = '', ...rest], query, body }: PageRequest) {
  const { settings, store } = desk;
  const zone = zoneOf(store, guild.id);
  if (rest.length) throw new HttpError(404, 'Not found.');
  if (method === 'GET' && id === 'sources') {
    if (!isAllowed(settings, member) && !isStaff(store, member)) throw new HttpError(404, 'Not found.');
    const found = await searchMembers(guild, query.get('q')?.trim().slice(0, LONGEST_NAME) ?? '');
    return { sources: found.map((m: GuildMember) => ({ name: m.displayName, username: m.user.username })) };
  }
  if (method === 'POST' && id === 'delete') return dropAll(desk, member, (await body()).ids);
  if (method === 'POST' && !id) {
    const { text, author, date } = await filled(guild, await body());
    const { quote, problem } = await save(desk, member, text, author, timeOf(zone, date, Date.now()), settings.channel);
    return { number: quote.number, problem: problem && `It ${named(guild, problem)}` };
  }
  if (id && method === 'PUT') {
    const { text, author, date } = await filled(guild, await body());
    change(desk, member, Number(id), text, author, date);
    return {};
  }
  if (id && method === 'DELETE') {
    drop(desk, member, Number(id));
    return {};
  }
  if (id || method !== 'GET') throw new HttpError(404, 'Not found.');
  const { total, quotes: found } = quotes(store).find(guild.id, query.get('q')?.trim().slice(0, 100) ?? '', Math.max(0, Math.trunc(Number(query.get('skip'))) || 0));
  const nameOf = (who: string | null, name: string) => guild.members.cache?.get(who ?? '')?.displayName ?? name;
  return {
    total, canAdd: isAllowed(settings, member), canManage: isStaff(store, member),
    entries: found.map((q: Quote) => ({ number: q.number, text: q.text, source: nameOf(q.author_id, q.author_name), by: nameOf(q.by_id, q.by_name), day: dayIn(zone, q.at) })),
  };
}
