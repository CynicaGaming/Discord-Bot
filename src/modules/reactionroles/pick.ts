import type { GuildMember } from 'discord.js';
import { roleProblem } from '../../core/roles.ts';
import type { Option, Post, RoleSettings } from './settings.ts';

/** Why a member can't pick here, or null. */
export function refusal({ allowedRoles, ignoredRoles }: RoleSettings, post: Post, member: GuildMember) {
  if (!post.enabled) return 'These roles are turned off.';
  const has = (id: string) => member.roles.cache.has(id);
  return ignoredRoles.some(has) || (allowedRoles.length && !allowedRoles.some(has)) ? "You don't have permission to choose roles." : null;
}

/** A choice counts as picked when the member has all of its roles. */
export const isPicked = (option: Option, member: GuildMember) => option.roles.length > 0 && option.roles.every((id) => member.roles.cache.has(id));

export const NOTHING = 'No changes made.';
export const STAYS = "You already have this role. It can't be removed.";

/** Gives and takes roles until the member has those of the picked choices, and says what changed. */
export async function change(member: GuildMember, add: Option[], remove: Option[]) {
  // Checked again: a role may have gained powers or been moved since it was picked.
  const usable = (id: string) => {
    const role = member.guild.roles.cache.get(id);
    return !!role && !roleProblem(role);
  };
  const wanted = new Set(add.flatMap((o) => o.roles));
  const given = [...wanted].filter((id) => !member.roles.cache.has(id));
  const taken = [...new Set(remove.flatMap((o) => o.roles))].filter((id) => !wanted.has(id) && member.roles.cache.has(id));
  const [adding, removing] = [given.filter(usable), taken.filter(usable)];
  if (adding.length) await member.roles.add(adding, 'Reaction Roles');
  if (removing.length) await member.roles.remove(removing, 'Reaction Roles');
  const list = (ids: string[]) => ids.map((id) => `<@&${id}>`).join(' ');
  const said = [adding.length && `Added ${list(adding)}.`, removing.length && `Removed ${list(removing)}.`];
  if (adding.length + removing.length < given.length + taken.length) said.push("Some roles couldn't be changed. Contact an administrator.");
  return said.filter(Boolean).join(' ') || NOTHING;
}

/** What picking one choice does: it's added, or removed if the member has it. */
export function toggle(post: Post, option: Option, member: GuildMember) {
  if (isPicked(option, member)) return post.removable ? change(member, [], [option]) : STAYS;
  return change(member, [option], post.multiple ? [] : post.options.filter((o) => o !== option));
}

/** Exactly these choices, as picked in the menu. */
export function set(post: Post, ids: string[], member: GuildMember) {
  const chosen = post.options.filter((o) => ids.includes(o.id));
  const others = post.options.filter((o) => !ids.includes(o.id) && isPicked(o, member));
  // Without multiple roles, a new choice replaces the old one even if roles can't just be handed back.
  const dropped = post.removable || (!post.multiple && chosen.length) ? others : [];
  return change(member, chosen, dropped);
}
