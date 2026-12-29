import { ApplicationCommandOptionType as Option, PermissionFlagsBits, type RESTPostAPIChatInputApplicationCommandsJSONBody as Data } from 'discord.js';

const member = (description: string) => ({ type: Option.User as const, name: 'member', description, required: true });
const reason = (description: string) => ({ type: Option.String as const, name: 'reason', description, max_length: 400 });

/** Each command, and the permission in Discord that is as good as an allowed role. */
export const COMMANDS: Record<string, { data: Data; needs: bigint }> = {
  warn: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'warn', description: 'Warn a member', options: [member('Member to warn'), reason('Reason for the warning')] } },
  timeout: {
    needs: PermissionFlagsBits.ModerateMembers,
    data: {
      name: 'timeout',
      description: 'Time out a member',
      options: [member('Member to time out'), { type: Option.String, name: 'length', description: 'Duration, such as 10m, 2h or 7d (maximum 28 days)', required: true, autocomplete: true }, reason('Reason for the timeout')],
    },
  },
  untimeout: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'untimeout', description: "Remove a member's timeout", options: [member('Member to remove the timeout from'), reason('Reason for the removal')] } },
  kick: { needs: PermissionFlagsBits.KickMembers, data: { name: 'kick', description: 'Kick a member', options: [member('Member to kick'), reason('Reason for the kick')] } },
  ban: {
    needs: PermissionFlagsBits.BanMembers,
    data: {
      name: 'ban',
      description: 'Ban a user permanently or temporarily',
      options: [
        member('User or user ID to ban'),
        reason('Reason for the ban'),
        { type: Option.String, name: 'length', description: 'Duration, such as 7d (permanent if empty)', autocomplete: true },
        {
          type: Option.String,
          name: 'delete',
          description: 'Message history to delete',
          choices: [{ name: 'None', value: '0' }, { name: 'Last Hour', value: '3600' }, { name: 'Last 24 Hours', value: '86400' }, { name: 'Last 7 Days', value: '604800' }],
        },
      ],
    },
  },
  unban: { needs: PermissionFlagsBits.BanMembers, data: { name: 'unban', description: 'Unban a user', options: [member('User or user ID to unban'), reason('Reason for the unban')] } },
  history: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'history', description: "View or correct a member's moderation history", options: [member('Member to view')] } },
};
