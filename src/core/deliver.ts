import type { Guild, MessageCreateOptions, User } from 'discord.js';

/** Posts in a channel, or privately to the user when the channel is null. A channel that is gone is skipped. */
export async function deliver(guild: Guild, user: User, channelId: string | null, message: MessageCreateOptions) {
  if (channelId === null) return user.send(message);
  const channel = guild.channels.cache.get(channelId);
  if (channel?.isSendable()) return channel.send(message);
}
