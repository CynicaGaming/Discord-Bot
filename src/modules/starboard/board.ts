import { setTimeout as sleep } from 'node:timers/promises';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, ReactionType, type Guild, type GuildTextBasedChannel, type Message } from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { emojiKey, emojiOf } from '../../core/emoji.ts';
import { log } from '../../core/log.ts';
import { placeOf, textOf } from '../../core/messages.ts';
import type { Context } from '../../core/module.ts';
import { inTurn } from '../../core/turns.ts';
import { posts } from './data.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;

/** Reactions that come in within this time are counted together. Shorter in tests. */
export const patience = { ms: 1500 };

const unlessGone = (error: any) => {
  // Unknown channel, or unknown message.
  if (error?.code === 10003 || error?.code === 10008) return null;
  throw error;
};

/** What a post shows. text: may be empty. */
type Shown = { emoji: string; count: number; channelId: string; name: string; avatar: string; text: string; image?: string | null; at: number; url: string };

export const build = ({ store }: Desk, guild: Guild, { emoji, count, channelId, name, avatar, text, image, at, url }: Shown) => ({
  content: `${emoji} **${count}** in <#${channelId}>`,
  embeds: [new EmbedBuilder().setAuthor({ name: name.slice(0, 256), iconURL: avatar }).setDescription(text.slice(0, 4096) || null).setImage(image ?? null).setColor(colorOf(store, guild.id)).setTimestamp(at)],
  components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Go to Message').setURL(url))],
});

function contentOf(message: Message) {
  const text = textOf(message);
  const files = [...message.attachments.values()];
  // A picture behind a spoiler stays there.
  const picture = files.find((f) => f.contentType?.startsWith('image/') && !f.spoiler);
  const linked = text.includes('||') ? null : (message.embeds[0]?.image ?? message.embeds[0]?.thumbnail)?.url;
  const others = files.filter((f) => f !== picture).map((f) => `[File: ${f.name}]`);
  return { text: [text, ...others].filter(Boolean).join('\n'), image: picture?.url ?? linked };
}

/** Whether everyone who can see the starboard can see this channel too, going by roles. */
function isOpen(channel: GuildTextBasedChannel, board: GuildTextBasedChannel) {
  if (channel.type === ChannelType.PrivateThread) return false;
  // Roles of bots and boosters come on top of others.
  return channel.guild.roles.cache.every((role) => role.managed || !board.permissionsFor(role).has('ViewChannel') || channel.permissionsFor(role).has('ViewChannel'));
}

const isAdult = (channel: GuildTextBasedChannel) => {
  const place = channel.isThread() ? channel.parent : channel;
  return !!place && 'nsfw' in place && place.nsfw;
};

async function mayPost({ settings, store }: Desk, message: Message<true>, board: GuildTextBasedChannel) {
  const { channel, author, guild } = message;
  if (author.bot || message.webhookId || message.system || settings.ignoredChannels.includes(placeOf(channel))) return false;
  if (isAdult(channel) && !isAdult(board)) return false;
  if (!settings.hidden && !isOpen(channel, board)) return false;
  if (!settings.ignoredRoles.length) return true;
  // Without their roles there is no telling whether one is ignored. Someone who left has none.
  const member = await guild.members.fetch(author.id).catch((error) => {
    if (error?.code === 10007) return null;
    throw error;
  });
  return !settings.ignoredRoles.some((id) => member?.roles.cache.has(id));
}

/** How many reactions count. Bots' don't, and neither do the author's own unless that is on. */
async function countOf({ settings }: Desk, message: Message, emoji: string, atLeast: number) {
  const reaction = message.reactions.cache.find((r) => (r.emoji.id ?? emojiKey(r.emoji.name ?? '')) === emojiKey(emoji));
  const total = reaction?.count ?? 0;
  if (!reaction || total < atLeast) return total;
  let left = 0;
  // shortcut: looks at the first 100 of each type, so beyond that the author may be counted. Fetch more pages if that ever matters.
  for (const type of [ReactionType.Normal, ...(reaction.countDetails.burst ? [ReactionType.Super] : [])]) {
    const users = await reaction.users.fetch({ type });
    left += users.filter((u) => u.bot || (!settings.own && u.id === message.author.id)).size;
  }
  return total - left;
}

/** Takes a message's post down. */
export async function drop({ store }: Pick<Desk, 'store'>, guild: Guild, messageId: string) {
  const post = posts(store).get(messageId);
  if (!post) return;
  // First, or our own deletion would look like an administrator's.
  posts(store).forget(messageId);
  const board = guild.channels.cache.get(post.channelId);
  if (post.postId && board?.isTextBased()) await board.messages.delete(post.postId).catch(unlessGone);
}

async function update(desk: Desk, channel: GuildTextBasedChannel, messageId: string) {
  const { settings, store } = desk;
  const { guild } = channel;
  const data = posts(store);
  let post = data.get(messageId);
  if (post && !guild.channels.cache.has(post.channelId)) {
    // That starboard was deleted.
    data.forget(messageId);
    post = undefined;
  }
  if (post && !post.postId) return;
  const emoji = emojiOf(guild, settings.emoji);
  const board = guild.channels.cache.get(post?.channelId ?? settings.channel ?? '');
  if (!emoji || !board?.isTextBased() || !board.isSendable()) return;
  // Fresh from Discord: the bot may not have seen it before, and it may have been edited.
  const message = await channel.messages.fetch({ message: messageId, force: true }).catch(unlessGone);
  if (!message) return drop(desk, guild, messageId);

  // Raising the number later doesn't take down what is already there.
  const needed = Math.min(settings.needed, post?.needed ?? Infinity);
  const count = await countOf(desk, message, emoji, needed);
  if (count < needed) return drop(desk, guild, messageId);
  if (!post && !(await mayPost(desk, message, board))) return;

  const { author, createdTimestamp: at, url } = message;
  const who = guild.members.cache.get(author.id) ?? author;
  const shown = build(desk, guild, { emoji, count, channelId: channel.id, name: who.displayName, avatar: who.displayAvatarURL({ size: 128 }), ...contentOf(message), at, url });
  if (post) {
    if (!(await board.messages.edit(post.postId!, shown).catch(unlessGone))) data.dismiss(post.postId!);
    return;
  }
  const { id } = await board.send(shown);
  data.add(messageId, { channelId: board.id, postId: id, needed });
  log(store, guild, 'starboard', { title: 'Posted to Starboard', who, channelId: channel.id, url });
}

const waiting = new Set<string>();

/** Counts again, once for all reactions of a moment. */
export async function recount(desk: Desk, channel: GuildTextBasedChannel, messageId: string) {
  // Nothing in a starboard goes on a starboard.
  if (waiting.has(messageId) || channel.id === desk.settings.channel || posts(desk.store).isPost(messageId)) return;
  waiting.add(messageId);
  await sleep(patience.ms);
  waiting.delete(messageId);
  await inTurn(`star ${messageId}`, () => update(desk, channel, messageId));
}

/** A deleted message leaves the starboard. A deleted post stays gone. */
export async function gone(desk: Pick<Desk, 'store'>, guild: Guild, id: string) {
  posts(desk.store).dismiss(id);
  await inTurn(`star ${id}`, () => drop(desk, guild, id));
}
