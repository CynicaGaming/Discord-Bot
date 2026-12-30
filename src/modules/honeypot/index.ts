import { GatewayIntentBits, type Guild, type GuildMember } from 'discord.js';
import { notice } from '../../core/embed.ts';
import { cases, caseTables, KINDS } from '../../core/cases.ts';
import { fill } from '../../core/fill.ts';
import { log, logFailure } from '../../core/log.ts';
import { erase, recordOf } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { inTurn } from '../../core/turns.ts';
import { ALWAYS, bait, lacks, poster, pots, publish, tables, turnOff, type Desk } from './channel.ts';
import { settings, type HoneypotSettings, type Punishment } from './settings.ts';

const privately = ({ settings, store }: Pick<Desk, 'settings' | 'store'>, { user, displayName, guild }: GuildMember, kind: Exclude<Punishment, 'none'>, channel: string) =>
  notice(store, guild.id, fill(settings.dmMessage, { action: KINDS[kind].done, channel, user: `${user}`, username: displayName, server: guild.name }, 1800), { from: guild });

/** Deletes what someone wrote lately, as far as the bot has seen it. A ban does that by itself. */
async function purge(guild: Guild, userId: string, since: number) {
  let count = 0;
  for (const channel of guild.channels.cache.values()) {
    const ids = channel.isTextBased() ? channel.messages.cache.filter((m) => m.author?.id === userId && m.createdTimestamp >= since).map((m) => m.id) : [];
    if (!ids.length) continue;
    await erase(guild, channel.id, ids).then(() => (count += ids.length), (error) => fail('honeypot', `Couldn't delete messages in #${channel.name}, ${guild.name}`, error));
  }
  return count;
}

/** Whoever was caught a moment ago. Several posts in a row count once. */
const lately = new Map<string, number>();
const MOMENT = 10_000;

async function caught({ settings, store, guild }: Desk, member: GuildMember, how: 'post' | 'react', channelId: string, text?: string) {
  const kind = (how === 'post' ? settings.onPost : settings.onReact) as Exclude<Punishment, 'none'>;
  const now = Date.now();
  for (const [key, at] of lately) if (now - at >= MOMENT) lately.delete(key);
  const key = `${guild.id} ${member.id} ${how}`;
  if (lately.has(key)) return;
  lately.set(key, now);

  const channel = guild.channels.cache.get(channelId)!.name;
  const reason = `${how === 'post' ? 'Posted' : 'Reacted'} in #${channel}`;
  const entry = { title: how === 'post' ? 'Someone Posted' : 'Someone Reacted', who: member, channelId, text };
  if ((kind === 'kick' && !member.kickable) || (kind === 'ban' && !member.bannable)) {
    return log(store, guild, 'honeypot', { ...entry, level: 'error', action: `Couldn't ${kind}: check that the bot's role is above theirs. Nobody can ${kind} the server's owner` });
  }
  // Before a kick or a ban, which end every way to reach them.
  const isTold = settings.dm && (await member.send(privately({ settings, store }, member, kind, channel)).then(() => true, () => false));
  const seconds = Number(settings.purge);
  try {
    if (kind === 'kick') await member.kick(`Honeypot: ${reason}`);
    if (kind === 'ban') await member.ban({ reason: `Honeypot: ${reason}`, deleteMessageSeconds: seconds });
  } catch (error) {
    return logFailure(store, guild, 'honeypot', error, { ...entry, action: `Couldn't ${kind}: rejected by Discord` });
  }
  const number = cases(store).add(guild.id, kind, member, 'Honeypot', reason);
  const deleted = kind === 'kick' && seconds ? await purge(guild, member.id, now - seconds * 1000) : 0;
  const action = [
    `${KINDS[kind].title}, case ${number}`,
    deleted && `Deleted ${deleted} recent ${deleted === 1 ? 'message' : 'messages'}`,
    settings.dm && !isTold && "Private message not delivered",
  ].filter(Boolean).join('\n');
  log(store, guild, 'honeypot', { ...entry, level: 'warning', action });
}

const isIgnored = (settings: HoneypotSettings, member: GuildMember) => settings.ignoredRoles.some((id) => member.roles.cache.has(id));

/** Servers whose message is as this version of the bot writes it. */
const upToDate = new Set<string>();
/** Two at once would make two channels. */
const publishInTurn = (desk: Desk, enabled: boolean) =>
  inTurn(`honeypot ${desk.guild.id}`, async () => {
    const problem = await publish(desk, enabled);
    upToDate.add(desk.guild.id);
    return problem;
  });

/** Servers where making the channel didn't work, and when to try again. */
const notBefore = new Map<string, number>();

const module = defineModule({
  id: 'honeypot',
  name: 'Honeypot',
  description: 'Catches spam bots by punishing anyone who posts or reacts in a decoy channel.',
  look: {
    hue: 75,
    icon: ['M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z', 'M12 8v4', 'M12 16h.01'],
    sample: { embed: { title: "Don't Post or React Here", description: 'This channel catches spam bots. Anyone who posts here is banned, and anyone who reacts is warned.', color: 0xb3261e }, reactions: ['🍯'] },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.MessageContent],
  permissions: [...ALWAYS, 'AddReactions', 'KickMembers', 'BanMembers'],
  tables: `${caseTables}; ${tables}`,
  settings,
  stays: true,
  noTest: true,

  saved: ({ settings, store, enabled }, guild) => publishInTurn({ settings, store, guild }, enabled),

  async messages({ settings, store }, member) {
    const kind = [settings.onPost, settings.onReact].find((k) => k !== 'none') as Exclude<Punishment, 'none'> | undefined;
    const emoji = bait(settings, member.guild);
    return [
      { label: `In #${settings.name}`, channel: '', message: poster({ settings, store, guild: member.guild }), reactions: emoji ? [emoji] : [] },
      ...(settings.dm && kind ? [{ label: 'Private Message', channel: null, message: privately({ settings, store }, member, kind, settings.name) }] : []),
    ];
  },

  events: {
    async messageCreate({ settings, store }, message) {
      const { guild, author, channelId } = message;
      if (!guild || settings.onPost === 'none' || author.bot || message.webhookId || message.system) return;
      if (pots(store).get(guild.id)?.channel_id !== channelId) return;
      const member = message.member ?? (await guild.members.fetch(author.id));
      if (isIgnored(settings, member)) return;
      await Promise.all([erase(guild, channelId, [message.id], { logged: [message.id] }), caught({ settings, store, guild }, member, 'post', channelId, recordOf(message))]);
    },

    async messageReactionAdd({ settings, store }, reaction, user) {
      const { guild, channelId } = reaction.message;
      if (!guild || settings.onReact === 'none' || user.id === guild.client.user.id) return;
      if (pots(store).get(guild.id)?.channel_id !== channelId) return;
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member || member.user.bot || isIgnored(settings, member)) return;
      await Promise.all([reaction.users.remove(user.id), caught({ settings, store, guild }, member, 'react', channelId)]);
    },

    async channelDelete({ settings, store }, channel) {
      if (!channel.isDMBased() && pots(store).get(channel.guild.id)?.channel_id === channel.id) turnOff({ settings, store, guild: channel.guild });
    },
  },

  /** Finds what the events missed while the bot was away, makes the channel once the bot is allowed to, and brings the message up to date after an update. */
  async tick(client, store) {
    for (const guild of client.guilds.cache.values()) {
      const { enabled, settings } = store.get(guild.id, module);
      if (!enabled || !guild.available) continue;
      const desk = { settings: settings as unknown as HoneypotSettings, store, guild };
      const pot = pots(store).get(guild.id);
      if (pot && !guild.channels.cache.has(pot.channel_id)) {
        turnOff(desk);
        continue;
      }
      if ((pot && upToDate.has(guild.id)) || Date.now() < (notBefore.get(guild.id) ?? 0) || lacks(desk)) continue;
      await publishInTurn(desk, true).catch((error) => {
        notBefore.set(guild.id, Date.now() + 5 * 60_000);
        logFailure(store, guild, 'honeypot', error);
      });
    }
  },
});

export default module;
