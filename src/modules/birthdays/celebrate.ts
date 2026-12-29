import type { Client, Guild, GuildMember } from 'discord.js';
import { deliver } from '../../core/deliver.ts';
import { buildMessage } from '../../core/embed.ts';
import { log, logFailure } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import { roleProblem } from '../../core/roles.ts';
import type { Store } from '../../core/store.ts';
import { DAY } from '../../core/time.ts';
import { minuteIn, zoneOf } from '../../core/zone.ts';
import { birthdays, type Birthday } from './data.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;

/** Any leap year will do, so that February 29 exists. */
export const nameOf = ({ month, day }: Pick<Birthday, 'month' | 'day'>) => new Date(Date.UTC(2024, month - 1, day)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });

export function mayAdd({ allowedRoles, ignoredRoles }: Desk['settings'], member: GuildMember) {
  const has = (id: string) => member.roles.cache.has(id);
  return !ignoredRoles.some(has) && (!allowedRoles.length || allowedRoles.some(has));
}

/** The date and hour on the server's clocks. */
export function clock(store: Store, guildId: string, now: number) {
  const [year, month, day, hour] = minuteIn(zoneOf(store, guildId), now).split(/\D/).map(Number);
  return { year, month, day, hour };
}

export function greeting(desk: Desk, member: GuildMember, date: string) {
  const { guild, user } = member;
  const message = buildMessage(desk, guild.id, 'message', { user: `${user}`, username: member.displayName, avatar: member.displayAvatarURL({ size: 512 }), server: guild.name, date });
  // A tag inside an embed notifies nobody, so it also goes above it.
  if (message.embeds && desk.settings.messageText.includes('{user}')) message.content = `${user}`;
  return { ...message, allowedMentions: { users: [user.id] } };
}

const list = (ids: string[]) => ids.map((id) => `<@&${id}>`).join(' ');

/** The member, or null if they left. Any other fault is thrown, to try again later. */
const memberOf = (guild: Guild, id: string) =>
  guild.members.fetch(id).catch((error) => {
    if (error?.code === 10007) return null;
    throw error;
  });

async function celebrate(desk: Desk, guild: Guild, birthday: Birthday, now: number) {
  const { settings, store } = desk;
  const data = birthdays(store);
  const member = await memberOf(guild, birthday.userId);
  if (!member) return void data.remove(guild.id, birthday.userId);
  if (!mayAdd(settings, member)) return;
  // First, so that a fault further on can't repeat the message every minute.
  data.celebrated(guild.id, member.id, now);
  const fail = (error: unknown) => logFailure(store, guild, 'birthdays', error, { who: member });

  // Only roles they don't have yet, or they would lose one of their own afterwards. Checked again: a role may have gained powers since it was picked.
  const roles = settings.roles.filter((id) => {
    const role = guild.roles.cache.get(id);
    return role && !roleProblem(role) && !member.roles.cache.has(id);
  });
  let given = '';
  if (roles.length) {
    // Before giving them, so that they are taken again even if the bot stops right after.
    data.gave(guild.id, member.id, roles, now + DAY);
    await member.roles.add(roles, 'Birthday').then(() => (given = `Added ${list(roles)}`), fail);
  }
  await deliver(guild, member.user, settings.channel ?? '', greeting(desk, member, nameOf(birthday))).catch(fail);
  log(store, guild, 'birthdays', { title: 'Birthday Celebrated', action: given, who: member, channelId: settings.channel ?? undefined });
}

/** Takes the roles that have been given for a day. Also while the module is off. */
async function takeBack(store: Store, guild: Guild, now: number) {
  const data = birthdays(store);
  for (const { userId, roles } of data.ended(guild.id, now)) {
    const member = await memberOf(guild, userId);
    data.took(guild.id, userId);
    const left = roles.filter((id) => member?.roles.cache.has(id));
    if (!member || !left.length) continue;
    await member.roles.remove(left, 'Birthday is over').catch((error) => logFailure(store, guild, 'birthdays', error, { who: member }));
  }
}

export async function look(client: Client<true>, store: Store, stateOf: (guildId: string) => { enabled: boolean; settings: unknown }, now = Date.now()) {
  for (const guild of client.guilds.cache.values()) {
    if (!guild.available) continue;
    try {
      await takeBack(store, guild, now);
      const { enabled, ...state } = stateOf(guild.id);
      const settings = state.settings as Desk['settings'];
      if (!enabled) continue;
      const { year, month, day, hour } = clock(store, guild.id, now);
      // Later is fine too, in case the bot was off at that hour.
      if (hour < Number(settings.hour)) continue;
      const due = birthdays(store).due(guild.id, month, day, now);
      // February 29 is celebrated a day early in other years.
      if (month === 2 && day === 28 && new Date(Date.UTC(year, 1, 29)).getUTCDate() !== 29) due.push(...birthdays(store).due(guild.id, 2, 29, now));
      for (const birthday of due) await celebrate({ settings, store }, guild, birthday, now);
    } catch (error) {
      console.error(`Birthdays in ${guild.id} failed:`, error);
    }
  }
}
