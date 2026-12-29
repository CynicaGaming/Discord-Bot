import { ApplicationCommandOptionType as Option, PermissionFlagsBits, type RESTPostAPIChatInputApplicationCommandsJSONBody as Data } from 'discord.js';
import { SHIELD } from '../../core/module.ts';

const member = (description = 'Member') => ({ type: Option.User as const, name: 'member', description, required: true });
const reason = { type: Option.String as const, name: 'reason', description: 'Reason', max_length: 400 };

/** What Require Reason is about. */
export const PUNISHMENTS = ['warn', 'timeout', 'kick', 'ban'];

/** Each command, and the permission in Discord that is as good as an allowed role. */
export const COMMANDS: Record<string, { data: Data; needs: bigint }> = {
  warn: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'warn', description: `${SHIELD}Warn a member`, options: [member(), reason] } },
  timeout: {
    needs: PermissionFlagsBits.ModerateMembers,
    data: {
      name: 'timeout',
      description: `${SHIELD}Time out a member`,
      options: [member(), { type: Option.String, name: 'length', description: 'Such as 10m, 2h or 7d. Up to 28 days', required: true, autocomplete: true }, reason],
    },
  },
  untimeout: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'untimeout', description: `${SHIELD}Remove a timeout`, options: [member(), reason] } },
  kick: { needs: PermissionFlagsBits.KickMembers, data: { name: 'kick', description: `${SHIELD}Kick a member`, options: [member(), reason] } },
  ban: {
    needs: PermissionFlagsBits.BanMembers,
    data: {
      name: 'ban',
      description: `${SHIELD}Ban a user`,
      options: [
        member('Member or user ID'),
        reason,
        { type: Option.String, name: 'length', description: 'Such as 7d. Defaults to permanent', autocomplete: true },
        {
          type: Option.String,
          name: 'delete',
          description: 'Recent messages to delete',
          choices: [{ name: 'None', value: '0' }, { name: 'Last Hour', value: '3600' }, { name: 'Last 24 Hours', value: '86400' }, { name: 'Last 7 Days', value: '604800' }],
        },
      ],
    },
  },
  unban: { needs: PermissionFlagsBits.BanMembers, data: { name: 'unban', description: `${SHIELD}Unban a user`, options: [member('User or user ID'), reason] } },
  history: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'history', description: `${SHIELD}View or correct a member's moderation history`, options: [member()] } },
};
