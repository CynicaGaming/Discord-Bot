import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild, type Message } from 'discord.js';
import type { Store } from '../../core/store.ts';
import { places, type Place } from './data.ts';
import { emojiOf } from '../../core/emoji.ts';
import { emojiKey, parseLink, styleOf, type Option, type Post } from './settings.ts';

export const nameOf = (guild: Guild, { label, roles }: Option) =>
  (label || roles.map((id) => guild.roles.cache.get(id)?.name ?? 'Deleted Role').join(', ')).slice(0, 80);

/** The message as Discord wants it. */
export function build(guild: Guild, post: Post) {
  const lines = post.options.map((o) => {
    const emoji = o.emoji && emojiOf(guild, o.emoji);
    // Naming a role this way pings nobody: the bot pings only when asked to.
    const roles = o.roles.map((id) => `<@&${id}>`).join(' ');
    return [emoji, o.label ? `**${o.label}** ${roles}` : roles].filter(Boolean).join(' ');
  });
  const text = [post.message, post.list && lines.join('\n')].filter(Boolean).join('\n\n');
  const isEmbed = post.source === 'embed';
  const embed = new EmbedBuilder().setColor(Number.parseInt(post.embedColor.slice(1), 16));
  if (post.title) embed.setTitle(post.title);
  // Discord refuses an embed with nothing in it.
  if (text || !post.title) embed.setDescription((text || 'Pick your roles.').slice(0, 4096));

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const button = (id: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(`reactionroles:${id}`).setLabel(label).setStyle(style);
  if (styleOf(post) === 'menu') rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button(`open:${post.id}`, 'Pick Roles', ButtonStyle.Primary)));
  if (styleOf(post) === 'buttons') {
    const buttons = post.options.map((o) => {
      const one = button(`pick:${post.id}:${o.id}`, nameOf(guild, o), Number(o.color));
      const emoji = o.emoji && emojiOf(guild, o.emoji);
      return emoji ? one.setEmoji(emoji) : one;
    });
    for (let i = 0; i < buttons.length; i += 5) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
  }
  return { content: isEmbed ? '' : (text || 'Pick your roles.').slice(0, 2000), embeds: isEmbed ? [embed] : [], components: rows };
}

const reactionsOf = (guild: Guild, post: Post) => (styleOf(post) === 'reactions' ? post.options.map((o) => emojiOf(guild, o.emoji)).filter((e) => e !== null) : []);

/** Adds the bot's own reactions, for members to click, and takes back those that are no longer a choice. */
async function react(message: Message, wanted: string[], reset = false) {
  const keys = new Set(wanted.map(emojiKey));
  const ofChoices = [...message.reactions.cache.values()].filter(({ emoji }) => keys.has(emoji.id ?? emojiKey(emoji.name ?? '')));
  // Members reacted before Reset Reactions was on. All of them go, so the bot's own go back in the right order.
  if (reset && ofChoices.some((r) => r.count > (r.me ? 1 : 0))) {
    for (const reaction of ofChoices) {
      await reaction.remove();
      message.reactions.cache.delete(reaction.emoji.id ?? reaction.emoji.name!);
    }
  }
  const mine = new Set<string>();
  for (const reaction of message.reactions.cache.values()) {
    if (!reaction.me) continue;
    const key = reaction.emoji.id ?? emojiKey(reaction.emoji.name ?? '');
    if (keys.has(key)) mine.add(key);
    else await reaction.users.remove(message.client.user.id);
  }
  // One at a time, so they stay in order.
  for (const emoji of wanted) if (!mine.has(emojiKey(emoji))) await message.react(emoji);
}

/** Makes the messages in Discord match the settings. One that is turned off stays as it is, so nobody's reactions are lost. */
export async function publish(guild: Guild, posts: Post[], store: Store) {
  const data = places(store);
  const at = new Map(data.all(guild.id).map((place) => [place.post_id, place]));
  const find = async ({ channel_id, message_id }: Pick<Place, 'channel_id' | 'message_id'>) => {
    const channel = guild.channels.cache.get(channel_id);
    return channel?.isTextBased() ? channel.messages.fetch({ message: message_id, force: true }).catch(() => null) : null;
  };
  const isMoved = (post: Post, place: Place) =>
    post.source === 'existing' ? parseLink(post.link)?.messageId !== place.message_id : !place.own || post.channel !== place.channel_id;

  for (const place of at.values()) {
    const post = posts.find((p) => p.id === place.post_id);
    if (post && !isMoved(post, place)) continue;
    const message = await find(place);
    if (message) await (place.own ? message.delete() : react(message, [])).catch(console.error);
    data.forget(guild.id, place.post_id);
    at.delete(place.post_id);
  }

  const failed: string[] = [];
  for (const [index, post] of posts.entries()) {
    if (!post.enabled) continue;
    try {
      const place = at.get(post.id);
      let message = place && (await find(place));
      if (post.source === 'existing') {
        const { channelId, messageId } = parseLink(post.link)!;
        message ??= await find({ channel_id: channelId, message_id: messageId });
        if (!message) throw new Error('No such message');
      } else if (message) {
        await message.edit(build(guild, post));
      } else {
        const channel = guild.channels.cache.get(post.channel ?? '');
        if (!channel?.isSendable()) throw new Error('No such channel');
        message = await channel.send(build(guild, post));
      }
      // Saved before the reactions, which can fail: otherwise the next save would post it twice.
      data.save(guild.id, { post_id: post.id, channel_id: message.channelId, message_id: message.id, own: post.source === 'existing' ? 0 : 1 });
      await react(message, reactionsOf(guild, post), post.reset);
    } catch (error) {
      console.error(`reactionroles: publishing ${post.id} in ${guild.id} failed:`, error);
      failed.push(post.name || `Message ${index + 1}`);
    }
  }
  if (failed.length) return `Saved, but something went wrong with: ${failed.join(', ')}. Check that the message exists and that the bot can post and add reactions there.`;
}
