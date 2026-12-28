import { setTimeout as sleep } from 'node:timers/promises';
import { AuditLogEvent, GatewayIntentBits, type Guild, type GuildMember, type Message, type PartialGuildMember, type PartialMessage, type User, type VoiceState } from 'discord.js';
import { log, type Entry } from '../../core/log.ts';
import { lacking, ours, placeOf, recordOf, textOf } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import { DAY, inWords } from '../../core/time.ts';
import { describe } from './audit.ts';
import { forget, remember, usedInvite } from './invites.ts';
import { settings, type Tab } from './settings.ts';

type Desk = Context<typeof settings>;

const note = ({ settings, store }: Desk, guild: Guild, tab: Tab, entry: Entry) => log(store, guild, 'activity', entry, settings[`${tab}Log`] ?? settings.log);

/** Who did what to whom a moment ago, because Discord reports a kick or a deletion twice: that it happened, and who did it. */
const lately = new Map<string, { by: string | null; at: number }>();
const MOMENT = 5000;
const recall = (...key: (string | number)[]) => {
  const found = lately.get(key.join(' '));
  return found && Date.now() - found.at < MOMENT ? found : null;
};
/** How long the second report may take. Shorter in tests. */
export const patience = { ms: 1500 };

const isIgnored = ({ settings }: Desk, member: GuildMember | PartialGuildMember | null, user: Pick<User, 'bot'> | null) =>
  (settings.ignoreBots && !!user?.bot) || (!!member && settings.ignoredRoles.some((id) => member.roles?.cache.has(id)));

/** False for messages that nobody wants to read about. */
function matters(desk: Desk, message: Message | PartialMessage) {
  if (message.author?.id === message.client.user.id || message.system) return false;
  if (desk.settings.ignoredChannels.includes(message.channel ? placeOf(message.channel) : message.channelId)) return false;
  // Without an author nothing is known about it, and it may be anyone's.
  return !isIgnored(desk, message.member, message.webhookId ? { bot: true } : message.author);
}

const writer = ({ author, member }: Message | PartialMessage) => (author ? { id: author.id, displayName: member?.displayName ?? author.displayName } : null);

function deletion(message: Message | PartialMessage, flag: boolean): Pick<Entry, 'title' | 'level' | 'action'> {
  if (message.partial) return { title: 'Message Deleted', action: 'Its text is not known. It was sent before the bot last started' };
  const { users, roles, everyone } = message.mentions;
  const pinged = users.filter((u) => !u.bot && u.id !== message.author.id);
  if (!flag || !(pinged.size || roles.size || everyone)) return { title: 'Message Deleted' };
  const whom = [everyone && '@everyone', ...roles.map((r) => `<@&${r.id}>`), ...pinged.map((u) => `<@${u.id}>`)].filter(Boolean);
  return { title: 'Ghost Ping', level: 'warning', action: `Mentioned ${whom.slice(0, 10).join(', ')}, then deleted after ${inWords(Date.now() - message.createdTimestamp)}` };
}

function voiceChange(before: VoiceState, now: VoiceState): Pick<Entry, 'title' | 'action' | 'channelId'> | null {
  if (before.channelId === now.channelId) return null;
  if (!before.channelId) return { title: 'Joined Voice', channelId: now.channelId! };
  if (!now.channelId) return { title: 'Left Voice', channelId: before.channelId };
  return { title: 'Switched Voice Channels', action: `From <#${before.channelId}>`, channelId: now.channelId };
}

const module = defineModule({
  id: 'activity',
  name: 'Activity Logs',
  description: 'Writes down what happens in your server: messages, members, moderation, settings and voice.',
  look: {
    hue: 185,
    icon: ['M15 12h-5', 'M15 8h-5', 'M19 17V5a2 2 0 0 0-2-2H4', 'M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3'],
    sample: { embed: { title: 'Message Edited', description: '**Before:** Raid at 8\n**After:** Raid at 9', color: 0x5b7b88, fields: [{ name: 'Member', value: '<@0>' }] } },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ViewAuditLog'],
  settings,
  noTest: true,

  async saved({ settings, enabled }, guild) {
    if (!enabled || !settings.invited) forget(guild.id);
    if (!enabled) return;
    if (settings.invited) await remember(guild);
    return lacking(guild, ['ViewAuditLog', ...(settings.invited ? (['ManageGuild'] as const) : [])]);
  },

  events: {
    async messageDelete(desk, message) {
      const { guild, channelId } = message;
      if (!guild || !desk.settings.deleted || ours.get(message.id) || !matters(desk, message)) return;
      const isOurs = ours.has(message.id);
      await sleep(patience.ms);
      const by = isOurs ? message.client.user.id : message.author && recall('delete', guild.id, channelId, message.author.id)?.by;
      const about = deletion(message, desk.settings.ghosts);
      // Discord only says who did it the first time a moderator deletes something of a member's in a while.
      const action = [about.action, by && by !== message.author?.id && `By <@${by}>`].filter(Boolean).join('\n');
      note(desk, guild, 'messages', { ...about, action, who: writer(message), channelId, text: message.partial ? undefined : recordOf(message) });
    },

    async messageUpdate(desk, before, message) {
      if (!message.guild || !desk.settings.edited || message.partial || !matters(desk, message)) return;
      // Discord also reports an edit when it adds a link's preview. An old message says when it was really edited.
      const [old, now] = [before.partial ? null : textOf(before as Message), textOf(message)];
      if (old === now || (old === null && Date.now() - (message.editedTimestamp ?? 0) > 60_000)) return;
      const cut = (text: string) => (text.length > 1900 ? `${text.slice(0, 1900)}…` : text || '(nothing)');
      const text = old === null ? `Now:\n${cut(now)}` : `Before:\n${cut(old)}\n\nAfter:\n${cut(now)}`;
      note(desk, message.guild, 'messages', { title: 'Message Edited', who: writer(message), channelId: message.channelId, url: message.url, text });
    },

    async messageDeleteBulk(desk, messages, channel) {
      if (!desk.settings.bulk || desk.settings.ignoredChannels.includes(placeOf(channel))) return;
      const others = ([...messages.values()] as (Message | PartialMessage)[]).filter((m) => !ours.get(m.id));
      if (!others.length) return;
      const isOurs = others.every((m) => ours.has(m.id));
      const known = others.filter((m): m is Message => !m.partial).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
      const text = known.map((m) => `${m.member?.displayName ?? m.author.displayName}: ${recordOf(m)}`).join('\n');
      note(desk, channel.guild, 'messages', {
        title: 'Messages Deleted In Bulk',
        level: isOurs ? 'info' : 'warning',
        action: `${others.length} ${others.length === 1 ? 'message' : 'messages'}${known.length < others.length ? `, ${known.length} with known text` : ''}${isOurs ? `\nBy <@${channel.client.user.id}>` : ''}`,
        channelId: channel.id,
        text: text || undefined,
      });
    },

    async guildMemberAdd(desk, member) {
      const { settings } = desk;
      const { guild, user } = member;
      const invite = settings.invited ? await usedInvite(guild) : null;
      if (!settings.joins || isIgnored(desk, null, user)) return;
      const age = Date.now() - user.createdTimestamp;
      const isNew = settings.flagNew && age < settings.newDays * DAY;
      note(desk, guild, 'members', {
        title: isNew ? 'Joined With A New Account' : 'Joined',
        level: isNew ? 'warning' : 'info',
        action: [`Account is ${inWords(age)} old`, invite].filter(Boolean).join('\n'),
        who: member,
      });
    },

    async guildMemberRemove(desk, member) {
      const { guild, joinedTimestamp } = member;
      if (!desk.settings.leaves || isIgnored(desk, member, member.user)) return;
      await sleep(patience.ms);
      // Then there's an entry about that already.
      if (recall('gone', guild.id, member.id)) return;
      const roles = member.partial ? [] : member.roles.cache.filter((r) => r.id !== guild.id).map((r) => `<@&${r.id}>`);
      const action = [joinedTimestamp && `Was here for ${inWords(Date.now() - joinedTimestamp)}`, roles.length && `Had ${roles.join(', ')}`].filter(Boolean).join('\n');
      note(desk, guild, 'members', { title: 'Left', action, who: { id: member.id, displayName: member.displayName } });
    },

    async guildMemberUpdate(desk, before, member) {
      if (!desk.settings.boosts || before.partial || !!before.premiumSince === !!member.premiumSince) return;
      note(desk, member.guild, 'members', { title: member.premiumSince ? 'Started Boosting' : 'Stopped Boosting', who: member });
    },

    async voiceStateUpdate(desk, before, now) {
      const { member, guild } = now;
      const change = desk.settings.voice && voiceChange(before, now);
      if (!change || !member || isIgnored(desk, member, member.user) || desk.settings.ignoredChannels.includes(change.channelId!)) return;
      note(desk, guild, 'voice', { ...change, who: member });
    },

    async guildAuditLogEntryCreate(desk, audit, guild) {
      const { action, executorId, targetId } = audit;
      const now = Date.now();
      for (const [key, { at }] of lately) if (now - at > MOMENT) lately.delete(key);
      if (action === AuditLogEvent.MemberKick || action === AuditLogEvent.MemberBanAdd) {
        const isLogged = action === AuditLogEvent.MemberKick ? desk.settings.kicks : desk.settings.bans;
        // Our own kicks and bans are in the entry of the module that did it.
        if (isLogged || executorId === guild.client.user.id) lately.set(`gone ${guild.id} ${targetId}`, { by: executorId, at: now });
      }
      if (action === AuditLogEvent.MessageDelete) lately.set(`delete ${guild.id} ${(audit.extra as any).channel.id} ${targetId}`, { by: executorId, at: now });
      if (action === AuditLogEvent.InviteCreate && desk.settings.invited) await remember(guild);
      if (executorId === guild.client.user.id) return;

      const found = describe(audit, guild);
      if (!found || !desk.settings[found.key]) return;
      const { entry, about, tab } = found;
      const who = entry.who ? await person(guild, entry.who) : null;
      // To mention them by name.
      if (about && executorId) await person(guild, executorId);
      // What members change about themselves can be ignored. What is done to them can't.
      if (tab === 'members' && executorId === targetId && isIgnored(desk, guild.members.cache.get(targetId!) ?? null, null)) return;
      note(desk, guild, tab, { ...entry, who });
    },
  },

  async tick(client, store) {
    for (const guild of client.guilds.cache.values()) {
      const { enabled, settings } = store.get(guild.id, module);
      if (guild.available && enabled && settings.invited) await remember(guild, true);
    }
  },
});

/** Someone by the name the server knows them by. They may be gone. */
async function person(guild: Guild, id: string) {
  const member = guild.members.cache.get(id);
  if (member) return { id, displayName: member.displayName };
  const user = await guild.client.users.fetch(id).catch(() => null);
  return { id, displayName: user?.displayName ?? id };
}

export default module;
