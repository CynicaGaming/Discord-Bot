import type { Client, GuildMember, MessageCreateOptions } from 'discord.js';
import { log, logFailure } from '../../core/log.ts';
import { deliver } from '../../core/deliver.ts';
import { fill } from '../../core/fill.ts';
import type { Context } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { givable } from '../../core/roles.ts';
import type { Store } from '../../core/store.ts';
import { MINUTE } from '../../core/time.ts';
import { clockIn, includesDay, zoneOf } from '../../core/zone.ts';
import { levelAt } from './curve.ts';
import { levels } from './data.ts';
import type { LevelSettings, settings } from './settings.ts';

type Desk = Context<typeof settings>;

export function levelUpMessage(settings: LevelSettings, member: GuildMember, facts: Record<'level' | 'xp' | 'rank', string>): MessageCreateOptions {
  const isPrivate = settings.destination === 'dm';
  const content = fill(settings.message, { ...facts, user: `${member}`, username: member.displayName, server: member.guild.name }, isPrivate ? 1800 : 2000);
  // Names the server, so a member always knows who a private message is from.
  return { content: isPrivate ? `${content}\n-# Sent from ${member.guild.name}` : content, allowedMentions: { users: [member.id] } };
}

export function factsOf({ settings, store }: Desk, { guild, id }: GuildMember) {
  const xp = levels(store).xp(guild.id, id);
  return { level: String(levelAt(settings, xp)), xp: xp.toLocaleString('en-US'), rank: levels(store).rank(guild.id, xp).toLocaleString('en-US') };
}

/** Gives the roles a level has earned, says what changed, and takes earlier ones if only the highest is kept. */
export async function giveRewards({ rewards, replace }: LevelSettings, member: GuildMember, level: number) {
  const earned = rewards.filter((r) => r.level <= level);
  const highest = Math.max(...earned.map((r) => r.level));
  const kept = new Set(earned.filter((r) => !replace || r.level === highest).flatMap((r) => r.roles));
  const add = givable(member.guild, kept).filter((id) => !member.roles.cache.has(id));
  const remove = replace ? givable(member.guild, new Set(earned.flatMap((r) => r.roles))).filter((id) => !kept.has(id) && member.roles.cache.has(id)) : [];
  if (add.length) await member.roles.add(add, `Level ${level}`);
  if (remove.length) await member.roles.remove(remove, `Level ${level}`);
  const list = (ids: string[]) => ids.map((id) => `<@&${id}>`).join(' ');
  return [add.length && `Added ${list(add)}`, remove.length && `Removed ${list(remove)}`].filter((s) => !!s);
}

/** What an amount of XP becomes with the highest boost that applies. place: the channel, or the one a thread is in. */
export function boosted({ settings, store }: Desk, { guild, roles }: GuildMember, place: string, amount: number, now = Date.now()) {
  if (!settings.boosts.length) return amount;
  const day = clockIn(zoneOf(store, guild.id), now).getUTCDay();
  const fits = settings.boosts.filter((b) => includesDay(b.days, day) && (!b.roles.length || b.roles.some((id) => roles.cache.has(id))) && (!b.channels.length || b.channels.includes(place)));
  return Math.round((amount * (100 + Math.max(0, ...fits.map((b) => b.percent)))) / 100);
}

export async function earn(desk: Desk, member: GuildMember, channelId: string, amount: number) {
  const { settings, store } = desk;
  if (settings.ignoredRoles.some((id) => member.roles.cache.has(id))) return;
  const xp = levels(store).add(member.guild.id, member.id, amount);
  const level = levelAt(settings, xp);
  if (level <= levelAt(settings, xp - amount)) return;
  const rewards = await giveRewards(settings, member, level).catch((error) => {
    logFailure(store, member.guild, 'levels', error, { who: member });
    return [];
  });
  log(store, member.guild, 'levels', { title: 'Level Up', quiet: true, action: [`Level ${level}`, ...rewards].join('. '), who: member });
  if (settings.destination === 'off') return;
  const to = { here: channelId, channel: settings.channel ?? '', dm: null }[settings.destination] as string | null;
  await deliver(member.guild, member.user, to, levelUpMessage(settings, member, factsOf(desk, member))).catch((error) => {
    // Many people don't accept private messages. That isn't a fault worth logging.
    if (to !== null) throw error;
  });
}

/** When each member's messages count again. Forgotten at a restart, which only means one early award. */
const ready = new Map<string, number>();

/** Whether a message counts. Only the first one per cooldown, in seconds, does. */
export function isDue(key: string, cooldown: number, now = Date.now()) {
  if ((ready.get(key) ?? 0) > now) return false;
  ready.set(key, now + cooldown * 1000);
  return true;
}

let lastMinute = Date.now();

/** Once a minute, XP for everyone who is in a voice channel with someone else. */
export async function payVoice(client: Client<true>, store: Store, stateOf: (guildId: string) => { enabled: boolean; settings: unknown }, now = Date.now()) {
  if (now - lastMinute < MINUTE) return;
  lastMinute = now;
  for (const [key, at] of ready) if (at <= now) ready.delete(key);
  for (const guild of client.guilds.cache.values()) {
    if (!guild.voiceStates.cache.size) continue;
    const { enabled, ...state } = stateOf(guild.id);
    const settings = state.settings as LevelSettings;
    if (!enabled || !settings.voice) continue;
    const listening = guild.voiceStates.cache.filter(
      (v) => v.channelId && v.member && !v.member.user.bot && !v.deaf && v.channelId !== guild.afkChannelId && !settings.ignoredChannels.includes(v.channelId),
    );
    for (const { member, channelId } of listening.values()) {
      if (listening.filter((v) => v.channelId === channelId).size < 2) continue;
      const desk = { settings, store };
      await earn(desk, member!, channelId!, boosted(desk, member!, channelId!, settings.voiceXp, now)).catch((error) => fail('levels', `Couldn't give voice XP in ${guild.name}`, error));
    }
  }
}
