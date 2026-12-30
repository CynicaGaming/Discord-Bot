import { Collection, PermissionsBitField, type Guild, type GuildMember, type Role } from 'discord.js';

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

/** The same member, as if this were their only role. Nothing is changed in Discord. */
export function withOnly(member: GuildMember, role: Role): GuildMember {
  const everyone = member.guild.roles.cache.get(member.guild.id);
  const roles = [role, ...(everyone ? [everyone] : [])];
  return Object.create(member, {
    // Set here, because Discord gives the owner every permission whatever their roles are.
    permissions: { value: new PermissionsBitField(roles.map((r) => r.permissions.bitfield)).freeze() },
    roles: { value: { cache: new Collection(roles.map((r) => [r.id, r])), highest: role } },
  });
}

/** The ones among these permissions that only moderators have. */
export const powersIn = (permissions: bigint) => new PermissionsBitField(permissions & POWERS.bitfield).toArray();
export const hasPowers = (permissions: bigint) => powersIn(permissions).length > 0;

/** Why the bot can't or shouldn't give out this role, or null if it can. */
export function roleProblem(role: Role): string | null {
  if (role.managed) return 'Managed by an App';
  if (role.permissions.any(POWERS)) return 'Has Moderator Powers';
  if (!role.guild.members.me?.permissions.has('ManageRoles')) return 'Bot Needs Manage Roles';
  if (!role.editable) return 'Above the Bot';
  return null;
}

/** The roles among these that can be given out right now. Asked every time: one may have gained powers or been moved since it was picked. */
export const givable = (guild: Guild, ids: Iterable<string>) =>
  [...ids].filter((id) => {
    const role = guild.roles.cache.get(id);
    return !!role && !roleProblem(role);
  });

/** What Allowed Roles and Ignored Roles mean in every module: an ignored role wins, and with no allowed role everyone is allowed. */
export function isAllowed({ allowedRoles, ignoredRoles }: { allowedRoles: readonly string[]; ignoredRoles: readonly string[] }, { roles }: { roles: { cache: { has(id: string): boolean } } }) {
  const has = (id: string) => roles.cache.has(id);
  return !ignoredRoles.some(has) && (!allowedRoles.length || allowedRoles.some(has));
}

/** As Discord does, stops an admin from handing out roles at or above their own. */
export const outranks = (member: GuildMember, role: Role) =>
  member.guild.ownerId === member.id || member.roles.highest.comparePositionTo(role) > 0;
