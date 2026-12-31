import { MessageFlags, SlashCommandBuilder, type AutocompleteInteraction, type ChatInputCommandInteraction, type GuildMember, type MessageComponentInteraction, type ModalSubmitInteraction, type SlashCommandSubcommandBuilder } from 'discord.js';
import { notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { SHIELD } from '../../core/module.ts';
import { isStaff } from '../../core/staff.ts';
import { inWords, MINUTE, parseLength } from '../../core/time.ts';
import { end, find, remove, start, unvote, urlOf, vote } from './actions.ts';
import { polls } from './data.ts';
import { button, counted, isShown, row, type Desk } from './post.ts';
import { newFields, rulesOf } from './settings.ts';

const which = (s: SlashCommandSubcommandBuilder) => s.addIntegerOption((o) => o.setName('poll').setDescription('Poll').setRequired(true).setAutocomplete(true));
export const data = new SlashCommandBuilder()
  .setName('poll')
  .setDescription('Manage polls')
  .addSubcommand((s) =>
    s.setName('start').setDescription(`${SHIELD}Start a poll`)
      .addStringOption((o) => o.setName('question').setDescription('Question').setMaxLength(newFields.question.maxLength).setRequired(true))
      .addStringOption((o) => o.setName('choices').setDescription('Separated by commas').setMaxLength(newFields.choices.maxLength).setRequired(true))
      .addStringOption((o) => o.setName('length').setDescription('Such as 12h or 7d').setAutocomplete(true))
      .addBooleanOption((o) => o.setName('multiple').setDescription('Let members select more than one choice'))
      .addBooleanOption((o) => o.setName('anonymous').setDescription('Hide who voted for what'))
      .addBooleanOption((o) => o.setName('hidden').setDescription('Hide the results until the poll ends'))
      .addRoleOption((o) => o.setName('allowed').setDescription('Role that can vote'))
      .addRoleOption((o) => o.setName('ignored').setDescription("Role that can't vote"))
      .addStringOption((o) => o.setName('description').setDescription('Description').setMaxLength(newFields.description.maxLength)),
  )
  .addSubcommand((s) => which(s.setName('end').setDescription(`${SHIELD}End a poll now`)))
  .addSubcommand((s) => which(s.setName('delete').setDescription(`${SHIELD}Delete a poll and its votes`)))
  .toJSON();

function requireStaff({ store }: Desk, member: GuildMember) {
  if (!isStaff(store, member)) throw new FormError('Only administrators can do this.', 'Administrators Only');
}
const quietly = { flags: MessageFlags.Ephemeral } as const;

export async function autocomplete(interaction: AutocompleteInteraction<'cached'>, { store }: Pick<Desk, 'store'>) {
  const { name, value } = interaction.options.getFocused(true);
  const typed = String(value).trim().toLowerCase();
  if (name === 'length') {
    const choices = parseLength(typed) ? [typed] : /^\d{1,3}$/.test(typed) ? ['m', 'h', 'd', 'w'].map((unit) => typed + unit) : ['1h', '12h', '1d', '3d', '7d', '14d'];
    return interaction.respond(choices.flatMap((text) => { const ms = parseLength(text); return ms ? [{ name: inWords(ms), value: text }] : []; }));
  }
  const all = isStaff(store, interaction.member) ? polls(store).list(interaction.guildId, 200) : [];
  await interaction.respond(all.filter((p) => (p.status === 'open' || interaction.options.getSubcommand() === 'delete') && p.question.toLowerCase().includes(typed)).slice(0, 25).map((p) => ({ name: p.question.slice(0, 100), value: p.number })));
}

export async function run(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { options, member } = interaction;
  requireStaff(desk, member);
  const command = options.getSubcommand();
  const typed = options.getString('length');
  const length = typed && parseLength(typed);
  if (typed && !length) throw new FormError(`"${typed.slice(0, 50)}" isn't a valid duration. Use a format such as 30m, 12h or 7d.`, 'Invalid Duration');
  await interaction.deferReply(quietly);
  if (command === 'start') {
    const rules = rulesOf(desk.settings);
    const [allowed, ignored] = [options.getRole('allowed'), options.getRole('ignored')];
    const p = await start(desk, member, {
      ...rules,
      question: options.getString('question', true), choices: options.getString('choices', true).replaceAll(',', '\n'), description: options.getString('description') ?? '',
      ...(length && { length: Math.ceil(length / MINUTE), unit: 'minutes' }),
      multiple: options.getBoolean('multiple') ?? rules.multiple, anonymous: options.getBoolean('anonymous') ?? rules.anonymous, hidden: options.getBoolean('hidden') ?? rules.hidden,
      ...(allowed && { allowedRoles: [allowed.id] }), ...(ignored && { ignoredRoles: [ignored.id] }),
      channel: desk.settings.channel ?? interaction.channelId,
    });
    return interaction.editReply(success('Poll Started', `[View the poll](${urlOf(p)})`));
  }
  const number = options.getInteger('poll', true);
  if (command === 'end') return interaction.editReply(success('Poll Ended', await end(desk, number, member)));
  await remove(desk, number, member);
  return interaction.editReply(success('Poll Deleted', 'Its votes were deleted too.'));
}

/** As many mentions as fit in `room`. */
function listed(ids: string[], room: number) {
  const fits = ids.slice(0, Math.max(1, Math.floor((room - 20) / 23)));
  return `${fits.map((id) => `<@${id}>`).join(' ')}${ids.length > fits.length ? ` and ${ids.length - fits.length} more` : ''}`;
}

/** The menu and the buttons under a poll, and what they open. */
export async function press(desk: Desk, interaction: MessageComponentInteraction<'cached'> | ModalSubmitInteraction<'cached'>, action: string, id: string) {
  if (!interaction.isMessageComponent()) return;
  const { store, guild } = desk;
  const number = Number(id);
  if (action === 'vote' && interaction.isStringSelectMenu()) {
    const { poll, names } = vote(desk, interaction.member, number, interaction.values);
    const text = [`You voted for ${names.map((name) => `**${name}**`).join(', ')}.`, 'You can change your vote until the poll ends.', poll.anonymous && 'Nobody can see what you voted for.'].filter(Boolean).join(' ');
    return interaction.reply({ ...success('Vote Saved', text, [row(button(`unvote:${number}`, 'Remove Vote'))]), ...quietly });
  }
  if (action === 'unvote') {
    unvote(desk, interaction.user.id, number);
    return interaction.update(success('Vote Removed', 'You can vote again until the poll ends.'));
  }
  if (action !== 'voters') return;
  const p = find(desk, number);
  // An older message may still have the button.
  if (p.anonymous || !isShown(p)) throw new FormError("This poll doesn't show who voted.", 'Votes Hidden');
  const room = Math.floor(4000 / p.choices.length) - 130;
  const voters = polls(store).voters(p);
  const text = p.choices.flatMap((name, i) => (voters[i].length ? [`**${name}** (${counted(voters[i].length)})\n${listed(voters[i], room)}`] : [])).join('\n\n');
  return interaction.reply({ ...notice(store, guild.id, text || 'Nobody has voted yet.', { title: p.question }), ...quietly });
}
