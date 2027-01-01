import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild, type GuildMember, type MessageMentionOptions, type TextChannel } from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { emojiOf } from '../../core/emoji.ts';
import { harmless, isLink } from '../../core/fill.ts';
import { deleteAs, editAs, sendAs } from '../../core/hook.ts';
import { fail } from '../../core/output.ts';
import type { Store } from '../../core/store.ts';
import { inTurn } from '../../core/turns.ts';
import { isEmpty, isPosted, type Post } from './settings.ts';

/** Where each message is in Discord. */
export const tables = `
  CREATE TABLE IF NOT EXISTS embed_post (
    guild_id   TEXT NOT NULL,
    post_id    TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    PRIMARY KEY (guild_id, post_id)
  );
  -- Messages with someone's name and picture. The others are the bot's own.
  CREATE TABLE IF NOT EXISTS embed_author (
    message_id TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL
  )`;
type Place = { post_id: string; channel_id: string; message_id: string; user_id: string | null };
const places = ({ db }: Store) => ({
  all: (guildId: string) => db.prepare('SELECT post_id, channel_id, message_id, user_id FROM embed_post LEFT JOIN embed_author USING (message_id) WHERE guild_id = ?').all(guildId) as Place[],
  /** userId: whose name it has, or null for the bot's own. */
  save(guildId: string, postId: string, channelId: string, messageId: string, userId: string | null) {
    this.drop(guildId, postId);
    db.prepare('INSERT INTO embed_post VALUES (?, ?, ?, ?)').run(guildId, postId, channelId, messageId);
    if (userId) db.prepare('INSERT INTO embed_author VALUES (?, ?)').run(messageId, userId);
  },
  drop(guildId: string, postId: string) {
    db.prepare('DELETE FROM embed_author WHERE message_id = (SELECT message_id FROM embed_post WHERE guild_id = ? AND post_id = ?)').run(guildId, postId);
    db.prepare('DELETE FROM embed_post WHERE guild_id = ? AND post_id = ?').run(guildId, postId);
  },
});

/** The message as Discord wants it. Also drawn while someone is still typing, so what Discord would refuse is left out. */
export function build(store: Store, guild: Guild, p: Post) {
  const picture = (url: string) => (isLink(url) ? url : null);
  const embeds = p.embeds.filter((e) => !isEmpty(e)).map((e) => {
    const embed = new EmbedBuilder().setColor(colorOf(store, guild.id, e.color)).setTitle(e.title || null).setDescription(e.text || null).setURL(e.title ? picture(e.url) : null).setImage(picture(e.image)).setThumbnail(picture(e.thumbnail));
    if (e.author) embed.setAuthor({ name: e.author, iconURL: picture(e.authorIcon) ?? undefined });
    if (e.footer) embed.setFooter({ text: e.footer, iconURL: picture(e.footerIcon) ?? undefined });
    return embed.addFields(e.fields.filter((f) => f.name && f.value).map(({ name, value, inline }) => ({ name, value, inline })));
  });
  const buttons = p.links.filter((l) => l.label && (l.kind === 'reply' || isLink(l.url))).map((l) => {
    const button = new ButtonBuilder().setLabel(l.label);
    const emoji = l.emoji && emojiOf(guild, l.emoji);
    if (emoji) button.setEmoji(emoji);
    return l.kind === 'reply' ? button.setStyle(Number(l.color) as ButtonStyle.Primary).setCustomId(`embeds:reply:${p.id}:${l.id}`) : button.setStyle(ButtonStyle.Link).setURL(l.url);
  });
  const rows = Array.from({ length: Math.ceil(buttons.length / 5) }, (_, i) => new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i * 5, i * 5 + 5)));
  const loud = { nobody: '', roles: p.roles.map((id) => `<@&${id}>`).join(' '), here: '@here', everyone: '@everyone' }[p.notify] ?? '';
  // Only who is picked under Notify is notified, whatever the text mentions.
  const allowedMentions: MessageMentionOptions = p.notify === 'roles' ? { roles: [...p.roles] } : { parse: p.notify === 'nobody' ? [] : ['everyone'] };
  return { content: [loud, loud && p.notify !== 'roles' ? harmless(p.text) : p.text].filter(Boolean).join('\n').slice(0, 2000), embeds, components: rows, allowedMentions };
}

const textChannel = (guild: Guild, id: string | null) => {
  const channel = guild.channels.cache.get(id ?? '');
  return channel?.isTextBased() ? (channel as TextChannel) : undefined;
};
const isGone = (error: any) => error?.code === 10008 || error?.code === 10003;

/** Whose name a message has or would get. undefined: the bot's. */
export async function senderOf(store: Store, post: Post, by: GuildMember) {
  if (!post.asMember) return;
  const place = places(store).all(by.guild.id).find((p) => p.post_id === post.id);
  if (!isPosted(post) || !place?.user_id || place.channel_id !== post.channel) return by;
  return by.guild.members.fetch(place.user_id).catch(() => by);
}

async function remove(channel: TextChannel | undefined, { message_id, user_id }: Place) {
  if (!channel) return;
  const byBot = () => channel.messages.delete(message_id).catch((error) => {
    if (!isGone(error)) throw error;
  });
  // Without its webhook, the bot deletes it like anyone else's message.
  await (user_id ? deleteAs(channel, message_id).catch((error) => (isGone(error) ? byBot() : Promise.reject(error))) : byBot());
}

/** Makes the messages in Discord match the settings. by: whose name new ones get, if that is asked for. */
export const publish = (guild: Guild, posts: Post[], store: Store, by: GuildMember) =>
  inTurn(`embeds ${guild.id}`, async () => {
    const data = places(store);
    const at = new Map(data.all(guild.id).map((place) => [place.post_id, place]));
    const failed: string[] = [];
    const nameOf = (post: Post) => post.name || `Message ${posts.indexOf(post) + 1}`;
    const couldnt = (what: string, name: string, error: unknown) => (fail('embeds', `Couldn't ${what} a message in ${guild.name}`, error), void failed.push(name));
    for (const place of at.values()) {
      const { post_id, channel_id } = place;
      const post = posts.find((p) => p.id === post_id);
      // Discord can't change who posted a message, so it is posted anew.
      if (post && isPosted(post) && post.channel === channel_id && post.asMember === !!place.user_id) continue;
      try {
        await remove(textChannel(guild, channel_id), place);
        data.drop(guild.id, post_id);
        at.delete(post_id);
      } catch (error) {
        // Kept, so that the next save tries again instead of leaving it there for good.
        couldnt('delete', post ? nameOf(post) : 'a removed message', error);
      }
    }
    for (const post of posts) {
      const place = at.get(post.id);
      // One that couldn't be deleted elsewhere isn't posted a second time.
      if (!isPosted(post) || (place && (place.channel_id !== post.channel || post.asMember !== !!place.user_id))) continue;
      try {
        const channel = textChannel(guild, post.channel);
        if (!channel) throw new Error('No such channel');
        const message = build(store, guild, post);
        const edit = (id: string) => (place?.user_id ? editAs(channel, id, message) : channel.messages.edit(id, message));
        const edited = place && (await edit(place.message_id).catch((error) => {
          if (!isGone(error)) throw error;
        }));
        if (edited) continue;
        // It may only be its webhook that is gone. Then the message is still there, and would be there twice.
        if (place?.user_id) await remove(channel, place);
        const { id } = post.asMember ? await sendAs(by, channel, message) : await channel.send(message);
        data.save(guild.id, post.id, channel.id, id, post.asMember ? by.id : null);
      } catch (error) {
        couldnt('post', nameOf(post), error);
      }
    }
    const empty = posts.filter((p) => p.enabled && !isPosted(p)).map(nameOf);
    if (!failed.length && empty.length) return `Saved, but these messages are empty, so they aren't posted: ${empty.join(', ')}.`;
    if (failed.length) return `Saved, but these messages failed: ${failed.join(', ')}. Check the bot's permissions in their channels, and the image links.`;
  });
