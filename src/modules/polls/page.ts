import type { GuildMember } from 'discord.js';
import { describeButtons } from '../../core/embed.ts';
import { HttpError } from '../../core/http.ts';
import type { PageRequest } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import { end, find, readNew, remove, removeAll, start, urlOf } from './actions.ts';
import { polls } from './data.ts';
import { announcement, shareOf, type Desk } from './post.ts';
import { newFields, rulesOf } from './settings.ts';

const MOST = 500;

/** The Polls page: all of them, one with its results, and what administrators can do. */
export async function answer(desk: Desk, { member, method, path: [id = '', what], body }: PageRequest & { member: GuildMember }) {
  const { store, guild, settings } = desk;
  const data = polls(store);
  if (method === 'POST') {
    const input = await body();
    if (id === 'preview') {
      // Drawn while someone is still typing, so what is missing is filled in.
      const { choices } = input;
      const isEnough = typeof choices === 'string' && choices.split('\n').filter((line) => line.trim()).length > 1;
      const p = readNew(desk, member, { ...input, question: String(input.question ?? '').trim() || 'Question', choices: isEnough ? choices : 'First Choice\nSecond Choice' }, false);
      const message = announcement(desk, { ...p, number: 0, host_id: member.id, status: 'open' }, { voters: 0, counts: p.choices.map(() => 0) });
      const embed = message.embeds[0];
      // The choices are in the message already, so the menu stays closed.
      return { content: message.content, embed: embed && 'toJSON' in embed ? embed.toJSON() : null, buttons: describeButtons(message).map(({ options, ...b }) => b) };
    }
    if (id === 'delete') return removeAll(desk, input.numbers, member);
    if (!id) return { number: (await start(desk, member, input)).number };
    if (what === 'end') await end(desk, Number(id), member);
    else if (what === 'delete') await remove(desk, Number(id), member);
    else throw new HttpError(404, 'Not found.');
    return {};
  }
  if (method !== 'GET' || what) throw new HttpError(404, 'Not found.');
  if (id) {
    const p = find(desk, Number(id));
    const tally = data.tally(p);
    const voters = p.anonymous ? null : data.voters(p).map((ids) => ids.slice(0, MOST));
    const names = await namesOf(desk, [p.host_id, ...(voters ?? []).flat()]);
    return {
      number: p.number, question: p.question, description: p.description, status: p.status, multiple: p.multiple, anonymous: p.anonymous, hidden: p.hidden, startedAt: p.created_at, endsAt: p.ends_at, url: urlOf(p), host: nameOf(names, p.host_id), channel: guild.channels.cache.get(p.channel_id)?.name ?? null,
      roles: [p.allowedRoles, p.ignoredRoles].map((ids) => ids.map((role) => guild.roles.cache.get(role)?.name ?? 'Deleted')), total: tally.voters,
      choices: p.choices.map((name, i) => ({ name, count: tally.counts[i], share: shareOf(tally, i), voters: voters?.[i].map((who) => nameOf(names, who)) ?? null })),
    };
  }
  return {
    fields: newFields, values: { ...rulesOf(settings), channel: settings.channel },
    entries: data.list(guild.id, 200).map((p) => {
      const { voters, counts } = data.tally(p);
      const best = Math.max(...counts);
      return { number: p.number, question: p.question, status: p.status, endsAt: p.ends_at, count: voters, leading: best ? p.choices.filter((_, i) => counts[i] === best) : [] };
    }),
  };
}
