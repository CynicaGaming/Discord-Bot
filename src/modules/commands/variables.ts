import { randomInt } from 'node:crypto';
import type { Guild, GuildMember } from 'discord.js';

export type Variables = Map<string, string>;

/** Stops text that a member typed from pinging a role or everyone, whatever the command itself may ping. */
export const harmless = (text: string) => text.replace(/@(everyone|here)/g, '@\u200b$1').replace(/<@&/g, '<@\u200b&');

const avatar = (member: GuildMember) => member.displayAvatarURL({ size: 512 });

export function baseVariables(member: GuildMember, channelId: string, now = Date.now()): Variables {
  const { guild } = member;
  const seconds = Math.floor(now / 1000);
  return new Map([
    ['user', `${member}`],
    ['username', harmless(member.displayName)],
    ['avatar', avatar(member)],
    ['server', guild.name],
    ['count', guild.memberCount.toLocaleString('en-US')],
    ['channel', `<#${channelId}>`],
    // Discord shows these in each reader's own language and time zone.
    ['date', `<t:${seconds}:D>`],
    ['time', `<t:${seconds}:t>`],
  ]);
}

/** A member who was entered can be used as {name}, {name.username} and {name.avatar}. */
export function addMember(variables: Variables, name: string, member: GuildMember) {
  variables.set(name, `${member}`);
  variables.set(`${name}.username`, harmless(member.displayName));
  variables.set(`${name}.avatar`, avatar(member));
}

function special(key: string): string | undefined {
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
      return key ? (variables.get(key) ?? special(key) ?? match) : match;
    })
    .slice(0, limit);
}
