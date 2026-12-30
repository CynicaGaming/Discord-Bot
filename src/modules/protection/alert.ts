import { ButtonBuilder, ButtonStyle, PermissionFlagsBits, type Guild, type GuildMember, type MessageComponentInteraction } from 'discord.js';
import { cases } from '../../core/cases.ts';
import { FormError } from '../../core/form.ts';
import { log, logFailure, type Entry } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import { staffOf } from '../../core/staff.ts';
import type { Store } from '../../core/store.ts';
import { records } from './data.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;
/** Who decided, in the record of a member. */
export const NAME = 'Server Protection';
export const LOG_ONLY = 'Log Only: no action was taken';

export const undoButton = (actId: number) => new ButtonBuilder().setCustomId(`protection:undo:${actId}`).setLabel('Undo').setStyle(ButtonStyle.Secondary);

/** An entry that administrators should see now. */
export const alert = ({ settings, store }: Desk, guild: Guild, entry: Entry) =>
  log(store, guild, 'protection', { level: 'error', notify: settings.notify ? staffOf(store, guild.id) : [], ...entry });

/** Administrator Roles aren't enough: whoever was stopped may have had one. */
export function requireAdministrator(member: GuildMember) {
  if (!member.permissions.has(PermissionFlagsBits.Administrator)) throw new FormError('Only members with the **Administrator** permission can do this.', 'Administrators Only');
}

/** Takes back what was done to each member, as far as that is possible. */
export async function undo(store: Store, interaction: MessageComponentInteraction<'cached'>, actId: number) {
  const { guild, member: by } = interaction;
  requireAdministrator(by);
  const data = records(store);
  const all = data.isOf(guild.id, actId) ? data.of(actId).filter((d) => d.what !== 'none' && d.what !== 'kick') : [];
  if (!all.length) throw new FormError('Everything here was already undone.', 'Nothing to Undo');
  await interaction.deferUpdate();
  const why = `Undone by ${by.user.username}`;
  let count = 0;
  let failed = 0;
  for (const { userId, what, roles } of all) {
    try {
      const member = await guild.members.fetch(userId).catch((error) => {
        if (error?.code === 10007) return null;
        throw error;
      });
      if (what === 'ban') {
        // Already unbanned by someone is fine.
        await guild.bans.remove(userId, why).catch((error) => {
          if (error?.code !== 10026) throw error;
        });
        cases(store).add(guild.id, 'unban', { id: userId, displayName: guild.client.users.cache.get(userId)?.displayName ?? userId }, by, why);
      } else if (member && what === 'timeout') {
        await member.timeout(null, why);
        cases(store).add(guild.id, 'untimeout', member, by, why);
      } else if (member) {
        await member.roles.add(roles.filter((id) => guild.roles.cache.get(id)?.editable), why);
      }
      data.remove(actId, userId);
      count++;
    } catch (error) {
      failed++;
      logFailure(store, guild, 'protection', error, { who: userId });
    }
  }
  log(store, guild, 'protection', { title: 'Protection Undone', action: [`${count} ${count === 1 ? 'member' : 'members'} restored`, failed && `${failed} failed`, `By <@${by.id}>`].filter(Boolean).join('\n') });
  // Stays while there is something left to try again.
  if (!failed) await interaction.editReply({ components: [] });
}
