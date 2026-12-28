import { GatewayIntentBits, type GuildMember, type Message, type PermissionsString } from 'discord.js';
import { log } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { erase, hasWords, lacking, LENGTHS, matches, recordOf, textOf } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import { punish, tell, warn } from './act.ts';
import { settings, type JoinRule, type ModSettings, type Rule } from './settings.ts';
import { strikes, tables } from './strikes.ts';

type Desk = Context<typeof settings>;
type Seen = { at: number; id: string; channelId: string; text: string };

/** What each member said in the last minute, for the rules about speed. */
const recent = new Map<string, Seen[]>();
const isSpeed = (rule: Rule) => rule.kind === 'spam' || rule.kind === 'repeat';

/** The messages that together break a rule about speed, or none. */
function burst(rule: Rule, seen: Seen[]) {
  const last = seen.at(-1)!;
  if (rule.kind === 'repeat' && !last.text) return [];
  const those = seen.filter((m) => last.at - m.at <= rule.seconds * 1000 && (rule.kind === 'spam' || m.text === last.text));
  return those.length >= rule.count ? those : [];
}

export async function judge({ settings, store }: Desk, message: Message, isEdit = false, now = Date.now()) {
  const { member, channel, guild } = message;
  if (!guild || !member || message.author.bot || message.webhookId || message.system) return;
  if (settings.ignoredRoles.some((id) => member.roles.cache.has(id))) return;
  if (settings.ignoredChannels.includes(channel.id) || (channel.isThread() && settings.ignoredChannels.includes(channel.parentId ?? ''))) return;

  const rules = settings.rules.filter((r) => r.enabled);
  const key = `${guild.id}:${member.id}`;
  let seen: Seen[] = [];
  if (!isEdit && rules.some(isSpeed)) {
    seen = [...(recent.get(key) ?? []).filter((m) => now - m.at <= LENGTHS.minutes), { at: now, id: message.id, channelId: channel.id, text: textOf(message).trim().toLowerCase() }].slice(-30);
    recent.set(key, seen);
  }

  // The first rule that fits decides, so the order in the list matters.
  for (const rule of rules) {
    let caught: Pick<Seen, 'id' | 'channelId'>[] = [];
    if (!isSpeed(rule)) caught = matches(rule, message) ? [{ id: message.id, channelId: channel.id }] : [];
    else if (seen.length) caught = burst(rule, seen);
    if (!caught.length) continue;
    // Start over, or every message after this one would count as breaking the rule again.
    if (isSpeed(rule)) recent.delete(key);
    return enforce({ settings, store }, rule, member, message, caught, now);
  }
}

/** What was done, and how serious that is: worst if it didn't work. */
function outcome(done: (string | null)[]) {
  const action = done.filter(Boolean).join(', ') || 'None';
  return { action, level: /Couldn't/.test(action) ? 'error' : 'warning' } as const;
}

async function enforce({ settings, store }: Desk, rule: Rule, member: GuildMember, message: Message, caught: Pick<Seen, 'id' | 'channelId'>[], now: number) {
  const { guild } = member;
  const done: (string | null)[] = [];
  if (rule.remove) {
    const channels = Map.groupBy(caught, (m) => m.channelId);
    const results = await Promise.allSettled([...channels].map(([id, messages]) => erase(guild, id, messages.map((m) => m.id))));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) console.error(`automod: deleting failed in ${guild.id}:`, failed.reason);
    done.push(failed ? "Couldn't delete: check the bot's permissions" : caught.length === 1 ? 'Deleted the message' : `Deleted ${caught.length} messages`);
  }
  const isTime = rule.punish !== 'none' && strikes(store).add(guild.id, member.id, rule.id, now, now - rule.window * LENGTHS.hours) >= rule.strikes;
  await tell(rule, member);
  if (isTime) {
    strikes(store).clear(guild.id, member.id, rule.id);
    done.push(rule.punish === 'warn' ? await warn(rule, member, message.channelId) : await punish(rule, member));
  }
  log(store, guild, 'automod', { title: rule.name, ...outcome(done), who: member, channelId: message.channelId, text: recordOf(message) }, settings.log);
}

function breaks(rule: JoinRule, { user, displayName }: GuildMember, now: number) {
  if (rule.kind === 'age') return now - user.createdTimestamp < rule.days * LENGTHS.days;
  if (rule.kind === 'picture') return !user.avatar;
  return hasWords([user.username, user.displayName, displayName].join('\n'), rule.words);
}

const BASIC: PermissionsString[] = ['ViewChannel', 'ReadMessageHistory', 'ManageMessages'];
const FOR: Record<string, PermissionsString> = { warn: 'SendMessages', timeout: 'ModerateMembers', kick: 'KickMembers', ban: 'BanMembers' };

export default defineModule({
  id: 'automod',
  name: 'Auto Mod',
  description: 'Rules for messages and new members, and what happens to those who break them.',
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  permissions: [...BASIC, 'EmbedLinks', ...Object.values(FOR)],
  tables,
  settings,
  check({ rules, joinRules }) {
    const useless = (what: string, i: number) => new FormError(`${what} ${i + 1}: Pick something for it to do.`);
    rules.forEach((r, i) => {
      if (!r.remove && r.punish === 'none' && !r.tell) throw useless('Message Rules, Rule', i);
    });
    joinRules.forEach((r, i) => {
      if (r.punish === 'none' && !r.tell) throw useless('New Member Rules, Rule', i);
    });
  },
  async saved({ settings, enabled }: Desk & { enabled: boolean }, guild) {
    const rules = settings.rules.filter((r) => r.enabled);
    const used = [...rules, ...settings.joinRules.filter((r) => r.enabled)].map((r) => FOR[r.punish]).filter(Boolean);
    return enabled ? lacking(guild, [...new Set([...(rules.some((r) => r.remove) ? BASIC : []), ...used])]) : undefined;
  },
  events: {
    messageCreate: (desk, message) => judge(desk, message),
    async messageUpdate(desk, before, message) {
      // Discord also reports an edit when it adds a link's preview.
      if (message.partial || before.content === message.content) return;
      await judge(desk, message, true);
    },
    async guildMemberAdd({ settings, store }, member) {
      if (member.user.bot) return;
      const rule = settings.joinRules.find((r) => r.enabled && breaks(r, member, Date.now()));
      if (!rule) return;
      await tell(rule, member);
      log(store, member.guild, 'automod', { title: rule.name, ...outcome([await punish(rule, member)]), who: member }, settings.log);
    },
  },
  async tick() {
    const now = Date.now();
    for (const [key, seen] of recent) if (now - seen.at(-1)!.at > LENGTHS.minutes) recent.delete(key);
  },
});
