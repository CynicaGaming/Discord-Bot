import {
  ActionRowBuilder, ButtonStyle, MessageFlags, SlashCommandBuilder, StringSelectMenuBuilder,
  type AutocompleteInteraction, type ChatInputCommandInteraction, type GuildMember, type MessageComponentInteraction, type ModalSubmitInteraction, type SlashCommandSubcommandBuilder,
} from 'discord.js';
import { notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { SHIELD } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import { isStaff } from '../../core/staff.ts';
import { inWords, MINUTE, parseLength } from '../../core/time.ts';
import { cancel, end, entriesOf, find, join, leave, pick, remove, start, urlOf } from './actions.ts';
import { giveaways } from './data.ts';
import { button, mentions, row, type Desk } from './post.ts';
import { newFields } from './settings.ts';

const which = (s: SlashCommandSubcommandBuilder) => s.addIntegerOption((o) => o.setName('giveaway').setDescription('Giveaway').setRequired(true).setAutocomplete(true));
export const data = new SlashCommandBuilder()
  .setName('giveaway')
  .setDescription('Manage giveaways')
  .addSubcommand((s) =>
    s.setName('start').setDescription(`${SHIELD}Start a giveaway`)
      .addStringOption((o) => o.setName('prize').setDescription('Prize').setMaxLength(newFields.prize.maxLength).setRequired(true))
      .addStringOption((o) => o.setName('length').setDescription('Such as 12h or 7d. Defaults to no end time').setAutocomplete(true))
      .addIntegerOption((o) => o.setName('winners').setDescription('Defaults to 1').setMinValue(newFields.winners.min).setMaxValue(newFields.winners.max))
      .addStringOption((o) => o.setName('description').setDescription('Description').setMaxLength(newFields.description.maxLength))
      .addStringOption((o) => o.setName('image').setDescription('Link to an image').setMaxLength(newFields.image.maxLength)),
  )
  .addSubcommand((s) => which(s.setName('pick').setDescription(`${SHIELD}Pick the winners at random`)))
  .addSubcommand((s) => which(s.setName('end').setDescription(`${SHIELD}Close entries`)))
  .addSubcommand((s) => which(s.setName('cancel').setDescription(`${SHIELD}Cancel a giveaway without a winner`)))
  .addSubcommand((s) => which(s.setName('delete').setDescription(`${SHIELD}Delete a giveaway and its entries`)))
  .toJSON();

function requireStaff({ store }: Desk, member: GuildMember) {
  if (!isStaff(store, member)) throw new FormError('Only administrators can do this.', 'Administrators Only');
}
const picked = (winners: GuildMember[]) => success(winners.length === 1 ? 'Winner Picked' : 'Winners Picked', mentions(winners.map((m) => m.id)));
const quietly = { flags: MessageFlags.Ephemeral } as const;

export async function autocomplete(interaction: AutocompleteInteraction<'cached'>, { store }: Pick<Desk, 'store'>) {
  const { name, value } = interaction.options.getFocused(true);
  const typed = String(value).trim().toLowerCase();
  if (name === 'length') {
    const choices = parseLength(typed) ? [typed] : /^\d{1,3}$/.test(typed) ? ['m', 'h', 'd', 'w'].map((unit) => typed + unit) : ['1h', '12h', '1d', '3d', '7d', '14d'];
    return interaction.respond(choices.map((text) => ({ name: inWords(parseLength(text)!), value: text })));
  }
  const command = interaction.options.getSubcommand();
  // Titles only, which everyone in the channel can read, but not to members who can't use them.
  const all = isStaff(store, interaction.member) ? giveaways(store).list(interaction.guildId, 200) : [];
  await interaction.respond(
    all.filter((g) => (command === 'delete' || g.status === 'open' || (g.status === 'closed' && command !== 'end')) && g.prize.toLowerCase().includes(typed)).slice(0, 25).map((g) => ({ name: g.prize.slice(0, 100), value: g.number })),
  );
}

export async function run(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { options, member } = interaction;
  requireStaff(desk, member);
  const command = options.getSubcommand();
  const typed = options.getString('length');
  const length = typed ? parseLength(typed) : 0;
  if (length === null) throw new FormError(`"${typed!.slice(0, 50)}" isn't a valid duration. Use a format such as 30m, 12h or 7d.`, 'Invalid Duration');
  await interaction.deferReply(quietly);
  if (command === 'start') {
    const g = await start(desk, member, {
      prize: options.getString('prize', true), description: options.getString('description') ?? '', image: options.getString('image') ?? '', winners: options.getInteger('winners') ?? 1,
      length: Math.ceil(length / MINUTE), unit: 'minutes', channel: desk.settings.channel ?? interaction.channelId,
    });
    return interaction.editReply(success('Giveaway Started', `[View the giveaway](${urlOf(g)})`));
  }
  const number = options.getInteger('giveaway', true);
  if (command === 'pick') return interaction.editReply(picked(await pick(desk, number, member)));
  if (command === 'cancel') return cancel(desk, number, member).then(() => interaction.editReply(success('Giveaway Cancelled', 'No winner will be picked.')));
  if (command === 'delete') return remove(desk, number, member).then(() => interaction.editReply(success('Giveaway Deleted', 'Its entries were deleted too.')));
  const winners = await end(desk, number, member);
  return interaction.editReply(winners.length ? picked(winners) : success('Entries Closed', 'Pick a winner when you are ready.'));
}

/** The buttons under a giveaway, and what they open. */
export async function press(desk: Desk, interaction: MessageComponentInteraction<'cached'> | ModalSubmitInteraction<'cached'>, action: string, id: string) {
  if (!interaction.isMessageComponent()) return;
  const { store, guild } = desk;
  const { member } = interaction;
  const number = Number(id);
  // A private reply outlives a deleted giveaway, and another one may have its number by now. A minute: clocks differ.
  const made = giveaways(store).get(guild.id, number)?.created_at ?? 0;
  if (interaction.message?.createdTimestamp < made - 60_000) throw new FormError('This giveaway was deleted.', 'No Longer Available');
  if (action === 'join') {
    const isNew = join(desk, member, number);
    const entries = entriesOf(desk, member);
    return interaction.reply({ ...success(isNew ? 'Giveaway Joined' : 'Already Joined', isNew ? `You joined the giveaway for **${find(desk, number).prize}**. ${entries > 1 ? `You have ${entries} entries. ` : ''}Good luck!` : 'You are in this giveaway.', [row(button(`leave:${number}`, 'Leave', ButtonStyle.Secondary))]), ...quietly });
  }
  if (action === 'leave') {
    leave(desk, member.id, number);
    return interaction.update(success('Giveaway Left', 'You can join again for as long as entries are open.'));
  }
  requireStaff(desk, member);
  const g = find(desk, number);
  const data = giveaways(store);
  // Asks first: the button is right next to Join, and winners are notified at once.
  if (action === 'pick') {
    const entries = data.count(guild.id, number);
    if (!entries) throw new FormError('Nobody has joined this giveaway yet, so there is nobody to pick.', 'No Entries Yet');
    const what = `Pick ${g.winners === 1 ? 'a winner' : `${g.winners} winners`} for **${g.prize}** from ${entries.toLocaleString('en-US')} ${entries === 1 ? 'entry' : 'entries'}?`;
    return interaction.reply({ ...notice(store, guild.id, `${what}${g.status === 'open' ? ' This closes entries.' : ''}`, { title: 'Pick a Winner' }), components: [row(button(`draw:${number}`, g.winners === 1 ? 'Pick Winner' : 'Pick Winners', ButtonStyle.Success))], ...quietly });
  }
  if (action === 'again') {
    const winners = data.winners(guild.id, number);
    const names = await namesOf(desk, winners);
    const menu = new StringSelectMenuBuilder().setCustomId(`giveaways:replace:${number}`).setPlaceholder('Winner to Replace').addOptions(winners.map((who) => ({ label: nameOf(names, who)!, value: who })));
    return interaction.reply({ ...notice(store, guild.id, 'Select a winner to replace. Someone else is picked at random, and notified at once.', { title: 'Pick Again' }), components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], ...quietly });
  }
  const instead = action === 'replace' && interaction.isStringSelectMenu() ? interaction.values[0] : null;
  if (action !== 'draw' && !instead) return;
  await interaction.deferUpdate();
  await interaction.editReply(picked(await pick(desk, number, member, instead)));
}
