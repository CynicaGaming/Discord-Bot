import type { Client, GuildMember, MessageCreateOptions } from 'discord.js';
import { log, logFailure } from '../../core/log.ts';
import { deliver } from '../../core/deliver.ts';
import { fill } from '../../core/fill.ts';
import type { Context } from '../../core/module.ts';
import { roleProblem } from '../../core/roles.ts';
import type { Store } from '../../core/store.ts';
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
  // Checked again: a role may have gained powers or been moved since it was picked.
  const usable = (id: string) => {
    const role = member.guild.roles.cache.get(id);
    return !!role && !roleProblem(role);
  };
  const add = [...kept].filter((id) => usable(id) && !member.roles.cache.has(id));
  const remove = replace ? [...new Set(earned.flatMap((r) => r.roles))].filter((id) => !kept.has(id) && usable(id) && member.roles.cache.has(id)) : [];
  if (add.length) await member.roles.add(add, `Level ${level}`);
  if (remove.length) await member.roles.remove(remove, `Level ${level}`);
  const list = (ids: string[]) => ids.map((id) => `<@&${id}>`).join(' ');
  return [add.length && `Added ${list(add)}`, remove.length && `Removed ${list(remove)}`].filter((s) => !!s);
}

export async function earn(desk: Desk, member: GuildMember, channelId: string, amount: number) {
  const { settings, store } = desk;
  if (settings.ignoredRoles.some((id) => member.roles.cache.has(id))) return;
  const xp = levels(store).add(member.guild.id, member.id, amount);
  const level = levelAt(settings, xp);
  if (level <= levelAt(settings, xp - amount)) return;
  const rewards = await giveRewards(settings, member, level).catch((error) => {
    logFailure(store, member.guild, 'levels', error, { who: member }, settings.log);
    return [];
  });
  log(store, member.guild, 'levels', { title: 'Level Up', action: [`Level ${level}`, ...rewards].join('. '), who: member }, settings.log);
  if (settings.destination === 'off') return;
  const to = { here: channelId, channel: settings.channel ?? '', dm: null }[settings.destination] as string | null;
  await deliver(member.guild, member.user, to, levelUpMessage(settings, member, factsOf(desk, member))).catch((error) => {
    // Many people don't accept private messages. That isn't a fault worth logging.
    if (to !== null) throw error;
  });
}

const MINUTE = 60_000;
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
      await earn({ settings, store }, member!, channelId!, settings.voiceXp).catch(console.error);
    }
  }
}
