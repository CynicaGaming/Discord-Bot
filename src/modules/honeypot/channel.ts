import { ChannelType, OverwriteType, PermissionFlagsBits, type Guild, type PermissionsString, type TextChannel } from 'discord.js';
import { KINDS } from '../../core/cases.ts';
import { editChannel, LATE, reach } from '../../core/channels.ts';
import { buildMessage } from '../../core/embed.ts';
import { emojiOf, react } from '../../core/emoji.ts';
import { log } from '../../core/log.ts';
import { lacking } from '../../core/messages.ts';
import type { Settings, Store } from '../../core/store.ts';
import type { HoneypotSettings, Punishment } from './settings.ts';

export interface Desk {
  settings: HoneypotSettings;
  store: Store;
  guild: Guild;
}

export const tables = `
  CREATE TABLE IF NOT EXISTS honeypot (
    guild_id   TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    message_id TEXT,
    name       TEXT NOT NULL -- As in the settings. Discord writes a channel's name its own way.
  )`;

type Pot = { channel_id: string; message_id: string | null; name: string };
export const pots = ({ db }: Store) => ({
  get: (guildId: string) => db.prepare('SELECT * FROM honeypot WHERE guild_id = ?').get(guildId) as Pot | undefined,
  save: (guildId: string, pot: Pot) => void db.prepare('INSERT OR REPLACE INTO honeypot VALUES (?, ?, ?, ?)').run(guildId, pot.channel_id, pot.message_id, pot.name),
  drop: (guildId: string) => void db.prepare('DELETE FROM honeypot WHERE guild_id = ?').run(guildId),
});

const { ViewChannel, SendMessages, AddReactions, ReadMessageHistory, EmbedLinks, ManageMessages, ManageChannels, CreatePublicThreads, CreatePrivateThreads } = PermissionFlagsBits;
const EVERYONE = ViewChannel | SendMessages | AddReactions | ReadMessageHistory;

export const ALWAYS: PermissionsString[] = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'ManageMessages', 'ManageChannels'];
/** The bot's own reaction to the message, if reacting has a consequence. */
export const bait = (settings: HoneypotSettings, guild: Guild) => (settings.onReact !== 'none' && settings.reaction ? emojiOf(guild, settings.reaction) : null);

/** What the bot lacks for these settings, as a warning. */
export const lacks = ({ settings, guild }: Desk) => {
  const does = (kind: Punishment) => settings.onPost === kind || settings.onReact === kind;
  return lacking(guild, [...ALWAYS, ...(bait(settings, guild) ? (['AddReactions'] as const) : []), ...(does('kick') ? (['KickMembers'] as const) : []), ...(does('ban') ? (['BanMembers'] as const) : [])]);
};

/** "banned", or what to say when nothing happens. */
const wordFor = (kind: string) => (kind === 'none' ? 'left alone' : KINDS[kind as Exclude<Punishment, 'none'>].done);

export const poster = ({ settings, store, guild }: Desk) =>
  buildMessage({ settings, store }, guild.id, 'message', { server: guild.name, posting: wordFor(settings.onPost), reacting: wordFor(settings.onReact) });

/** Makes the channel and its message match the settings. Returns what the admin should know. */
export async function publish(desk: Desk, enabled: boolean): Promise<string | undefined> {
  const { settings, store, guild } = desk;
  const { name, category } = settings;
  const data = pots(store);
  const pot = data.get(guild.id);
  let channel = guild.channels.cache.get(pot?.channel_id ?? '') as TextChannel | undefined;
  if (!enabled) {
    // It would go on telling people that they get punished.
    await channel?.delete('Honeypot was turned off');
    return data.drop(guild.id);
  }
  const problem = lacks(desk);
  if (problem) return problem;

  let isLate = false;
  let messageId = pot?.message_id ?? null;
  if (!channel) {
    const mine = reach(guild);
    channel = await guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent: category,
      permissionOverwrites: [
        // Threads would be a place to talk where nothing happens.
        { id: guild.id, type: OverwriteType.Role, allow: EVERYONE & mine, deny: (CreatePublicThreads | CreatePrivateThreads) & mine },
        { id: guild.client.user.id, type: OverwriteType.Member, allow: (EVERYONE | EmbedLinks | ManageMessages | ManageChannels) & mine },
      ],
    });
    messageId = null;
  } else if (pot!.name !== name || (category && channel.parentId !== category)) {
    isLate = await editChannel(channel, name, category);
  }
  // Saved before the message, or a failure there would make another channel next time.
  data.save(guild.id, { channel_id: channel.id, message_id: messageId, name });
  // Both, so that a plain message takes the place of an embed.
  const content = { content: '', embeds: [], ...poster(desk) };
  const old = messageId ? await channel.messages.fetch({ message: messageId, force: true }).catch((error) => {
    // Deleted by someone.
    if (error?.code !== 10008) throw error;
  }) : null;
  const message = old ? await old.edit(content) : await channel.send(content);
  if (!old) data.save(guild.id, { channel_id: channel.id, message_id: message.id, name });
  const emoji = bait(settings, guild);
  await react(message, emoji ? [emoji] : []);
  if (settings.onPost === 'none' && settings.onReact === 'none') return 'Saved, but nothing happens to anyone yet. Pick a punishment.';
  if (isLate) return LATE;
}

/** The channel was deleted in Discord, so the module goes off. Otherwise the bot would make it again. */
export function turnOff({ settings, store, guild }: Desk) {
  pots(store).drop(guild.id);
  store.save(guild.id, { id: 'honeypot' }, { enabled: false, settings: settings as unknown as Settings });
  log(store, guild, 'honeypot', { title: 'Turned Off', level: 'warning', action: 'Its channel was deleted in Discord' });
}
