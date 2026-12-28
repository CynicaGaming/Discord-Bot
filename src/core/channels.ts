import type { Guild, GuildChannelEditOptions } from 'discord.js';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';

/** Discord only lets a bot hand out, or take away, permissions in a channel that it has itself. */
export function reach(guild: Guild) {
  const { permissions } = guild.members.me!;
  return permissions.has(PermissionFlagsBits.Administrator) ? PermissionsBitField.All : permissions.bitfield & ~PermissionFlagsBits.ManageRoles;
}

export const LATE = 'Saved. Discord only allows two new names in ten minutes, so the channel gets its new name a bit later.';

/** Changes a channel's name or category. Returns true if Discord makes it wait, which an admin shouldn't have to. */
export function editChannel(channel: { edit(options: GuildChannelEditOptions): Promise<unknown> }, name: string, category: string | null): Promise<boolean> {
  const edit = channel.edit({ name, ...(category && { parent: category, lockPermissions: false }) });
  return Promise.race([edit.then(() => false), new Promise<true>((resolve) => setTimeout(resolve, 5000, true).unref())]);
}
