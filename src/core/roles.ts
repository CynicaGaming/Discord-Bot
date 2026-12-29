import { PermissionsBitField, type GuildMember, type Role } from 'discord.js';

/** Handing one of these to everyone who joins would hand over the server. */
const POWERS = new PermissionsBitField([
  'Administrator',
  'ManageGuild',
  'ManageRoles',
  'ManageChannels',
  'ManageWebhooks',
  'ManageMessages',
  'BanMembers',
  'KickMembers',
  'ModerateMembers',
]);

/** Whether permissions include any that a moderator has. */
export const hasPowers = (permissions: bigint) => new PermissionsBitField(permissions).any(POWERS);

/** Why the bot can't or shouldn't give out this role, or null if it can. */
export function roleProblem(role: Role): string | null {
  if (role.managed) return 'Managed by an App';
  if (role.permissions.any(POWERS)) return 'Has Moderator Powers';
  if (!role.guild.members.me?.permissions.has('ManageRoles')) return 'Bot Needs Manage Roles';
  if (!role.editable) return 'Above the Bot';
  return null;
}

/** As Discord does, stops an admin from handing out roles at or above their own. */
export const outranks = (member: GuildMember, role: Role) =>
  member.guild.ownerId === member.id || member.roles.highest.comparePositionTo(role) > 0;
