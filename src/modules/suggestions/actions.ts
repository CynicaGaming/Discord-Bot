import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type GuildMember,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from 'discord.js';
import { colorOf, notice } from '../../core/embed.ts';
import { denied, FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { log, logFailure } from '../../core/log.ts';
import { isAllowed } from '../../core/roles.ts';
import { isStaff } from '../../core/staff.ts';
import { inTurn } from '../../core/turns.ts';
import { suggestions, type Status, type Suggestion } from './data.ts';
import { buildSuggestion, controls, lowerBox, STATUS, textChannel, unlessGone, verdict, type Desk } from './post.ts';
import type { SuggestionSettings } from './settings.ts';

const isIgnored = (settings: SuggestionSettings, member: GuildMember) => settings.ignoredRoles.some((id) => member.roles.cache.has(id));

const field = (id: string, label: string, style: TextInputStyle, max: number, required: boolean, hint?: string) => {
  const input = new LabelBuilder().setLabel(label).setTextInputComponent(new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max).setRequired(required));
  return hint ? input.setDescription(hint) : input;
};

/** Throws if a member can't make a suggestion now. */
function requireMay({ settings, store, guild }: Desk, member: GuildMember) {
  if (isStaff(store, member)) return;
  if (!isAllowed(settings, member)) throw denied('submit suggestions');
  const data = suggestions(store);
  const open = settings.maxOpen ? data.openBy(guild.id, member.id) : 0;
  if (settings.maxOpen && open >= settings.maxOpen) throw new FormError(`You already have ${open === 1 ? 'a suggestion' : `${open} suggestions`} open. Wait for a decision, or delete one with its **Manage** button.`, 'Suggestion Limit Reached');
  const next = data.lastBy(guild.id, member.id) + settings.wait * 60_000;
  if (next > Date.now()) throw new FormError(`You can submit another suggestion <t:${Math.ceil(next / 1000)}:R>.`, 'Try Again Later');
}

/** Opens the form, for the button and for /suggest. */
export function start(desk: Desk, interaction: MessageComponentInteraction<'cached'> | ChatInputCommandInteraction<'cached'>) {
  requireMay(desk, interaction.member);
  return interaction.showModal(
    new ModalBuilder()
      .setCustomId('suggestions:sent')
      .setTitle('Submit a Suggestion')
      .addLabelComponents(field('title', 'Suggestion', TextInputStyle.Short, 100, true, 'A short summary.'), field('details', 'Details', TextInputStyle.Paragraph, 2000, false)),
  );
}

async function submit(desk: Desk, interaction: ModalSubmitInteraction<'cached'>) {
  const { settings, store, guild } = desk;
  const { member, fields } = interaction;
  const data = suggestions(store);
  const title = fields.getTextInputValue('title').trim();
  const details = fields.getTextInputValue('details').trim();
  if (!title) throw new FormError('The suggestion is empty. Enter some text.', 'Check Your Entry');
  const channel = textChannel(guild, settings.channel);
  if (!channel) throw new FormError('The suggestion channel was deleted. Contact an administrator.', 'Channel Missing');
  // Again: the form may have been open for a while, or twice.
  requireMay(desk, member);
  const text = [title, details].filter(Boolean).join('\n');
  const refused = store.refusal(member, channel.id, text);
  // With what they wrote, or it would be gone.
  if (refused) throw new FormError(`${refused}\n\nYou wrote:\n>>> ${text}`.slice(0, 2000), 'Blocked by Auto Mod');

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const number = data.add(guild.id, member.id);
  const message = await channel.send(buildSuggestion(desk, member, number, title, details)).catch((error) => {
    data.drop(guild.id, number);
    throw error;
  });
  data.posted(guild.id, number, channel.id, message.id);
  log(store, guild, 'suggestions', { title: 'New Suggestion', action: `Suggestion ${number}`, who: member, channelId: channel.id, url: message.url, text });
  if (settings.threads) await message.startThread({ name: title }).catch((error) => logFailure(store, guild, 'suggestions', error, { channelId: channel.id }));
  await interaction.editReply(success('Suggestion Submitted', `[View your suggestion](${message.url})`));
  await lowerBox(desk);
}

/** What someone gets to see behind Manage: staff decide, and whoever suggested it can take it back while it is open. */
function manage({ store }: Desk, suggestion: Suggestion, member: GuildMember) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`suggestions:status:${suggestion.number}`)
    .addOptions(Object.entries(STATUS).map(([value, { label }]) => ({ value, label, default: value === suggestion.status })));
  const remove = new ButtonBuilder().setCustomId(`suggestions:delete:${suggestion.number}`).setLabel('Delete').setStyle(ButtonStyle.Danger);
  return {
    ...notice(store, suggestion.guild_id, `By <@${suggestion.author_id}>`, { title: `Suggestion ${suggestion.number}` }),
    components: [
      ...(isStaff(store, member) ? [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)] : []),
      new ActionRowBuilder<ButtonBuilder>().addComponents(remove),
    ],
  };
}

export async function act(desk: Desk, interaction: MessageComponentInteraction | ModalSubmitInteraction, action: string, id: string | undefined, status: Status) {
  const { settings, store, guild } = desk;
  if (!interaction.inCachedGuild()) throw new FormError('Use this in the server instead of a private message.', 'Server Only');
  if (action === 'new' && interaction.isButton()) return start(desk, interaction);
  if (action === 'sent' && interaction.isModalSubmit()) return submit(desk, interaction);

  const { member } = interaction;
  const data = suggestions(store);
  const number = Number(id);
  const find = () => {
    const suggestion = data.get(guild.id, number);
    if (!suggestion?.message_id) throw new FormError('This suggestion was deleted.', 'No Longer Available');
    return suggestion as Suggestion & { message_id: string; status: Status };
  };
  const suggestion = find();

  if (action === 'up' || action === 'down') {
    if (isIgnored(settings, member)) throw denied('vote');
    if (suggestion.status !== 'open') throw new FormError('This suggestion was already decided, so votes are closed.', 'Voting Closed');
    data.vote(guild.id, number, member.id, action === 'up');
    return (interaction as MessageComponentInteraction).update({ components: [controls(number, data.votes(guild.id, number), 'open')] });
  }

  const staff = isStaff(store, member);
  if (!staff && member.id !== suggestion.author_id) throw new FormError('Only the author and administrators can manage this suggestion.', 'Not Your Suggestion');
  if (!staff && (suggestion.status !== 'open' || !['manage', 'delete'].includes(action))) throw new FormError('This suggestion was already decided. Only administrators can change it now.', 'Administrators Only');
  if (action === 'manage') return (interaction as MessageComponentInteraction).reply({ ...manage(desk, suggestion, member), flags: MessageFlags.Ephemeral });

  if (action === 'status' && interaction.isStringSelectMenu()) {
    const picked = interaction.values[0] as Status;
    if (picked !== 'open' && picked in STATUS) {
      return interaction.showModal(
        new ModalBuilder().setCustomId(`suggestions:decided:${number}:${picked}`).setTitle(`Suggestion ${number}: ${STATUS[picked].label}`).addLabelComponents(field('reason', 'Reason', TextInputStyle.Paragraph, 1000, false, 'Optional. Visible to everyone.')),
      );
    }
    status = 'open';
  }
  const channel = textChannel(guild, suggestion.channel_id);
  await interaction.deferUpdate();
  const done = (title: string, text: string) => interaction.editReply(success(title, text));
  // One after another, for when two of the staff decide at the same time.
  return inTurn(`suggestion ${guild.id} ${number}`, async () => {
    const now = find();
    if (action === 'delete') {
      await channel?.messages.delete(now.message_id).catch(unlessGone);
      // A thread has the same id as the message it was opened under.
      await guild.channels.cache.get(now.message_id)?.delete().catch(unlessGone);
      data.setStatus(guild.id, number, 'deleted');
      data.forgetVotes(guild.id, number);
      log(store, guild, 'suggestions', { title: 'Suggestion Deleted', action: `Suggestion ${number}, by <@${member.id}>`, who: now.author_id, channelId: now.channel_id ?? undefined });
      return done('Suggestion Deleted', `Suggestion ${number} was deleted.`);
    }
    if (!Object.hasOwn(STATUS, status)) return;
    const message = await channel?.messages.fetch({ message: now.message_id, force: true }).catch(unlessGone);
    if (!message?.embeds[0]) throw new FormError("This suggestion's message was deleted, so it can't be updated.", 'Message Missing');
    const { label, color } = STATUS[status];
    const reason = interaction.isModalSubmit() ? interaction.fields.getTextInputValue('reason').trim() : '';
    const embed = EmbedBuilder.from(message.embeds[0]).setColor(color ?? colorOf(store, guild.id)).setFields(status === 'open' ? [] : [{ name: label, value: [`By <@${member.id}>`, reason].filter(Boolean).join('\n') }]);
    await message.edit({ embeds: [embed], components: [controls(number, data.votes(guild.id, number), status)] });
    data.setStatus(guild.id, number, status);
    log(store, guild, 'suggestions', { title: status === 'open' ? 'Suggestion Reopened' : `Suggestion ${label}`, action: [`Suggestion ${number}, by <@${member.id}>`, reason && `Reason: ${reason}`].filter(Boolean).join('\n'), who: now.author_id, channelId: now.channel_id ?? undefined, url: message.url });
    if (member.id !== now.author_id) {
      const user = await guild.client.users.fetch(now.author_id).catch(() => null);
      const told = user && verdict(desk, guild, status, user, number, message.embeds[0].title ?? '', message.url, reason);
      // Many people don't accept private messages, and that's fine.
      if (told) await user.send(told).catch(() => {});
    }
    return done('Suggestion Updated', `Suggestion ${number} is now ${label.toLowerCase()}.`);
  });
}
