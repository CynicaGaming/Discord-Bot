import { MessageFlags, SlashCommandBuilder, type AutocompleteInteraction, type ChatInputCommandInteraction, type GuildMember, type MessageComponentInteraction, type ModalSubmitInteraction, type SlashCommandSubcommandBuilder } from 'discord.js';
import { notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { SHIELD } from '../../core/module.ts';
import { isStaff } from '../../core/staff.ts';
import { inWords, MINUTE, parseLength } from '../../core/time.ts';
import { minuteIn, zoneOf } from '../../core/zone.ts';
import { cancel, create, lineup, remove, signUp, urlOf } from './actions.ts';
import { events, type Answer } from './data.ts';
import { goingTo, type Desk } from './post.ts';
import { eventFields, REPEATS } from './settings.ts';
import { momentOf } from './when.ts';

const which = (s: SlashCommandSubcommandBuilder) => s.addIntegerOption((o) => o.setName('event').setDescription('Event').setRequired(true).setAutocomplete(true));
export const data = new SlashCommandBuilder()
  .setName('event')
  .setDescription('View and manage events')
  .addSubcommand((s) =>
    s.setName('create').setDescription(`${SHIELD}Create an event`)
      .addStringOption((o) => o.setName('name').setDescription('Name').setMaxLength(eventFields.name.maxLength).setRequired(true))
      .addStringOption((o) => o.setName('starts').setDescription('Such as friday 8pm, tomorrow 20:00 or 2026-12-31 20:00').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName('length').setDescription('Such as 90m or 2h').setAutocomplete(true))
      .addStringOption((o) => o.setName('repeats').setDescription('How often it repeats').addChoices(REPEATS.map(({ value, label }) => ({ name: label, value }))))
      .addIntegerOption((o) => o.setName('limit').setDescription('How many members can go').setMinValue(1).setMaxValue(eventFields.limit.max))
      .addStringOption((o) => o.setName('positions').setDescription('Separated by commas, such as Tank: 2, Healer: 2').setMaxLength(eventFields.positions.maxLength))
      .addStringOption((o) => o.setName('location').setDescription('Location').setMaxLength(eventFields.location.maxLength))
      .addStringOption((o) => o.setName('description').setDescription('Description').setMaxLength(eventFields.description.maxLength)),
  )
  .addSubcommand((s) => which(s.setName('skip').setDescription(`${SHIELD}Cancel the next date of an event that repeats`)))
  .addSubcommand((s) => which(s.setName('cancel').setDescription(`${SHIELD}Cancel an event for good`)))
  .addSubcommand((s) => which(s.setName('delete').setDescription(`${SHIELD}Delete an event and its sign-ups`)))
  .addSubcommand((s) => s.setName('list').setDescription('View upcoming events'))
  .toJSON();

const quietly = { flags: MessageFlags.Ephemeral } as const;
const maySee = (desk: Pick<Desk, 'guild'>, member: GuildMember, channelId: string) => !!desk.guild.channels.cache.get(channelId)?.permissionsFor(member)?.has('ViewChannel');

export async function autocomplete(interaction: AutocompleteInteraction<'cached'>, { store }: Pick<Desk, 'store'>) {
  const { name, value } = interaction.options.getFocused(true);
  const typed = String(value).trim();
  const zone = zoneOf(store, interaction.guildId);
  if (name === 'starts') {
    const date = new Intl.DateTimeFormat('en-US', { timeZone: zone, dateStyle: 'full', timeStyle: 'short', hourCycle: 'h12' });
    const at = typed && momentOf(typed, zone);
    // A day or an hour alone still needs the rest.
    const tries = at ? [typed] : typed ? [`${typed} 8pm`, `${typed}pm`, `${typed}am`, `${typed}:00`] : ['today 8pm', 'tomorrow 8pm', 'friday 8pm', 'saturday 8pm', 'sunday 8pm'];
    return interaction.respond(tries.flatMap((text) => { const time = momentOf(text, zone); return time && time > Date.now() ? [{ name: date.format(time), value: text }] : []; }).slice(0, 25));
  }
  if (name === 'length') {
    const choices = parseLength(typed) ? [typed] : /^\d{1,3}$/.test(typed) ? ['m', 'h', 'd'].map((unit) => typed + unit) : ['30m', '1h', '90m', '2h', '3h', '4h'];
    return interaction.respond(choices.flatMap((text) => { const ms = parseLength(text); return ms ? [{ name: ms % (60 * MINUTE) ? `${Math.round(ms / MINUTE)} minutes` : inWords(ms), value: text }] : []; }));
  }
  const all = isStaff(store, interaction.member) ? events(store).list(interaction.guildId, 200) : [];
  const command = interaction.options.getSubcommand();
  const short = new Intl.DateTimeFormat('en-US', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' });
  await interaction.respond(all.filter((e) => (command === 'delete' || e.status === 'open') && (command !== 'skip' || e.repeats !== 'never') && e.name.toLowerCase().includes(typed.toLowerCase())).slice(0, 25).map((e) => ({ name: `${e.name.slice(0, 70)} (${short.format(e.starts_at)})`, value: e.number })));
}

export async function run(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { options, member } = interaction;
  const { store, guild, settings } = desk;
  const command = options.getSubcommand();
  if (command === 'list') {
    const coming = events(store).list(guild.id, 200).filter((e) => e.status === 'open' && maySee(desk, member, e.channel_id)).slice(0, 15);
    if (!coming.length) throw new FormError('No events are planned.', 'No Events Yet');
    const lines = coming.map((e) => `**${urlOf(e) ? `[${e.name}](${urlOf(e)})` : e.name}**\n<t:${Math.floor(e.starts_at / 1000)}:F>, ${goingTo(lineup(desk, e)).length} going`);
    return interaction.reply({ ...notice(store, guild.id, lines.join('\n\n'), { title: 'Upcoming Events' }), ...quietly });
  }
  if (!isStaff(store, member)) throw new FormError('Only administrators can do this.', 'Administrators Only');
  if (command === 'create') {
    const zone = zoneOf(store, guild.id);
    const when = options.getString('starts', true);
    const starts = momentOf(when, zone);
    if (!starts) throw new FormError(`"${when.slice(0, 50)}" isn't a valid time. Use a format such as friday 8pm, tomorrow 20:00 or 2026-12-31 20:00.`, 'Invalid Time');
    const typed = options.getString('length');
    const length = typed ? parseLength(typed) : 60 * MINUTE;
    if (!length) throw new FormError(`"${typed!.slice(0, 50)}" isn't a valid duration. Use a format such as 90m or 2h.`, 'Invalid Duration');
    const minutes = Math.ceil(length / MINUTE);
    await interaction.deferReply(quietly);
    const e = await create(desk, member, {
      name: options.getString('name', true), description: options.getString('description') ?? '', location: options.getString('location') ?? '', image: '', limit: options.getInteger('limit') ?? 0,
      positions: (options.getString('positions') ?? '').replaceAll(',', '\n'), repeats: options.getString('repeats') ?? 'never', starts: minuteIn(zone, starts).replace(' ', 'T'),
      ...(minutes <= eventFields.length.max ? { length: minutes, unit: 'minutes' } : { length: Math.ceil(minutes / 60), unit: 'hours' }),
      channel: settings.channel ?? interaction.channelId,
    });
    return interaction.editReply(success('Event Created', `[View the event](${urlOf(e)})`));
  }
  await interaction.deferReply(quietly);
  if (command === 'delete') {
    await remove(desk, options.getInteger('event', true), member);
    return interaction.editReply(success('Event Deleted', 'Its sign-ups were deleted too.'));
  }
  const e = await cancel(desk, options.getInteger('event', true), member, command === 'cancel');
  return interaction.editReply(command === 'cancel' ? success('Event Cancelled', `**${e.name}** was cancelled.`) : success('Date Skipped', `**${e.name}** is next on <t:${Math.floor(e.starts_at / 1000)}:F>.`));
}

/** The buttons and the menu under an event. */
export async function press(desk: Desk, interaction: MessageComponentInteraction<'cached'> | ModalSubmitInteraction<'cached'>, action: string, id: string) {
  if (!interaction.isMessageComponent() || !['yes', 'maybe', 'no', 'as'].includes(action)) return;
  const position = action === 'as' && interaction.isStringSelectMenu() ? Number(interaction.values[0]) : null;
  const { title, text } = signUp(desk, interaction.member, Number(id), action === 'as' ? 'yes' : (action as Answer), position, interaction.message?.id);
  return interaction.reply({ ...success(title, text), ...quietly });
}
