import type { Guild, GuildMember } from 'discord.js';
import { hasAccess, isAdmin } from '../../core/dashboard.ts';
import { HttpError } from '../../core/http.ts';
import { log } from '../../core/log.ts';
import type { PageRequest } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import { DAY } from '../../core/time.ts';
import { ranking, type Desk } from './count.ts';
import { invites } from './data.ts';

const MOST = 100;
/** The longest that Discord allows, in seconds. 0 is forever. */
const WEEK = 604_800;

/** The server's invites. null: Discord doesn't say. */
async function linksOf(desk: Desk & { guild: Guild }) {
  const { guild, store } = desk;
  const data = invites(store);
  if (!guild.members.me?.permissions.has('ManageGuild')) return null;
  const found = await guild.invites.fetch({ cache: false }).catch(() => null);
  if (!found) return null;
  const stayed = data.stayed(guild.id);
  const makerOf = (i: { code: string; inviterId: string | null }) => data.makerOf(guild.id, i.code) ?? i.inviterId;
  const names = await namesOf(desk, [...found.values()].map(makerOf));
  const list = [...found.values()].map((i) => ({
    code: i.code, by: nameOf(names, makerOf(i)), channel: i.channel?.name ?? null, uses: i.uses ?? 0, maxUses: i.maxUses || null, expiresAt: i.expiresTimestamp, stayed: stayed.get(i.code) ?? 0, isCustom: false,
  }));
  const custom = guild.vanityURLCode ? await guild.fetchVanityData().catch(() => null) : null;
  if (custom?.code) list.push({ code: custom.code, by: null, channel: null, uses: custom.uses, maxUses: null, expiresAt: null, stayed: stayed.get(custom.code) ?? 0, isCustom: true });
  return list.sort((a, b) => b.uses - a.uses);
}

/** The bot makes it, but it counts for whoever asked. */
async function create({ guild, store }: Desk & { guild: Guild }, member: GuildMember, { channel: id, age, uses }: Record<string, unknown>) {
  const isUpTo = (value: unknown, most: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most;
  if (!isUpTo(age, WEEK) || !isUpTo(uses, 100)) throw new HttpError(400, 'Maximum Uses must be a whole number from 0 to 100.');
  const channel = guild.channels.cache.get(String(id));
  if (!channel || !('createInvite' in channel)) throw new HttpError(400, 'Select a channel.');
  if (!channel.permissionsFor(guild.members.me!)?.has(['ViewChannel', 'CreateInstantInvite'])) throw new HttpError(403, `The bot needs the View Channel and Create Invite permissions in #${channel.name}.`);
  const { code } = await channel.createInvite({ maxAge: age, maxUses: uses, unique: true, reason: `Created by ${member.user.username}` });
  invites(store).made(guild.id, code, member.id);
  log(store, guild, 'invites', { title: 'Invite Created', action: `Invite ${code}`, who: member, channelId: channel.id });
  return { code };
}

/** The Invites page: the leaderboard, whom someone invited, and every invite there is. */
export async function answer(desk: Desk & { guild: Guild }, { member, method, path: [what, id = ''], query, body }: PageRequest) {
  const { guild, store, settings } = desk;
  const data = invites(store);
  const isManager = hasAccess(store, member);
  if (what && !isManager) throw new HttpError(404, 'Not found.');
  if (method === 'POST' && what === 'links') {
    if (!isAdmin(member)) throw new HttpError(403, 'Only administrators can create invites.');
    return create(desk, member, await body());
  }
  if (method === 'DELETE' && what === 'links') {
    if (!isAdmin(member)) throw new HttpError(403, 'Only administrators can delete invites.');
    if (!/^[\w-]{2,32}$/.test(id)) throw new HttpError(404, 'Not found.');
    await guild.invites.delete(id, `Deleted by ${member.user.username}`).catch((error) => {
      // It ran out or someone else was faster, which is just as well.
      if (error?.code !== 10006) throw new HttpError(403, "Discord didn't allow it. The bot needs the Manage Server permission.");
    });
    log(store, guild, 'invites', { title: 'Invite Deleted', action: `Invite ${id}`, who: member });
    return {};
  }
  if (method !== 'GET') throw new HttpError(404, 'Not found.');
  if (what === 'links') return { links: await linksOf(desk), canManage: isAdmin(member) };
  if (what === 'by') {
    const found = data.invitedBy(guild.id, id, settings, MOST);
    const names = await namesOf(desk, found.map((i) => i.user_id));
    return { people: found.map((i) => ({ name: nameOf(names, i.user_id), code: i.code, joinedAt: i.joined_at, status: i.status })) };
  }
  if (what) throw new HttpError(404, 'Not found.');
  const days = Math.min(365, Math.max(0, Math.trunc(Number(query.get('days'))) || 0));
  const all = await ranking(desk, guild, days);
  const names = await namesOf(desk, all.slice(0, MOST).map((s) => s.id));
  return { isManager, total: all.length, entries: all.slice(0, MOST).map((s) => ({ ...s, name: nameOf(names, s.id) })), unknown: isManager ? data.unknown(guild.id, days ? Date.now() - days * DAY : 0) : 0 };
}
