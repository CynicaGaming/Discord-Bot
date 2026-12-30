// What staff do with quotes: pick one from a list, then change it in a form, or delete it after a second look.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  StringSelectMenuBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from 'discord.js';
import { FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { log } from '../../core/log.ts';
import { isStaff } from '../../core/staff.ts';
import { dayIn, zoneOf } from '../../core/zone.ts';
import { authorOf, clean, filledIn, find, form, show, timeOf, type Desk } from './actions.ts';
import { quotes, type Author } from './data.ts';

type Task = 'edit' | 'delete';

/** As many as a menu in Discord can hold. */
const PAGE = 25;

function requireStaff({ store }: Desk, member: GuildMember) {
  if (!isStaff(store, member)) throw new FormError('Only administrators can edit or delete quotes.', 'Administrators Only');
}

/** A quote with a line of our own above it. */
async function under(line: string, desk: Desk, guild: Guild, number: number) {
  const { content, embeds = [], ...more } = await show(desk, guild, find(desk, guild, number));
  return { ...more, embeds, content: [line, content].filter(Boolean).join('\n\n').slice(0, 2000) };
}

/** One page of quotes to pick from, the newest first. */
function list({ store }: Desk, guild: Guild, task: Task, wanted = 0) {
  const data = quotes(store);
  // Others may have been deleted while the list was open.
  const last = Math.ceil(data.count(guild.id) / PAGE) - 1;
  if (last < 0) throw new FormError('There are no quotes to change. Add one with `/quote add`.', 'No Quotes Yet');
  const page = Math.min(wanted, last);
  const zone = zoneOf(store, guild.id);
  const line = (text: string) => text.replace(/\s+/g, ' ').slice(0, 100).toWellFormed();
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`quotes:pick:${task}`)
    .setPlaceholder('Select a Quote')
    .addOptions(data.find(guild.id, '', page * PAGE, PAGE).quotes.map((q) => ({ value: String(q.number), label: line(`${q.number}. ${q.text}`), description: line(`${q.author_name}, ${dayIn(zone, q.at)}`) })));
  const turn = (label: string, to: number) => new ButtonBuilder().setCustomId(`quotes:page:${task}:${to}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(to < 0 || to > last);
  return {
    content: `Select a quote to ${task}.`,
    embeds: [],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
      ...(last ? [new ActionRowBuilder<ButtonBuilder>().addComponents(turn('Newer', page - 1), turn('Older', page + 1))] : []),
    ],
  };
}

const confirm = async (desk: Desk, guild: Guild, number: number) => ({
  ...(await under(`Delete quote ${number}?`, desk, guild, number)),
  components: [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`quotes:drop:${number}`).setLabel('Delete').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('quotes:page:delete:0').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    ),
  ],
});

/** The form with the quote in it. */
async function editForm(desk: Desk, guild: Guild, number: number) {
  const { text, author_id, author_name, at } = find(desk, guild, number);
  // Someone who left can't be picked anymore.
  const author = author_id && (await guild.members.fetch(author_id).catch(() => null));
  return form(`quotes:edit:${number}`, `Edit Quote ${number}`, { text, ...(author ? { memberId: author.id } : { name: author_name }), date: dayIn(zoneOf(desk.store, guild.id), at) });
}

/** The command: right to one quote by its number, or to the list. */
export async function manage(desk: Desk, interaction: ChatInputCommandInteraction<'cached'>, task: Task) {
  const { member, guild } = interaction;
  requireStaff(desk, member);
  const number = interaction.options.getInteger('number');
  if (number && task === 'edit') return interaction.showModal(await editForm(desk, guild, number));
  return interaction.reply({ ...(number ? await confirm(desk, guild, number) : list(desk, guild, task)), flags: MessageFlags.Ephemeral });
}

export function drop(desk: Desk, member: GuildMember, wanted: number) {
  const { guild } = member;
  requireStaff(desk, member);
  const { number, text, author_name } = find(desk, guild, wanted);
  quotes(desk.store).drop(guild.id, number);
  log(desk.store, guild, 'quotes', { title: 'Quote Deleted', action: `Quote ${number}, said by ${author_name}`, who: member, text });
  return number;
}

/** picked: who said it. null: the same as before. */
export function change(desk: Desk, member: GuildMember, number: number, typed: string, picked: Author | null, date: string) {
  const { guild } = member;
  requireStaff(desk, member);
  const old = find(desk, guild, number);
  const text = clean(guild, typed);
  const author = picked ?? old;
  quotes(desk.store).edit(guild.id, number, text, author, timeOf(zoneOf(desk.store, guild.id), date, old.at));
  log(desk.store, guild, 'quotes', { title: 'Quote Edited', action: `Quote ${number}, said by ${author.author_name}`, who: member, text: `Before:\n${old.text}\n\nAfter:\n${text}` });
}

/** The menu and the buttons that follow. */
export async function press(desk: Desk, interaction: MessageComponentInteraction<'cached'>, action: string, about: string, page: string) {
  const { member, guild } = interaction;
  requireStaff(desk, member);
  if (action === 'page') return interaction.update(list(desk, guild, about as Task, Number(page)));
  if (action === 'pick' && interaction.isStringSelectMenu()) {
    const number = Number(interaction.values[0]);
    return about === 'edit' ? interaction.showModal(await editForm(desk, guild, number)) : interaction.update(await confirm(desk, guild, number));
  }
  if (action === 'drop') {
    const number = drop(desk, member, Number(about));
    return interaction.update(success('Quote Deleted', `Quote ${number} was deleted.`));
  }
}

export const edited = (desk: Desk, interaction: ModalSubmitInteraction<'cached'>, number: number) =>
  filledIn(interaction, async (typed, picked, date) => {
    const { member, guild } = interaction;
    change(desk, member, number, typed, authorOf(guild, picked, null), date);
    const { content = '', embeds = [], ...more } = await show(desk, guild, find(desk, guild, number));
    const done = { ...more, content, embeds: [...success('Quote Updated', `Quote ${number} now looks like this.`).embeds, ...embeds] };
    // It takes the place of the list it was picked from.
    if (interaction.isFromMessage()) await interaction.update({ ...done, components: [] });
    else await interaction.reply({ ...done, flags: MessageFlags.Ephemeral });
  });
