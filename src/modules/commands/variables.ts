import { randomInt } from 'node:crypto';
import { ChannelType, type Guild, type GuildMember } from 'discord.js';

export type Variables = Map<string, string>;

/** Stops text that a member typed from pinging a role or everyone, whatever the command itself may ping. */
export const harmless = (text: string) => text.replace(/@(everyone|here)/g, '@\u200b$1').replace(/<@&/g, '<@\u200b&');

/** Discord shows these in each reader's own language and time zone. */
const date = (ms: number | null) => (ms ? `<t:${Math.floor(ms / 1000)}:D>` : '');

/** What a member can be used as: {user} for the mention, {user.joined} and so on for the rest. */
const ofMember: Record<string, (member: GuildMember) => string> = {
  '': (member) => `${member}`,
  '.username': (member) => harmless(member.displayName),
  '.account': (member) => member.user.username,
  '.id': (member) => member.id,
  '.avatar': (member) => member.displayAvatarURL({ size: 512 }),
  '.joined': (member) => date(member.joinedTimestamp),
  '.created': (member) => date(member.user.createdTimestamp),
};

export function baseVariables(member: GuildMember, channelId: string, facts: Record<string, string>, now = Date.now()): Variables {
  const { guild } = member;
  const variables: Variables = new Map([
    ['username', ofMember['.username'](member)],
    ['avatar', ofMember['.avatar'](member)],
    ['server', guild.name],
    ['server.id', guild.id],
    ['server.icon', guild.iconURL({ size: 512 }) ?? ''],
    ['server.boosts', String(guild.premiumSubscriptionCount ?? 0)],
    ['server.created', date(guild.createdTimestamp)],
    ['count', guild.memberCount.toLocaleString('en-US')],
    ['channel', `<#${channelId}>`],
    ['channel.name', guild.channels.cache.get(channelId)?.name ?? ''],
    ['channel.id', channelId],
    ['date', date(now)],
    ['time', `<t:${Math.floor(now / 1000)}:t>`],
  ]);
  addMember(variables, 'user', member, facts);
  return variables;
}

/** Adds {name}, {name.username} and the rest. Without a member they are empty, not leftover {names}. */
export function addMember(variables: Variables, name: string, member: GuildMember | null, facts: Record<string, string>) {
  for (const [key, value] of Object.entries(facts)) variables.set(`${name}.${key}`, member ? value : '');
  for (const [key, of] of Object.entries(ofMember)) variables.set(name + key, member ? of(member) : '');
}

/** The role meant by {@Name}. Everyone is not a role here. */
export const roleNamed = (guild: Guild, name: string) => guild.roles.cache.find((r) => r.name === name && r.id !== guild.id);

/** The channel meant by {#name}. A text channel wins over a voice channel with the same name. */
function channelNamed(guild: Guild, name: string) {
  const found = guild.channels.cache.filter((c) => c.name === name && c.type !== ChannelType.GuildCategory);
  return found.find((c) => c.type === ChannelType.GuildText) ?? found.first();
}

function special(key: string, guild: Guild): string | undefined {
  if (key[0] === '@') return roleNamed(guild, key.slice(1)) && `<@&${roleNamed(guild, key.slice(1))!.id}>`;
  if (key[0] === '#') return channelNamed(guild, key.slice(1)) && `<#${channelNamed(guild, key.slice(1))!.id}>`;
  const range = /^random:(-?\d{1,9})-(-?\d{1,9})$/.exec(key);
  if (range) {
    const [low, high] = [Number(range[1]), Number(range[2])].sort((a, b) => a - b);
    return String(randomInt(low, high + 1));
  }
  if (key.startsWith('choose:')) {
    const choices = key.slice('choose:'.length).split('|');
    return choices[randomInt(choices.length)].trim();
  }
}

/** Fills {variables} and :emoji: in one pass, so nothing a member typed is ever expanded. Unknown ones are left alone. */
export function render(template: string, variables: Variables, guild: Guild, limit = 2000) {
  return template
    .replace(/<a?:\w+:\d+>|:(\w{2,32}):|\{([^{}]+)\}/g, (match, emoji?: string, key?: string) => {
      if (emoji) return guild.emojis.cache.find((e) => e.name === emoji)?.toString() ?? match;
      return key ? (variables.get(key) ?? special(key, guild) ?? match) : match;
    })
    .slice(0, limit);
}
