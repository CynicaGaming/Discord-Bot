import { ApplicationCommandOptionType as Option, PermissionFlagsBits, type RESTPostAPIChatInputApplicationCommandsJSONBody as Data } from 'discord.js';

const member = (description: string) => ({ type: Option.User as const, name: 'member', description, required: true });
const reason = { type: Option.String as const, name: 'reason', description: 'Why. The member can see it', max_length: 400 };
const number = { type: Option.Integer as const, name: 'number', description: "The case's number, from /history", required: true, min_value: 1 };

/** Each command, and the permission in Discord that is as good as an allowed role. */
export const COMMANDS: Record<string, { data: Data; needs: bigint }> = {
  warn: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'warn', description: 'Warn a member and put it on their record', options: [member('Whom to warn'), reason] } },
  timeout: {
    needs: PermissionFlagsBits.ModerateMembers,
    data: {
      name: 'timeout',
      description: 'Stop a member from writing and talking for a while',
      options: [member('Whom to time out'), { type: Option.String, name: 'length', description: 'Such as 10m, 2h or 7d. At most 28 days', required: true, autocomplete: true }, reason],
    },
  },
  untimeout: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'untimeout', description: "End a member's time out early", options: [member('Whose time out to end'), reason] } },
  kick: { needs: PermissionFlagsBits.KickMembers, data: { name: 'kick', description: 'Remove a member, who can come back with an invite', options: [member('Whom to kick'), reason] } },
  ban: {
    needs: PermissionFlagsBits.BanMembers,
    data: {
      name: 'ban',
      description: "Ban someone, also if they aren't here",
      options: [
        member('Whom to ban'),
        reason,
        { type: Option.String, name: 'length', description: 'Such as 7d. Leave empty to ban for good', autocomplete: true },
        {
          type: Option.String,
          name: 'delete',
          description: 'How far back to delete their messages',
          choices: [{ name: "Don't Delete Any", value: '0' }, { name: 'Last Hour', value: '3600' }, { name: 'Last 24 Hours', value: '86400' }, { name: 'Last 7 Days', value: '604800' }],
        },
      ],
    },
  },
  unban: { needs: PermissionFlagsBits.BanMembers, data: { name: 'unban', description: 'Let someone who was banned come back', options: [member('Whom to unban. Their user ID works too'), reason] } },
  history: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'history', description: 'Show what was done about a member so far', options: [member('Whose history to show')] } },
  case: {
    needs: PermissionFlagsBits.ModerateMembers,
    data: {
      name: 'case',
      description: "Correct an entry in someone's history",
      options: [
        { type: Option.Subcommand, name: 'reason', description: 'Change the reason of a case', options: [number, { ...reason, required: true }] },
        { type: Option.Subcommand, name: 'remove', description: 'Remove a case that was a mistake', options: [number] },
      ],
    },
  },
};
