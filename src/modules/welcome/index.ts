import { setTimeout as sleep } from 'node:timers/promises';
import { AttachmentBuilder, AuditLogEvent, GatewayIntentBits, type EmbedBuilder, type Guild, type GuildMember, type User } from 'discord.js';
import { cases, caseTables } from '../../core/cases.ts';
import { deliver } from '../../core/deliver.ts';
import { buildMessage } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { fetchAvatar } from '../../core/image.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import { drawCard } from './card.ts';
import { EVENTS, settings, upgrade, type AnnouncementSettings, type Event } from './settings.ts';

/** Who was kicked or banned a moment ago. Discord reports it twice: what was done, and that they are gone. */
const sentAway = new Map<string, number>();
const MOMENT = 5000;
/** How long the second report may take. Shorter in tests. */
export const patience = { ms: 1500 };

type Desk = Context<typeof settings>;
type Why = { reason: string; moderator: string };

const values = (user: User, guild: Guild) => ({
  user: `${user}`,
  username: user.displayName,
  avatar: user.displayAvatarURL({ size: 512 }),
  server: guild.name,
  count: guild.memberCount.toLocaleString('en-US'),
});

type Invite = Record<string, string>;
const UNKNOWN: Invite = { inviter: 'Unknown', invitername: 'Unknown', invites: '0' };
/** Who invited a new member. Only asked for when a text says so, since it takes a moment. */
const inviteOf = async ({ settings, store }: Desk, member: GuildMember): Promise<Invite> =>
  /\{(inviter|invitername|invites)\}/.test(JSON.stringify(settings)) ? { ...UNKNOWN, ...(await store.joined(member)) } : UNKNOWN;

/** The message of an event, as set in its tab. */
const build = (desk: Desk, event: Event, user: User, guild: Guild, why?: Why | Invite) => buildMessage(desk, guild.id, event, { ...values(user, guild), ...why });

/** The join message, with its card. */
async function greeting(desk: Desk, { user, guild }: GuildMember, invite: Invite) {
  const { settings, store } = desk;
  const message = build(desk, 'join', user, guild, invite);
  message.allowedMentions = { users: [user.id] };
  const embed = message.embeds?.[0] as EmbedBuilder | undefined;
  // A tag inside an embed notifies nobody, so it also goes above it.
  if (embed && settings.joinText.includes('{user}')) message.content = `${user}`;
  if (settings.card) {
    const names = { ...values(user, guild), user: user.displayName };
    const png = await drawCard({
      avatar: await fetchAvatar(user),
      background: store.image(guild.id, settings.cardImage) ?? null,
      backgroundColor: settings.cardColor,
      textColor: settings.cardTextColor,
      title: fill(settings.cardTitle, names),
      subtitle: fill(settings.cardSubtitle, names),
    });
    message.files = [new AttachmentBuilder(png, { name: 'welcome.png' })];
    embed?.setImage('attachment://welcome.png');
  }
  return message;
}

/** Names the server, so a member always knows who a private message is from. */
const privately = (settings: AnnouncementSettings, { user, guild }: GuildMember, invite: Invite) => ({ content: `${fill(settings.dmMessage, { ...values(user, guild), ...invite }, 1800)}\n-# Sent from ${guild.name}` });

export default defineModule({
  // Its name used to be Welcome Messages.
  id: 'welcome',
  name: 'Announcements',
  description: 'Posts a message when a member joins, leaves, or is kicked or banned.',
  look: {
    hue: 225,
    icon: ['M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z', 'M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14', 'M8 6v8'],
    sample: { content: 'Welcome to **your server**, <@0>!' },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ViewAuditLog'],
  tables: caseTables,
  settings,
  upgrade,

  async saved({ settings, enabled }, guild) {
    if (!enabled) return;
    if (!Object.keys(EVENTS).some((event) => settings[event as Event])) return 'Saved, but no messages are turned on.';
    // The audit log tells a kick from someone leaving, and a ban from both.
    if (settings.leave || settings.kick || settings.ban) return lacking(guild, ['ViewAuditLog']);
  },

  async messages(context, member, _focus, tab) {
    const { settings } = context;
    const { guild, user } = member;
    const channel = settings.channel ?? '';
    const example = { reason: 'Breaking the rules', moderator: 'Moderator' };
    const invite = { inviter: `${user}`, invitername: user.displayName, invites: '12' };
    // In its own tab a message is shown alone, and also while it is off.
    const isShown = (event: Event) => (Object.values(EVENTS).some((name) => name === tab) ? EVENTS[event] === tab : settings[event]);
    const label = (event: Event) => `${EVENTS[event]} Message${settings[event] ? '' : ' (Off)'}`;
    return [
      ...(isShown('join') ? [{ label: label('join'), channel, message: await greeting(context, member, invite) }] : []),
      ...(isShown('join') && settings.dm ? [{ label: 'Private Message', channel: null, message: privately(settings, member, invite) }] : []),
      ...(['leave', 'kick', 'ban'] as const).filter(isShown).map((event) => ({ label: label(event), channel, message: build(context, event, user, guild, example) })),
    ];
  },

  events: {
    async guildMemberAdd(context, member) {
      const { settings } = context;
      if (!settings.join) return;
      const invite = await inviteOf(context, member);
      await deliver(member.guild, member.user, settings.channel ?? '', await greeting(context, member, invite));
      // Many people don't accept private messages. That isn't a fault worth logging.
      if (settings.dm) await deliver(member.guild, member.user, null, privately(settings, member, invite)).catch(() => {});
    },

    async guildMemberRemove(desk, { user, guild }) {
      const { settings } = desk;
      if (!settings.leave) return;
      await sleep(patience.ms);
      if (Date.now() - (sentAway.get(`${guild.id} ${user.id}`) ?? 0) < MOMENT) return;
      await deliver(guild, user, settings.channel ?? '', build(desk, 'leave', user, guild));
    },

    async guildAuditLogEntryCreate({ settings, store }, { action, targetId, executorId, reason }, guild) {
      const event = action === AuditLogEvent.MemberKick ? 'kick' : action === AuditLogEvent.MemberBanAdd ? 'ban' : null;
      if (!event || !targetId) return;
      const now = Date.now();
      for (const [key, at] of sentAway) if (now - at > MOMENT) sentAway.delete(key);
      sentAway.set(`${guild.id} ${targetId}`, now);
      if (!settings[event]) return;
      const { users } = guild.client;
      const user = await users.fetch(targetId);
      const by = executorId && (await users.fetch(executorId).catch(() => null));
      const why: Why = { reason: reason || 'No reason given', moderator: by ? by.displayName : 'a moderator' };
      if (executorId === guild.client.user.id) {
        // For a command or an Auto Mod rule, the member's record says who was behind it. That is written right after.
        await sleep(patience.ms);
        const [last] = cases(store).of(guild.id, targetId, 1);
        if (last?.kind === event && last.at > now - MOMENT) Object.assign(why, { moderator: last.by_name }, last.reason && { reason: last.reason });
      }
      await deliver(guild, user, settings.channel ?? '', build({ settings, store }, event, user, guild, why));
    },
  },
});
