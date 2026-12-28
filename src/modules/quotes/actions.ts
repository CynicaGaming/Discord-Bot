import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
  type User,
} from 'discord.js';
import { linkTo } from '../../core/address.ts';
import { buildMessage } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { log, logFailure, named } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import { isStaff } from '../../core/staff.ts';
import { quotes, type Author, type Quote } from './data.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;
type Command = ChatInputCommandInteraction<'cached'>;

/** Leaves room in a message for whoever said it, which comes last. */
export const LONGEST = 1500;
export const LONGEST_NAME = 80;
/** More than a server ever has. It only keeps a prank from filling the disk. */
const MOST = 10_000;

/** A quote as it is posted. who: the member who said it, for their picture. */
export const build = (desk: Desk, guild: Guild, quote: Quote, who?: GuildMember | User | null) => {
  const name = who?.displayName ?? quote.author_name;
  return {
    ...buildMessage(desk.settings, 'post', {
      quote: quote.text, number: String(quote.number), author: quote.author_id ? `<@${quote.author_id}>` : name, authorname: name,
      avatar: who?.displayAvatarURL({ size: 256 }) ?? '', user: `<@${quote.by_id}>`, username: quote.by_name, server: guild.name,
    }),
    allowedMentions: { parse: [] },
  };
};
/** Also for someone who left the server. */
const show = async (desk: Desk, guild: Guild, quote: Quote) =>
  build(desk, guild, quote, quote.author_id ? (guild.members.cache?.get(quote.author_id) ?? (await guild.client.users.fetch(quote.author_id).catch(() => null))) : null);

const cut = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);
/** Without spaces around it, or the quotation marks that the message has already. */
function clean(guild: Guild, typed: string) {
  const text = named(guild, typed).trim().replace(/^["“](.+)["”]$/s, '$1');
  if (!text) throw new FormError('Write what they said.');
  return cut(text);
}

/** Who is meant by a mention or a name. Any name will do, also of someone who isn't here. */
async function whoIs(guild: Guild, typed: string): Promise<Author> {
  const name = typed.trim().replace(/^@/, '');
  if (!name) throw new FormError('Write who said it.');
  const [, id] = /^<@!?(\d+)>$/.exec(name) ?? [];
  if (id) {
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member) throw new FormError("They aren't in this server. Type their name instead.");
    return { author_id: id, author_name: member.displayName };
  }
  const found = await guild.members.search({ query: name, limit: 10 }).catch(() => null);
  const same = [...(found?.values() ?? [])].filter((m) => [m.displayName, m.user.username].some((n) => n?.toLowerCase() === name.toLowerCase()));
  return same.length === 1 ? { author_id: same[0].id, author_name: same[0].displayName } : { author_id: null, author_name: named(guild, name) };
}

async function add(desk: Desk, interaction: Command | MessageContextMenuCommandInteraction<'cached'>, typed: string, who: () => Author | Promise<Author>) {
  const { settings, store } = desk;
  const { member, guild } = interaction;
  const has = (id: string) => member.roles.cache.has(id);
  if (settings.ignoredRoles.some(has) || (settings.allowedRoles.length && !settings.allowedRoles.some(has))) throw new FormError("You can't add quotes in this server.");
  const text = clean(guild, typed);
  const author = await who();
  const channelId = settings.channel ?? interaction.channelId;
  const refused = store.refusal(member, channelId, `${text}\n${author.author_name}`);
  if (refused) throw new FormError(refused);
  const channel = channelId === interaction.channelId ? null : guild.channels.cache.get(channelId);
  if (channel !== null && !channel?.isSendable()) throw new FormError('The channel for quotes no longer exists. Please tell the staff.');
  const data = quotes(store);
  if (data.count(guild.id) >= MOST) throw new FormError('This server has as many quotes as it can keep. Staff can delete some.');

  const quote = data.add(guild.id, { text, ...author, by_id: member.id, by_name: member.displayName });
  log(store, guild, 'quotes', { title: 'Quote Added', action: `Quote ${quote.number}, said by ${author.author_name}`, who: member, channelId, text });
  const message = await show(desk, guild, quote);
  if (!channel) return interaction.reply(message);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const sent = await channel.send(message).catch((error) => void logFailure(store, guild, 'quotes', error, { channelId }));
  return interaction.editReply(sent ? `Quote ${quote.number} was added: ${sent.url}` : `Quote ${quote.number} was added, but the bot couldn't post it in <#${channelId}>. Please tell the staff.`);
}

export const addTyped = (desk: Desk, interaction: Command) =>
  add(desk, interaction, interaction.options.getString('message', true), () => whoIs(interaction.guild, interaction.options.getString('name', true)));

export function addMessage(desk: Desk, interaction: MessageContextMenuCommandInteraction<'cached'>) {
  const { content, author, webhookId } = interaction.targetMessage;
  if (!content) throw new FormError('That message has no text to quote.');
  const member = interaction.guild.members.cache?.get(author.id);
  // A webhook has a name, but no profile.
  return add(desk, interaction, content, () => ({ author_id: webhookId ? null : author.id, author_name: (member ?? author).displayName }));
}

function find(desk: Desk, guild: Guild, number: number) {
  const quote = quotes(desk.store).get(guild.id, number);
  if (!quote) throw new FormError(`There is no quote ${number}.`);
  return quote;
}

/** One by its number, or any. */
export async function read(desk: Desk, interaction: Command) {
  const { guild } = interaction;
  const number = interaction.options.getInteger('number');
  const quote = number ? find(desk, guild, number) : quotes(desk.store).random(guild.id);
  if (!quote) throw new FormError('There are no quotes yet. Add the first one with /quotes add, or in the menu of a message, under Apps.');
  const page = linkTo(`list/${guild.id}/quotes`);
  const all = page && new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('All Quotes').setURL(page));
  return interaction.reply({ ...(await show(desk, guild, quote)), components: all ? [all] : [] });
}

function requireStaff({ store }: Desk, member: GuildMember) {
  if (!isStaff(store, member)) throw new FormError('Only staff can edit or delete quotes.');
}

export async function drop(desk: Desk, interaction: Command) {
  const { member, guild } = interaction;
  requireStaff(desk, member);
  const { number, text, author_name } = find(desk, guild, interaction.options.getInteger('number', true));
  quotes(desk.store).drop(guild.id, number);
  log(desk.store, guild, 'quotes', { title: 'Quote Deleted', action: `Quote ${number}, said by ${author_name}`, who: member, text });
  await interaction.reply({ content: `Quote ${number} was deleted.`, flags: MessageFlags.Ephemeral });
}

/** Opens a form with the quote in it. */
export function edit(desk: Desk, interaction: Command) {
  requireStaff(desk, interaction.member);
  const { number, text, author_name } = find(desk, interaction.guild, interaction.options.getInteger('number', true));
  const field = (id: string, label: string, style: TextInputStyle, max: number, value: string) =>
    new LabelBuilder().setLabel(label).setTextInputComponent(new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max).setRequired(true).setValue(value.slice(0, max)));
  return interaction.showModal(
    new ModalBuilder().setCustomId(`quotes:edit:${number}`).setTitle(`Edit Quote ${number}`)
      .addLabelComponents(field('message', 'Message', TextInputStyle.Paragraph, LONGEST, text), field('name', 'Said By', TextInputStyle.Short, LONGEST_NAME, author_name)),
  );
}

export async function edited(desk: Desk, interaction: ModalSubmitInteraction<'cached'>, number: number) {
  const { member, guild, fields } = interaction;
  // Again: the form may have been open for a while.
  requireStaff(desk, member);
  const old = find(desk, guild, number);
  const text = clean(guild, fields.getTextInputValue('message'));
  const name = fields.getTextInputValue('name').trim();
  const author = name === old.author_name ? old : await whoIs(guild, name);
  quotes(desk.store).edit(guild.id, number, text, author);
  log(desk.store, guild, 'quotes', { title: 'Quote Edited', action: `Quote ${number}, said by ${author.author_name}`, who: member, text: `Before:\n${old.text}\n\nAfter:\n${text}` });
  await interaction.reply({ content: `Quote ${number} was edited.`, ...(await show(desk, guild, find(desk, guild, number))), flags: MessageFlags.Ephemeral });
}
