import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type MessageComponentInteraction,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
  type User,
} from 'discord.js';
import { linkTo } from '../../core/address.ts';
import { buildMessage } from '../../core/embed.ts';
import { denied, FormError } from '../../core/form.ts';
import { failure, success } from '../../core/interactions.ts';
import { log, logFailure, named } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import { asIfIn, dayIn, zoneOf } from '../../core/zone.ts';
import { quotes, type Author, type Quote } from './data.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;
type Command = ChatInputCommandInteraction<'cached'>;

/** Leaves room in a message for whoever said it, which comes last. */
export const LONGEST = 1500;
/** Fits in the id of a form. */
export const LONGEST_NAME = 70;
/** More than a server ever has. It only keeps a prank from filling the disk. */
const MOST = 10_000;

/** A quote as it is posted. who: the member who said it, for their picture. */
export const build = (desk: Desk, guild: Guild, quote: Quote, who?: GuildMember | User | null) => {
  const name = who?.displayName ?? quote.author_name;
  return {
    ...buildMessage(desk, guild.id, 'post', {
      quote: quote.text, number: String(quote.number), author: quote.author_id ? `<@${quote.author_id}>` : name, authorname: name,
      avatar: who?.displayAvatarURL({ size: 256 }) ?? '', user: `<@${quote.by_id}>`, username: quote.by_name, server: guild.name,
      date: `<t:${Math.floor(quote.at / 1000)}:D>`,
    }),
    allowedMentions: { parse: [] },
  };
};
/** Also for someone who left the server. */
export const show = async (desk: Desk, guild: Guild, quote: Quote) =>
  build(desk, guild, quote, quote.author_id ? (guild.members.cache?.get(quote.author_id) ?? (await guild.client.users.fetch(quote.author_id).catch(() => null))) : null);

const cut = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);
/** Without spaces around it, or the quotation marks that the message has already. */
export function clean(guild: Guild, typed: string) {
  const text = named(guild, typed).trim().replace(/^["“](.+)["”]$/s, '$1');
  if (!text) throw new FormError('The quote is empty. Enter some text.', 'Check Your Entry');
  return cut(text);
}

/** A member who was picked, or else a name. Any name will do, also of someone who isn't here. */
export function authorOf(guild: Guild, picked: User | null | undefined, typed: string | null): Author | null {
  if (picked) return { author_id: picked.id, author_name: (guild.members.cache?.get(picked.id) ?? picked).displayName };
  const name = named(guild, typed ?? '').trim().replace(/^@/, '');
  return name ? { author_id: null, author_name: name } : null;
}

const MENTION = /^<@!?(\d+)>$/;
const isCalled = (name: string) => (m: GuildMember) => [m.displayName, m.user.username].some((n) => n?.toLowerCase() === name.toLowerCase());

/** Who is meant by a source: a member who was suggested or tagged, one with exactly this name, or anyone else by name. */
export async function sourceOf(guild: Guild, typed: string | null): Promise<Author | null> {
  const name = typed?.trim().replace(/^@/, '');
  if (!name) return null;
  const [, id] = MENTION.exec(name) ?? [];
  if (id) {
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member) throw new FormError("This person isn't a member of the server. Enter their name instead.", 'Member Not Found');
    return { author_id: id, author_name: member.displayName };
  }
  const found = await guild.members.search({ query: name, limit: 10 }).catch(() => null);
  const same = [...(found?.values() ?? [])].filter(isCalled(name));
  // Two with the same name could be either.
  return same.length === 1 ? { author_id: same[0].id, author_name: same[0].displayName } : authorOf(guild, null, name);
}

export const searchMembers = async ({ members }: Guild, typed: string): Promise<GuildMember[]> =>
  typed ? [...(await members.search({ query: typed, limit: 10 })).values()] : [...members.cache.values()].filter((m) => !m.user.bot).slice(0, 10);

/** Members to pick while a source is typed. What was typed is a choice too, so that it's clear any name will do. */
export async function suggestSources(interaction: AutocompleteInteraction<'cached'>) {
  const { members } = interaction.guild;
  const typed = interaction.options.getFocused().trim().replace(/^@/, '').slice(0, LONGEST_NAME);
  const [, id] = MENTION.exec(typed) ?? [];
  const found = id ? await members.fetch(id).then((m) => [m], () => []) : await searchMembers(interaction.guild, typed);
  const isThere = !typed || !!id || found.some(isCalled(typed));
  await interaction.respond([
    ...found.map((m) => ({ name: m.displayName === m.user.username ? m.displayName : `${m.displayName} (${m.user.username})`, value: `<@${m.id}>` })),
    ...(isThere ? [] : [{ name: typed, value: typed }]),
  ]);
}

/**
 * What was typed as a date, or now for nothing. known: the time behind the day that the form started with, which counts
 * as long as nobody changes that day.
 */
export function timeOf(zone: string, typed: string | null, known?: number) {
  const day = typed?.trim();
  if (!day) return Date.now();
  if (known !== undefined && day === dayIn(zone, known)) return known;
  const date = new Date(`${day} 12:00 UTC`);
  // Without a year, or for February 31, JavaScript makes something up.
  const isReal = /\d{4}/.test(day) && new RegExp(`\\b0?${date.getUTCDate()}\\b`).test(day);
  // Noon in the server's time zone is the same day for most readers elsewhere too.
  const at = isReal ? asIfIn(zone, date.getTime()) : NaN;
  if (!at || dayIn(zone, at) > dayIn(zone, Date.now())) throw new FormError("Enter a date such as 2026-12-28 or Dec 28, 2026. It can't be in the future.", 'Invalid Date');
  return at;
}

function requireMay({ settings }: Desk, member: GuildMember) {
  if (!isAllowed(settings, member)) throw denied('add quotes');
}

/** Keeps a new quote, and posts it in the channel, if any. here: that channel is where they are, so it is their answer instead. */
export async function save(desk: Desk, member: GuildMember, typed: string, author: Author | null, at: number, channelId: string | null, here = false) {
  const { store } = desk;
  const { guild } = member;
  requireMay(desk, member);
  const text = clean(guild, typed);
  if (!author) throw new FormError('Select the member who said it, or enter a name.', 'Who Said It?');
  const refused = store.refusal(member, channelId ?? '', `${text}\n${author.author_name}`);
  if (refused) throw new FormError(refused, 'Blocked by Auto Mod');
  const channel = here || !channelId ? null : guild.channels.cache.get(channelId);
  if (channel !== null && !channel?.isSendable()) throw new FormError('The quote channel was deleted. Contact an administrator.', 'Channel Missing');
  const data = quotes(store);
  if (data.count(guild.id) >= MOST) throw new FormError('This server has reached the maximum number of quotes. An administrator can delete some to make room.', 'Quotes Full');

  const quote = data.add(guild.id, { text, ...author, by_id: member.id, by_name: member.displayName, at });
  log(store, guild, 'quotes', { title: 'Quote Added', action: `Quote ${quote.number}, said by ${author.author_name}`, who: member, channelId: channelId ?? undefined, text });
  const message = await show(desk, guild, quote);
  const sent = channel && (await channel.send(message).catch((error) => void logFailure(store, guild, 'quotes', error, { channelId: channelId! })));
  return { quote, message, url: sent?.url, problem: channel && !sent ? `couldn't be posted in <#${channelId}>. Contact an administrator.` : null };
}

async function add(desk: Desk, interaction: Command | ModalSubmitInteraction<'cached'>, typed: string, author: Author | null, at: number) {
  const channelId = desk.settings.channel ?? interaction.channelId!;
  const here = channelId === interaction.channelId;
  if (!here) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { quote, message, url, problem } = await save(desk, interaction.member, typed, author, at, channelId, here);
  return here ? interaction.reply(message) : interaction.editReply(url ? success('Quote Added', `[View quote ${quote.number}](${url})`) : failure('Quote Not Posted', `Quote ${quote.number} was added, but ${problem}`));
}

/** The form for a quote, with what is known already. name: who it is as long as no member is picked, for someone who can't be. */
export function form(id: string, title: string, { text, memberId, name, date }: { text?: string | null; memberId?: string; name?: string | null; date?: string | null }) {
  const input = (key: string, style: TextInputStyle, max: number, value?: string | null) => {
    const made = new TextInputBuilder().setCustomId(key).setStyle(style).setMaxLength(max).setRequired(key === 'message');
    return value ? made.setValue(value.slice(0, max)) : made;
  };
  const who = new UserSelectMenuBuilder().setCustomId('member').setRequired(!name).setMinValues(name ? 0 : 1);
  if (memberId) who.setDefaultUsers(memberId);
  const source = new LabelBuilder().setLabel('Source').setUserSelectMenuComponent(who);
  if (name) source.setDescription(`Leave empty for ${name}.`);
  return new ModalBuilder().setCustomId(id).setTitle(title).addLabelComponents(
    new LabelBuilder().setLabel('Quote').setTextInputComponent(input('message', TextInputStyle.Paragraph, LONGEST, text)),
    source,
    new LabelBuilder().setLabel('Date').setDescription('Such as 2026-12-28 or Dec 28, 2026. Defaults to today').setTextInputComponent(input('date', TextInputStyle.Short, 40, date)),
  );
}
/** The form for a new one. sentAt: when the message was sent that it's filled in from. */
const newForm = (known: Parameters<typeof form>[2], sentAt?: number) => {
  const name = known.name?.slice(0, LONGEST_NAME).toWellFormed();
  return form(`quotes:add:${sentAt ?? ''}:${name ?? ''}`, 'Add a Quote', { ...known, name });
};
/** What was filled in. A form is gone once it's sent, so if something is wrong with it they get their text back. */
export async function filledIn(interaction: ModalSubmitInteraction<'cached'>, use: (text: string, member: User | undefined, date: string) => Promise<unknown>) {
  const { fields } = interaction;
  const text = fields.getTextInputValue('message');
  try {
    await use(text, fields.getSelectedUsers('member')?.first(), fields.getTextInputValue('date'));
  } catch (error) {
    throw error instanceof FormError ? new FormError(`${error.message}\n\nYou wrote:\n>>> ${text}`.slice(0, 2000), error.title) : error;
  }
}

/** Adds what was typed after the command, or asks for whatever is missing. */
export async function addTyped(desk: Desk, interaction: Command) {
  const { options, guild, member } = interaction;
  requireMay(desk, member);
  const [text, date] = [options.getString('message'), options.getString('date')];
  const author = await sourceOf(guild, options.getString('source'));
  if (text && author) return add(desk, interaction, text, author, timeOf(zoneOf(desk.store, guild.id), date));
  return interaction.showModal(newForm({ text, ...(author?.author_id ? { memberId: author.author_id } : { name: author?.author_name }), date }));
}
/** sentAt and name: what the form was opened with. */
export const addFilledIn = (desk: Desk, interaction: ModalSubmitInteraction<'cached'>, sentAt: number | undefined, name: string) =>
  filledIn(interaction, async (text, picked, date) => add(desk, interaction, text, authorOf(interaction.guild, picked, name), timeOf(zoneOf(desk.store, interaction.guildId), date, sentAt)));

/** Opens the form with everything the message says. */
export async function addMessage(desk: Desk, interaction: MessageContextMenuCommandInteraction<'cached'>) {
  const { guild, targetMessage } = interaction;
  const { content, author, createdTimestamp } = targetMessage;
  requireMay(desk, interaction.member);
  if (!content) throw new FormError('This message has no text. Select one that does.', 'Nothing to Quote');
  // Only members can be picked, not webhooks or people who left.
  const member = await guild.members.fetch(author.id).catch(() => null);
  const who = member ? { memberId: member.id } : { name: author.displayName };
  await interaction.showModal(newForm({ text: cut(named(guild, content).trim()), ...who, date: dayIn(zoneOf(desk.store, guild.id), createdTimestamp) }, createdTimestamp));
}

export function find(desk: Desk, guild: Guild, number: number) {
  const quote = quotes(desk.store).get(guild.id, number);
  if (!quote) throw new FormError(`There is no quote ${number} in this server.`, 'Quote Not Found');
  return quote;
}

/** A quote with a link to all of them, after any other buttons. */
async function reading(desk: Desk, guild: Guild, quote: Quote | undefined, turns: (quote: Quote) => ButtonBuilder[] = () => []) {
  if (!quote) throw new FormError('Add the first one with `/quote add`, or right-click a message and select **Apps > Quote**.', 'No Quotes Yet');
  const page = linkTo(`page/${guild.id}/quotes`);
  const buttons = [...turns(quote), ...(page ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Quotes').setURL(page)] : [])];
  return { ...(await show(desk, guild, quote)), components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [] };
}

export const readRandom = async (desk: Desk, interaction: Command) => interaction.reply(await reading(desk, interaction.guild, quotes(desk.store).random(interaction.guildId)));

/** A quote with buttons to the ones before and after it. */
function paged(desk: Desk, guild: Guild, quote: Quote | undefined) {
  const turn = (label: string, to: number, back: boolean) =>
    new ButtonBuilder().setCustomId(`quotes:${back ? 'previous' : 'next'}:${to}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(!quotes(desk.store).near(guild.id, to, back));
  return reading(desk, guild, quote, ({ number }) => [turn('Previous', number - 1, true), turn('Next', number + 1, false)]);
}
/** The one with this number, or the first. */
export async function view(desk: Desk, interaction: Command) {
  const { guild, options } = interaction;
  const number = options.getInteger('number');
  await interaction.reply(await paged(desk, guild, number ? find(desk, guild, number) : quotes(desk.store).near(guild.id, 1, false)));
}
export async function turnTo(desk: Desk, interaction: MessageComponentInteraction<'cached'>, number: number, back: boolean) {
  const { near } = quotes(desk.store);
  const { guild } = interaction;
  // Everything on that side may have been deleted since.
  const quote = near(guild.id, number, back) ?? near(guild.id, number, !back);
  // Quotes may have changed between an embed and plain text since, and an update keeps what it doesn't mention.
  await interaction.update({ content: '', embeds: [], ...(await paged(desk, guild, quote)) });
}
