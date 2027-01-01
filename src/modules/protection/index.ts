import { ChannelType, GatewayIntentBits, type Guild, type PermissionsString } from 'discord.js';
import { caseTables } from '../../core/cases.ts';
import { FormError } from '../../core/form.ts';
import { hasLogChannel } from '../../core/log.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { hasPowers } from '../../core/roles.ts';
import { undo, type Desk } from './alert.ts';
import { lockdowns, tables } from './data.ts';
import { end, endByButton, endOld, joined } from './raid.ts';
import { settings } from './settings.ts';
import { watch } from './staff.ts';
import { answer, ask, panel, publish, start } from './verify.ts';

const FOR: Record<string, PermissionsString> = { timeout: 'ModerateMembers', kick: 'KickMembers', ban: 'BanMembers' };

/** What would keep it from working, for whoever saves. */
function problems({ settings, store }: Desk, guild: Guild) {
  const needed: PermissionsString[] = [
    ...(settings.raid && settings.pause ? (['ManageGuild'] as const) : []),
    ...(settings.raid && settings.punish !== 'none' ? [FOR[settings.punish]] : []),
    ...(settings.guard ? (['ViewAuditLog', 'KickMembers', 'ManageRoles'] as const) : []),
    ...(settings.verify ? (['ManageRoles'] as const) : []),
  ];
  const found = [];
  if ((settings.raid || settings.guard) && !hasLogChannel(store, guild.id)) found.push('Alerts only appear on the Logs page until a Log Channel is selected in Settings.');
  const above = settings.guard ? [...guild.roles.cache.values()].filter((r) => !r.managed && r.id !== guild.id && hasPowers(r.permissions.bitfield) && guild.members.me!.permissions.has('ManageRoles') && !r.editable) : [];
  if (above.length) found.push(`Move the bot's role above ${above.map((r) => r.name).join(', ')} to act on members with ${above.length === 1 ? 'it' : 'them'}.`);
  const open = settings.verify
    ? guild.channels.cache.filter((c) => c.type !== ChannelType.GuildCategory && !c.isThread() && c.id !== settings.channel && c.permissionsFor(guild.roles.everyone)?.has('ViewChannel')).size
    : 0;
  if (open) found.push(`New members can still see ${open} other ${open === 1 ? 'channel' : 'channels'}. Hide ${open === 1 ? 'it' : 'them'} from @everyone.`);
  const missing = lacking(guild, [...new Set(needed)]);
  return missing || found.length ? [missing ?? 'Saved.', ...found].join(' ') : undefined;
}

export default defineModule({
  id: 'protection',
  name: 'Server Protection',
  description: 'Stops raids and mass deletions, and verifies new members.',
  look: {
    hue: 215,
    icon: ['M20 13c0 5-3.500 7.500-7.660 8.950a1 1 0 0 1-.670-.010C7.500 20.500 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.500-1.200 6.240-2.720a1.170 1.170 0 0 1 1.520 0C14.510 3.810 17 5 19 5a1 1 0 0 1 1 1z', 'M12 8v4', 'M12 16h.01'],
    sample: { embed: { title: 'Raid Detected', description: '24 joins within 30 seconds\nInvites are paused', color: 0xf07a6a }, buttons: [{ label: 'End Lockdown', style: 4 }, { label: 'Undo', style: 2 }] },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ViewAuditLog', 'ManageGuild', 'ManageRoles', 'ModerateMembers', 'KickMembers', 'BanMembers'],
  tables: `${caseTables};${tables}`,
  settings,
  stays: true,
  noTest: true,

  check({ verify, verifiedRoles }) {
    if (verify && !verifiedRoles.length) throw new FormError('Verification: Select at least one verified role.');
  },
  async saved({ settings, store, enabled }, guild) {
    const lockdown = lockdowns(store).get(guild.id);
    if (lockdown && (!enabled || !settings.raid || !!lockdown.dry !== settings.logOnly)) await end(store, guild);
    await publish({ settings, store }, guild, enabled && settings.verify);
    return enabled ? problems({ settings, store }, guild) : undefined;
  },
  messages: async (desk, { guild }) => [{ label: `Verification Message${desk.settings.verify ? '' : ' (Off)'}`, channel: '', message: panel(desk, guild) }],

  events: {
    guildMemberAdd: (desk, member) => joined(desk, member),
    guildAuditLogEntryCreate: (desk, audit, guild) => watch(desk, audit, guild),
  },
  async component(interaction, desk, action, id) {
    if (!interaction.inCachedGuild()) return;
    if (interaction.isModalSubmit()) return answer(desk, interaction);
    if (action === 'verify') await start(desk, interaction);
    if (action === 'code') await ask(interaction);
    if (action === 'end') await endByButton(desk.store, interaction, Number(id));
    if (action === 'undo') await undo(desk.store, interaction, Number(id));
  },
  tick: (client, store) => endOld(client, store),
});
