import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown, LabelBuilder, MessageFlags, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
  type ChatInputCommandInteraction, type Guild, type GuildMember, type MessageComponentInteraction, type ModalSubmitInteraction, type User,
} from 'discord.js';
import { linkTo } from '../../core/address.ts';
import { cases, KINDS, type Case, type CaseKind } from '../../core/cases.ts';
import { colorOf } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { denied, FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { log } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { DAY, HOUR, inWords, parseLength } from '../../core/time.ts';
import { bans } from './bans.ts';
import { COMMANDS, PUNISHMENTS } from './commands.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;
type Command = ChatInputCommandInteraction<'cached'>;

export const NO_REASON = 'No reason given';

export const may = ({ settings }: Pick<Desk, 'settings'>, name: string, member: GuildMember) =>
  member.permissions.has(COMMANDS[name].needs) || settings.allowedRoles.some((id) => member.roles.cache.has(id));
export function requireMay(desk: Desk, name: string, member: GuildMember) {
  if (may(desk, name, member)) return;
  throw denied('use this command');
}

/** Refuses what would let a moderator act on their equals or betters, or what the bot can't do anyway. */
function requireTarget({ settings }: Desk, kind: CaseKind, by: GuildMember, user: User, target: GuildMember | null) {
  const { guild } = by;
  if (user.id === by.id) throw new FormError("You can't use this command on yourself.", "Can't Do That");
  if (user.id === guild.client.user.id) throw new FormError("This command can't be used on the bot.", "Can't Do That");
  if (!target) {
    if (kind === 'ban') return;
    throw new FormError(`${user.displayName} isn't a member of the server.`, 'Member Not Found');
  }
  if (target.id === guild.ownerId) throw new FormError("The server owner can't be punished.", "Can't Do That");
  if (kind === 'untimeout') return;
  if (settings.protectedRoles.some((id) => target.roles.cache.has(id))) throw new FormError(`${target.displayName} has a protected role and can't be punished.`, 'Protected Member');
  if (by.id !== guild.ownerId && by.roles.highest.comparePositionTo(target.roles.highest) <= 0) throw new FormError(`${target.displayName}'s highest role is the same as yours, or above it.`, 'Higher Role');
  if (kind === 'warn') return;
  const can = { timeout: target.moderatable, kick: target.kickable, ban: target.bannable }[kind as 'timeout'];
  if (!can) throw new FormError(kind === 'timeout' ? `The bot can't time out ${target.displayName}. They are an administrator, or have a higher role than the bot.` : `The bot can't ${kind} ${target.displayName}. Check its permissions, and that its role is above theirs.`, 'Not Punished');
}

/** How long, in milliseconds, or null for good. */
function lengthOf(text: string | null, most: number) {
  if (!text) return null;
  const length = parseLength(text);
  if (!length) throw new FormError(`"${text.slice(0, 50)}" isn't a valid duration. Use a format such as 10m, 2h or 7d.`, 'Invalid Duration');
  if (length > most) throw new FormError(`Enter a duration of up to ${inWords(most)}.`, 'Duration Too Long');
  return length;
}

/** Puts it on the record and in the log. */
export function note({ settings, store }: Desk, guild: Guild, kind: CaseKind, who: { id: string; displayName: string }, by: { id: string; displayName: string } | string, reason: string, length: number | null = null) {
  const number = cases(store).add(guild.id, kind, who, by, reason, length);
  const isHarmless = kind === 'unban' || kind === 'untimeout';
  const action = [`Case ${number}`, length && `For ${inWords(length)}`, typeof by !== 'string' && `By <@${by.id}>`, `Reason: ${reason || NO_REASON}`].filter(Boolean).join('\n');
  log(store, guild, 'moderation', { title: `User ${KINDS[kind].title}`, level: isHarmless ? 'info' : 'warning', action, who });
  return number;
}

/** Returns false if they don't accept private messages. */
async function tell({ settings }: Desk, kind: CaseKind, user: User, guild: Guild, name: string, reason: string, length: number | null) {
  const content = fill(
    settings.message,
    { action: KINDS[kind].done, reason: reason || NO_REASON, length: length ? inWords(length) : kind === 'ban' ? 'permanently' : '', user: `${user}`, username: name, server: guild.name },
    1800,
  );
  // Names the server, so they always know who a private message is from.
  const link = kind === 'ban' && settings.appeals && linkTo(`appeal/${guild.id}`);
  return user.send(`${content}${link ? `\nAppeal this ban: ${link}` : ''}\n-# Sent from ${guild.name}`).then(() => true, () => false);
}

/** /warn, /timeout, /untimeout, /kick, /ban and /unban. */
export async function act(interaction: Command, desk: Desk) {
  const { settings, store } = desk;
  const { guild, member: by, options } = interaction;
  const kind = interaction.commandName as CaseKind;
  requireMay(desk, kind, by);
  const user = options.getUser('member', true);
  const target = options.getMember('member');
  const reason = options.getString('reason')?.trim() ?? '';
  if (kind !== 'unban') requireTarget(desk, kind, by, user, target);
  if (kind === 'untimeout' && !target!.isCommunicationDisabled()) throw new FormError(`${target!.displayName} isn't timed out right now.`, 'Not Timed Out');
  if (settings.requireReason && !reason && PUNISHMENTS.includes(kind)) throw new FormError('This server requires a reason. Add one with the `reason` option.', 'Reason Required');
  const length = kind === 'timeout' || kind === 'ban' ? lengthOf(options.getString('length'), kind === 'timeout' ? 28 * DAY : 3650 * DAY) : null;

  await interaction.deferReply({ flags: settings.hidden ? MessageFlags.Ephemeral : undefined });
  const isTold = settings.tell && target && !user.bot && ['warn', 'timeout', 'kick', 'ban'].includes(kind);
  // Before a kick or a ban, which end every way to reach them.
  const reached = isTold ? await tell(desk, kind, user, guild, target.displayName, reason, length) : null;
  const why = `${by.user.username}: ${reason || NO_REASON}`.slice(0, 500);
  try {
    if (kind === 'timeout') await target!.timeout(length, why);
    if (kind === 'untimeout') await target!.timeout(null, why);
    if (kind === 'kick') await target!.kick(why);
    if (kind === 'ban') {
      await guild.bans.create(user.id, { reason: why, deleteMessageSeconds: Number(options.getString('delete') ?? settings.banDeletes) });
      bans(store).set(guild.id, user.id, length && Date.now() + length);
    }
    if (kind === 'unban') {
      await guild.bans.remove(user.id, why);
      bans(store).set(guild.id, user.id, null);
    }
  } catch (error: any) {
    if (error?.code === 10026) throw new FormError(`${user.displayName} isn't banned from this server.`, 'Not Banned');
    fail('moderation', `/${kind} didn't work in ${guild.name}`, error);
    throw new FormError(`Discord rejected this action. Check the bot's permissions.${reached ? ' The member has already been notified.' : ''}`, 'Nothing Was Done');
  }
  const who = { id: user.id, displayName: target?.displayName ?? user.displayName };
  const number = note(desk, guild, kind, who, by, reason, length);
  const embed = new EmbedBuilder()
    .setColor(COLORS[kind])
    .setDescription(`**${KINDS[kind].title}** ${user} ${length ? `for ${inWords(length)}` : ''}`.trimEnd())
    .setFooter({ text: [`Case ${number}`, reached === false && 'Private message not delivered'].filter(Boolean).join('. ') });
  if (reason) embed.addFields({ name: 'Reason', value: reason });
  const total = cases(store).count(guild.id, user.id);
  if (kind === 'warn') {
    embed.addFields({ name: 'Total', value: summary(total) });
    const more = await escalate(desk, target!);
    if (more) embed.addFields({ name: 'Punishment', value: more });
  }
  return interaction.editReply({ embeds: [embed] });
}

/** What a member gets for reaching a number of warnings. Returns what to tell the moderator, if there is anything. */
async function escalate(desk: Desk, target: GuildMember) {
  const { settings, store } = desk;
  const { guild, user } = target;
  const count = cases(store).warnings(guild.id, user.id, settings.warnDays ? Date.now() - settings.warnDays * DAY : 0);
  const rule = settings.escalation.find(({ warnings }) => warnings === count);
  if (!rule) return null;
  const kind = rule.punish as 'timeout' | 'kick' | 'ban';
  const length = kind === 'timeout' ? rule.hours * HOUR : (kind === 'ban' && rule.days * DAY) || null;
  const reason = `Reached ${count} ${count === 1 ? 'warning' : 'warnings'}`;
  const failed = `The bot couldn't ${{ timeout: 'time out', kick: 'kick', ban: 'ban' }[kind]} ${target.displayName}. Check its permissions, and that its role is above theirs.`;
  if (!{ timeout: target.moderatable, kick: target.kickable, ban: target.bannable }[kind]) return failed;
  if (settings.tell && !user.bot) await tell(desk, kind, user, guild, target.displayName, reason, length);
  try {
    if (kind === 'timeout') await target.timeout(length, reason);
    if (kind === 'kick') await target.kick(reason);
    if (kind === 'ban') {
      await guild.bans.create(user.id, { reason, deleteMessageSeconds: Number(settings.banDeletes) });
      bans(store).set(guild.id, user.id, length && Date.now() + length);
    }
  } catch (error) {
    fail('moderation', `A punishment for warnings didn't work in ${guild.name}`, error);
    return failed;
  }
  note(desk, guild, kind, target, 'Moderation', reason, length);
  return `${KINDS[kind].title}${length ? ` for ${inWords(length)}` : ''}. ${reason}.`;
}

const COLORS: Record<CaseKind, number> = { warn: 0xf2b84b, timeout: 0xf2b84b, kick: 0xf07a6a, ban: 0xb3261e, untimeout: 0x8fdcb0, unban: 0x8fdcb0 };

const summary = (counts: { kind: CaseKind; n: number }[]) => counts.map(({ kind, n }) => `${n} ${n === 1 ? KINDS[kind].one : KINDS[kind].many}`).join(', ');

const PAGE = 8;

function line({ number, kind, by_id, by_name, reason, at, length }: Case) {
  const by = by_id ? `<@${by_id}>` : by_name;
  return `**${number}. ${KINDS[kind].title}**${length ? ` for ${inWords(length)}` : ''}, <t:${Math.floor(at / 1000)}:R> by ${by}\n${escapeMarkdown(reason || NO_REASON).slice(0, 300)}`;
}

/** One page of a member's record. */
export function history({ store }: Desk, guild: Guild, user: User, wanted = 0) {
  const data = cases(store);
  const counts = data.count(guild.id, user.id);
  const all = counts.reduce((sum, { n }) => sum + n, 0);
  const pages = Math.max(1, Math.ceil(all / PAGE));
  const page = Math.min(Math.max(0, wanted || 0), pages - 1);
  const found = data.of(guild.id, user.id, PAGE, page * PAGE);
  const embed = new EmbedBuilder()
    .setAuthor({ name: guild.members.cache.get(user.id)?.displayName ?? user.displayName, iconURL: user.displayAvatarURL() })
    .setColor(all ? colorOf(store, guild.id) : 0x8fdcb0)
    .setDescription(all ? `${summary(counts)}\n\n${found.map(line).join('\n\n')}`.slice(0, 4096) : 'No history.');
  if (!found.length) return { embeds: [embed], components: [] };
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`moderation:pick:${user.id}:${page}`)
    .setPlaceholder('Correct an entry')
    .addOptions(found.map((c) => ({ value: String(c.number), label: `${c.number}. ${KINDS[c.kind].title}`, description: (c.reason || NO_REASON).replace(/\s+/g, ' ').slice(0, 100).toWellFormed() })));
  const picker = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
  if (pages === 1) return { embeds: [embed], components: [picker] };
  embed.setFooter({ text: `Page ${page + 1} of ${pages}` });
  const button = (label: string, to: number) =>
    new ButtonBuilder().setCustomId(`moderation:history:${user.id}:${to}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(to < 0 || to >= pages);
  return { embeds: [embed], components: [picker, new ActionRowBuilder<ButtonBuilder>().addComponents(button('Newer', page - 1), button('Older', page + 1))] };
}

/** An entry that a moderator may correct. */
function correctable(desk: Desk, by: GuildMember, number: number) {
  requireMay(desk, 'history', by);
  const found = cases(desk.store).get(by.guild.id, number);
  if (!found) throw new FormError(`Case ${number} was deleted.`, 'No Longer Available');
  if (found.user_id === by.id) throw new FormError('Another moderator has to change your history.', "Can't Do That");
  return found;
}

/** The menu under a member's history, and the buttons and the form that follow. */
export async function correct(interaction: MessageComponentInteraction<'cached'> | ModalSubmitInteraction<'cached'>, desk: Desk, action: string, id: string, page: string) {
  const { guild, member: by } = interaction;
  const data = cases(desk.store);
  if (interaction.isStringSelectMenu()) {
    const found = correctable(desk, by, Number(interaction.values[0]));
    // Drawn anew, because Discord won't let anyone pick what is already picked.
    await interaction.update(history(desk, guild, await guild.client.users.fetch(id), Number(page)));
    const button = (what: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(`moderation:${what}:${found.number}`).setLabel(label).setStyle(style);
    return interaction.followUp({
      embeds: [new EmbedBuilder().setColor(colorOf(desk.store, guild.id)).setDescription(line(found))],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button('reason', 'Edit Reason', ButtonStyle.Primary), button('remove', 'Remove Entry', ButtonStyle.Danger))],
      flags: MessageFlags.Ephemeral,
    });
  }
  const found = correctable(desk, by, Number(id));
  if (action === 'reason' && !interaction.isModalSubmit()) {
    const input = new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setMaxLength(400);
    if (found.reason) input.setValue(found.reason.slice(0, 400));
    return interaction.showModal(new ModalBuilder().setCustomId(`moderation:reason:${found.number}`).setTitle(`Edit Case ${found.number}`).addLabelComponents(new LabelBuilder().setLabel('Reason').setTextInputComponent(input)));
  }
  const isRemoval = action === 'remove';
  const reason = interaction.isModalSubmit() ? interaction.fields.getTextInputValue('reason').trim() : '';
  if (!isRemoval && !reason) throw new FormError('Enter a reason.', 'Reason Required');
  if (isRemoval) data.remove(guild.id, found.number);
  else data.setReason(guild.id, found.number, reason);
  log(desk.store, guild, 'moderation', {
    title: isRemoval ? 'Case Removed' : 'Reason Changed',
    action: [`Case ${found.number}: ${KINDS[found.kind].title}`, `Reason: ${found.reason || NO_REASON}${isRemoval ? '' : ` → ${reason}`}`, `By <@${by.id}>`].join('\n'),
    who: { id: found.user_id, displayName: found.user_name },
  });
  const done = isRemoval ? success('Case Removed', `Case ${found.number} was removed. The action itself wasn't reversed.`) : success('Case Updated', `Case ${found.number} has a new reason.`);
  if (!interaction.isModalSubmit() || interaction.isFromMessage()) await interaction.update(done);
}
