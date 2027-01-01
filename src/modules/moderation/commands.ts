import { ApplicationCommandOptionType as Option, ChannelType, PermissionFlagsBits, type RESTPostAPIChatInputApplicationCommandsJSONBody as Data } from 'discord.js';
import { SHIELD } from '../../core/module.ts';

const member = (description = 'Member') => ({ type: Option.User as const, name: 'member', description, required: true });
const reason = { type: Option.String as const, name: 'reason', description: 'Reason', max_length: 400 };

/** The most messages that /purge messages deletes at once. */
export const MOST = 1000;
const WRITTEN = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildStageVoice] as const;
const LOCKABLE = [...WRITTEN, ChannelType.GuildForum, ChannelType.GuildMedia];
const channel = (description: string, types: readonly ChannelType[]) => ({ type: Option.Channel as const, name: 'channel', description, channel_types: types as any });
const since = { type: Option.String as const, name: 'since', description: 'Such as 12h, 7d or 2026-12-25', autocomplete: true };
const until = { type: Option.String as const, name: 'until', description: 'Such as 1d or 2026-12-31. Defaults to now', autocomplete: true };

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
  purge: {
    needs: PermissionFlagsBits.ManageMessages,
    data: {
      name: 'purge',
      description: 'Delete messages',
      options: [
        {
          type: Option.Subcommand, name: 'messages', description: `${SHIELD}Delete a channel's latest messages, except pinned ones`,
          options: [{ type: Option.Integer, name: 'amount', description: 'Up to 1,000', min_value: 1, max_value: MOST }, since, until, channel('Defaults to this channel', [...WRITTEN, ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.AnnouncementThread])],
        },
        {
          type: Option.Subcommand, name: 'member', description: `${SHIELD}Delete a member's messages`,
          options: [member('Member or user ID'), { ...since, description: `${since.description}. Defaults to all time` }, until, channel('Defaults to every channel', [...WRITTEN, ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.AnnouncementThread])],
        },
      ],
    },
  },
  lock: {
    needs: PermissionFlagsBits.ManageChannels,
    data: {
      name: 'lock', description: `${SHIELD}Stop members from writing in a channel`,
      options: [channel('Defaults to this channel', LOCKABLE), { type: Option.String, name: 'length', description: 'Such as 30m or 2h. Defaults to until you unlock it', autocomplete: true }, reason],
    },
  },
  unlock: { needs: PermissionFlagsBits.ManageChannels, data: { name: 'unlock', description: `${SHIELD}Let members write in a channel again`, options: [channel('Defaults to this channel', LOCKABLE)] } },
  slowmode: {
    needs: PermissionFlagsBits.ManageChannels,
    data: {
      name: 'slowmode', description: `${SHIELD}Set how long members wait between messages`,
      options: [{ type: Option.String, name: 'length', description: 'Such as 10s or 5m, up to 6h. Use off to turn it off', required: true, autocomplete: true }, channel('Defaults to this channel', LOCKABLE)],
    },
  },
  history: { needs: PermissionFlagsBits.ModerateMembers, data: { name: 'history', description: `${SHIELD}View or correct a member's moderation history`, options: [member()] } },
};
