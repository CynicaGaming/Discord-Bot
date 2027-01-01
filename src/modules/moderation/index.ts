import { AuditLogEvent, GatewayIntentBits, MessageFlags, type AutocompleteInteraction, type ChatInputCommandInteraction, type GuildAuditLogsEntry } from 'discord.js';
import { cases, caseTables, type CaseKind } from '../../core/cases.ts';
import { FormError } from '../../core/form.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { inWords, parseLength } from '../../core/time.ts';
import { act, correct, history, may, note, requireMay, type Desk } from './act.ts';
import { answer, appealTable, pressAppeal, visit } from './appeals.ts';
import { bans, liftBans, tables } from './bans.ts';
import { COMMANDS, PUNISHMENTS } from './commands.ts';
import { lock, lockTable, openDue, slowmode, unlock } from './lock.ts';
import { confirmPurge, purge, stopPurge } from './purge.ts';
import { settings } from './settings.ts';

async function suggestLength(interaction: AutocompleteInteraction<'cached'>) {
  const { name, value } = interaction.options.getFocused(true);
  const typed = value.trim();
  const length = parseLength(typed);
  const isPast = name === 'since' || name === 'until';
  const isSlow = interaction.commandName === 'slowmode';
  if (isPast && /^\d{4}-\d\d?-\d\d?$/.test(typed)) return interaction.respond([{ name: typed, value: typed }]);
  if (isSlow && /^of?f?$|^0$/i.test(typed)) return interaction.respond([{ name: 'Off', value: 'off' }]);
  // A bare number is most likely the start of one of these.
  const choices = length ? [typed] : /^\d{1,4}$/.test(typed) ? (isSlow ? ['s', 'm', 'h'] : ['m', 'h', 'd', 'w']).map((unit) => typed + unit) : isSlow ? ['off', '5s', '10s', '30s', '1m', '5m', '1h'] : ['5m', '10m', '1h', '1d', '7d', '28d'];
  await interaction.respond(choices.map((value) => ({ name: value === 'off' ? 'Off' : `${inWords(parseLength(value) ?? 0)}${isPast ? ' ago' : ''}`, value })));
}

const RUN: Record<string, (interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) => Promise<unknown>> = {
  purge, lock, unlock, slowmode,
  async history(interaction, desk) {
    requireMay(desk, 'history', interaction.member);
    return interaction.reply({ ...history(desk, interaction.guild, interaction.options.getUser('member', true)), flags: desk.settings.hidden ? MessageFlags.Ephemeral : undefined });
  },
};

/** What was done in Discord itself or by another bot, or null if it isn't for the record. */
function fromAudit({ action, changes }: GuildAuditLogsEntry): { kind: CaseKind; length?: number } | null {
  if (action === AuditLogEvent.MemberBanAdd) return { kind: 'ban' };
  if (action === AuditLogEvent.MemberBanRemove) return { kind: 'unban' };
  if (action === AuditLogEvent.MemberKick) return { kind: 'kick' };
  const until = action === AuditLogEvent.MemberUpdate && (changes as { key: string; new?: unknown }[]).find((c) => c.key === 'communication_disabled_until');
  if (!until) return null;
  const left = Date.parse(String(until.new ?? '')) - Date.now();
  // Discord counts from a moment ago, which would turn an hour into 59 minutes.
  return left > 0 ? { kind: 'timeout', length: Math.ceil(left / 60_000) * 60_000 } : { kind: 'untimeout' };
}

/** For /purge, /lock and /slowmode. Manage Roles is what Discord calls changing a channel's permissions. */
const MANAGING = ['ReadMessageHistory', 'ManageMessages', 'ManageChannels', 'ManageRoles'] as const;

const module = defineModule({
  id: 'moderation',
  name: 'Moderation',
  description: 'Commands to warn, time out, kick and ban members, delete messages and lock channels, with a history for each member.',
  look: {
    hue: 12,
    icon: ['m14 13-8.381 8.38a1 1 0 0 1-3.001-3l8.384-8.381', 'm16 16 6-6', 'm21.5 10.5-8-8', 'm8 8 6-6', 'm8.5 7.5 8 8'],
    sample: { embed: { description: '**Timed Out** <@0> for 10 minutes', color: 0xf2b84b, fields: [{ name: 'Reason', value: 'Spamming in every channel' }] } },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.MessageContent],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ModerateMembers', 'KickMembers', 'BanMembers', 'ViewAuditLog', ...MANAGING],
  tables: `${caseTables};${tables};${appealTable};${lockTable}`,
  settings,
  noTest: true,
  page: { name: 'Appeals', mayOpen: (desk, member) => desk.settings.appeals && may(desk, 'unban', member), answer },
  visitor: { path: 'appeal', answer: visit },
  check({ escalation }) {
    const twice = escalation.find(({ warnings }, i) => escalation.findIndex((other) => other.warnings === warnings) !== i);
    if (twice) throw new FormError(`Warning Punishments: Only one punishment can be set for ${twice.warnings} warnings.`);
  },
  shieldedFor: 'Moderators',
  commands: Object.entries(COMMANDS).map(([name, { data, needs }]) => ({
    data,
    adapt: ({ allowedRoles, requireReason }) => ({
      // Hidden from members who can't use it. Discord only knows its own permissions, so with allowed roles everyone sees it.
      default_member_permissions: allowedRoles.length ? null : String(needs),
      options: data.options!.map((o) => (o.name === 'reason' && requireReason && PUNISHMENTS.includes(name) ? { ...o, required: true } : o)).sort((a, b) => Number(!!b.required) - Number(!!a.required)),
    }),
    run: RUN[name] ?? act,
    autocomplete: suggestLength,
  })),

  async component(interaction, { guild, ...desk }, action, userId, page, ...rest) {
    if (!interaction.inCachedGuild()) return;
    if (interaction.isMessageComponent() && action === 'purge') return confirmPurge(interaction, desk, userId, page, rest[0], rest[1]);
    if (interaction.isMessageComponent() && action === 'stop') return stopPurge(interaction, desk);
    if (action === 'appeal') return pressAppeal(interaction, desk, userId, page);
    if (action !== 'history') return correct(interaction, desk, action, userId, page);
    if (!interaction.isButton()) return;
    requireMay(desk, 'history', interaction.member);
    await interaction.update(history(desk, guild, await guild.client.users.fetch(userId), Number(page)));
  },

  saved: async ({ enabled }, guild) => (enabled ? lacking(guild, ['ModerateMembers', 'KickMembers', 'BanMembers', 'ViewAuditLog', ...MANAGING]) : undefined),

  events: {
    async guildAuditLogEntryCreate(desk, audit, guild) {
      const found = fromAudit(audit);
      const { targetId, executorId, reason } = audit;
      if (!found || !targetId) return;
      // Someone lifted a temporary ban by hand, or banned them again for good.
      if (found.kind === 'unban' || (found.kind === 'ban' && executorId !== guild.client.user.id)) bans(desk.store).set(guild.id, targetId, null);
      // What the bot does itself is on record already.
      if (executorId === guild.client.user.id) return;
      const person = async (id: string) => ({ id, displayName: guild.members.cache.get(id)?.displayName ?? (await guild.client.users.fetch(id).catch(() => null))?.displayName ?? id });
      // Only for /history: Activity Logs writes it to the log.
      cases(desk.store).add(guild.id, found.kind, await person(targetId), executorId ? await person(executorId) : 'Discord', reason ?? '', found.length ?? null);
    },
  },

  async tick(client, store) {
    await openDue(client, store, (guildId) => store.get(guildId, module).settings as unknown as Desk['settings']);
    await liftBans(client, store, async (guildId, userId) => {
      const guild = client.guilds.cache.get(guildId)!;
      const user = await client.users.fetch(userId).catch(() => null);
      const { settings } = store.get(guildId, module);
      note({ settings: settings as unknown as Desk['settings'], store }, guild, 'unban', { id: userId, displayName: user?.displayName ?? userId }, 'Moderation', 'The ban was temporary');
    });
  },
});

export default module;
