import { GatewayIntentBits, type GuildMember, type Message, type PermissionsString } from 'discord.js';
import { cases, caseTables, type CaseKind } from '../../core/cases.ts';
import { log } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { erase, hasWords, isReply, kinds, lacking, LENGTHS, matches, placeOf, recordOf, textOf } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { punish, tell, warn } from './act.ts';
import { tables as move, upgrade } from './autodelete.ts';
import { settings, type JoinRule, type ModSettings, type Rule } from './settings.ts';
import { strikes, tables } from './strikes.ts';

type Desk = Context<typeof settings>;
/** place: the channel, or the one a thread is in. */
type Seen = { at: number; id: string; channelId: string; place: string; text: string };

/** What each member said in the last minute, for the rules about speed. */
const recent = new Map<string, Seen[]>();
const isSpeed = (rule: Rule) => rule.kind === 'spam' || rule.kind === 'repeat';
/** The only rules that see what bots write. They are about messages as they arrive, not about what they say. */
const seesBots = (rule: Rule) => rule.kind === 'any' || rule.kind === 'bots';
const isIn = (rule: Rule, place: string) => !rule.channels.length || rule.channels.includes(place);
const fits = (rule: Rule, message: Message) => (seesBots(rule) ? matches(rule, message) : matches(rule, message) !== rule.not);

/** The messages that together break a rule about speed, or none. */
function burst(rule: Rule, seen: Seen[]) {
  const last = seen.at(-1)!;
  if (rule.kind === 'repeat' && !last.text) return [];
  const those = seen.filter((m) => isIn(rule, m.place) && last.at - m.at <= rule.seconds * 1000 && (rule.kind === 'spam' || m.text === last.text));
  return those.length >= rule.count ? those : [];
}

export async function judge({ settings, store }: Desk, message: Message, isEdit = false, now = Date.now()) {
  const { member, channel, guild, author } = message;
  // The bot's own messages are its other modules at work.
  if (!guild || message.system || author.id === message.client.user.id || isReply(message)) return;
  const isBot = author.bot || !!message.webhookId;
  if (!isBot && !member) return;
  if (settings.ignoredRoles.some((id) => member?.roles.cache.has(id))) return;
  const place = placeOf(channel);
  if (settings.ignoredChannels.includes(place)) return;

  const rules = settings.rules.filter((r) => r.enabled && isIn(r, place) && (seesBots(r) ? !isEdit : !isBot));
  const key = `${guild.id}:${author.id}`;
  let seen: Seen[] = [];
  if (!isEdit && rules.some(isSpeed)) {
    seen = [...(recent.get(key) ?? []).filter((m) => now - m.at <= LENGTHS.minutes), { at: now, id: message.id, channelId: channel.id, place, text: textOf(message).trim().toLowerCase() }].slice(-30);
    recent.set(key, seen);
  }

  // The first rule that fits decides, so the order in the list matters.
  for (const rule of rules) {
    let caught: Pick<Seen, 'id' | 'channelId'>[] = [];
    if (!isSpeed(rule)) caught = fits(rule, message) ? [{ id: message.id, channelId: channel.id }] : [];
    else if (seen.length) caught = burst(rule, seen);
    if (!caught.length) continue;
    // Start over, or every message after this one would count as breaking the rule again.
    if (isSpeed(rule)) recent.delete(key);
    return enforce({ settings, store }, rule, isBot ? null : member, message, caught, now);
  }
}

/** What was done, and how serious that is: worst if it didn't work. */
function outcome(done: (string | null)[]) {
  const action = done.filter(Boolean).join(', ') || 'None';
  return { action, level: /Couldn't/.test(action) ? 'error' : 'warning' } as const;
}

/** member: null for a bot, which is only ever deleted. */
async function enforce({ settings, store }: Desk, rule: Rule, member: GuildMember | null, message: Message, caught: Pick<Seen, 'id' | 'channelId'>[], now: number) {
  const guild = message.guild!;
  const done: (string | null)[] = [];
  if (rule.remove) {
    const channels = Map.groupBy(caught, (m) => m.channelId);
    const results = await Promise.allSettled([...channels].map(([id, messages]) => erase(guild, id, messages.map((m) => m.id), { logged: [message.id] })));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) fail('automod', `Couldn't delete messages in ${guild.name}`, failed.reason);
    done.push(failed ? "Couldn't delete: check the bot's permissions" : caught.length === 1 ? 'Deleted the message' : `Deleted ${caught.length} messages`);
  }
  if (member) {
    const isTime = rule.punish !== 'none' && strikes(store).add(guild.id, member.id, rule.id, now, now - rule.window * LENGTHS.hours) >= rule.strikes;
    await tell(store, rule, member);
    if (isTime) {
      strikes(store).clear(guild.id, member.id, rule.id);
      done.push(rule.punish === 'warn' ? await warn(rule, member, message.channelId) : await punish(rule, member));
      record(store, rule, member, done.at(-1));
    }
  }
  const who = member ?? { id: message.author.id, displayName: message.author.displayName };
  log(store, guild, 'automod', { title: rule.name, ...outcome(done), who, channelId: message.channelId, text: recordOf(message) });
}

/** For the member's history, which /history of the Moderation module shows. */
function record(store: Desk['store'], rule: Rule | JoinRule, member: GuildMember, done: string | null | undefined) {
  if (!done || /Couldn't/.test(done)) return;
  cases(store).add(member.guild.id, rule.punish as CaseKind, member, 'Auto Mod', rule.name, rule.punish === 'timeout' ? rule.minutes * LENGTHS.minutes : null);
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
  description: 'Enforces rules for messages and new members.',
  look: {
    hue: 35,
    icon: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4'],
    sample: { content: '<@0>, please follow the rules: **No Invites**.' },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  permissions: [...BASIC, 'EmbedLinks', ...Object.values(FOR)],
  tables: `${tables};${move};${caseTables}`,
  settings,
  upgrade,
  check({ rules, joinRules }) {
    const useless = (what: string, i: number) => new FormError(`${what} ${i + 1}: Select at least one action.`);
    rules.forEach((r, i) => {
      if (!r.remove && r.punish === 'none' && !r.tell) throw useless('Message Rules, Rule', i);
      if (r.kind === 'bots' && !r.remove) throw new FormError(`Message Rules, Rule ${i + 1}: Bots can't be punished. Turn on Delete Message.`);
      if ((r.kind === 'any' || (r.not && kinds.some((k) => k.value === r.kind))) && !r.channels.length) {
        throw new FormError(`Message Rules, Rule ${i + 1}: Select at least one channel. Otherwise, this affects nearly every message.`);
      }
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
  refuses({ settings }, member, channelId, text) {
    if (settings.ignoredChannels.includes(channelId) || settings.ignoredRoles.some((id) => member.roles.cache.has(id))) return null;
    const mentions = { users: new Set(text.match(/<@!?\d+>/g)), roles: new Set(text.match(/<@&\d+>/g)), everyone: /@(everyone|here)/.test(text) };
    const message = { content: text, attachments: new Map(), mentions } as unknown as Message;
    // Only rules about what a text says. A reversed one describes how messages in a channel should be, and this isn't one.
    const rule = settings.rules.find((r) => r.enabled && !r.not && isIn(r, channelId) && !isSpeed(r) && !seesBots(r) && matches(r, message));
    return rule ? `Blocked by a server rule: ${rule.name}.` : null;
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
      await tell(store, rule, member);
      const done = await punish(rule, member);
      record(store, rule, member, done);
      log(store, member.guild, 'automod', { title: rule.name, ...outcome([done]), who: member });
    },
  },
  async tick() {
    const now = Date.now();
    for (const [key, seen] of recent) if (now - seen.at(-1)!.at > LENGTHS.minutes) recent.delete(key);
  },
});
