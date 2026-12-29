import type { GuildMember } from 'discord.js';
import { deliver } from '../../core/deliver.ts';
import { fill } from '../../core/fill.ts';
import { fail } from '../../core/output.ts';
import type { JoinRule, Rule } from './settings.ts';

const textFor = (template: string, rule: Rule | JoinRule, member: GuildMember, limit?: number) =>
  fill(template, { rule: rule.name, user: `${member}`, username: member.displayName, server: member.guild.name }, limit);

/** A private message, before a kick or ban makes that impossible. */
export async function tell(rule: Rule | JoinRule, member: GuildMember) {
  if (!rule.tell) return;
  const content = textFor(rule.message, rule, member, 1800);
  // Many people don't accept these, and that's fine. The server is named so they know who it is from.
  await member.send(`${content}\n-# Sent from ${member.guild.name}`).catch(() => {});
}

/** Tells the member off in the chat. */
export async function warn(rule: Rule, member: GuildMember, channelId: string) {
  const sent = await deliver(member.guild, member.user, channelId, { content: textFor(rule.warning, rule, member), allowedMentions: { users: [member.id] } }).catch((error) => {
    fail('automod', `Couldn't warn a member in ${member.guild.name}`, error);
  });
  return sent ? 'Warned in the channel' : "Couldn't warn: check the bot's permissions";
}

/** Does it, and says in words what was done. */
export async function punish({ punish, minutes, name }: Rule | JoinRule, member: GuildMember): Promise<string | null> {
  const reason = `Auto Mod: ${name}`;
  try {
    if (punish === 'timeout') {
      if (!member.moderatable) return "Couldn't time out: this member is an administrator, or the bot's role is too low or lacks permission";
      await member.timeout(minutes * 60_000, reason);
      return `Timed out for ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
    }
    if (punish === 'kick') {
      if (!member.kickable) return "Couldn't kick: check the bot's role and permissions";
      await member.kick(reason);
      return 'Kicked';
    }
    if (punish === 'ban') {
      if (!member.bannable) return "Couldn't ban: check the bot's role and permissions";
      await member.ban({ reason });
      return 'Banned';
    }
    return null;
  } catch (error) {
    fail('automod', `Couldn't punish a member in ${member.guild.name} (${punish})`, error);
    return "Couldn't punish: rejected by Discord";
  }
}
