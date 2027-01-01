import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild, type MessageMentionOptions, type TextChannel } from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { harmless, isLink } from '../../core/fill.ts';
import { fail } from '../../core/output.ts';
import type { Store } from '../../core/store.ts';
import { inTurn } from '../../core/turns.ts';
import type { Post } from './settings.ts';

/** Where each message is in Discord. */
export const tables = `
  CREATE TABLE IF NOT EXISTS embed_post (
    guild_id   TEXT NOT NULL,
    post_id    TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    PRIMARY KEY (guild_id, post_id)
  )`;
type Place = { post_id: string; channel_id: string; message_id: string };
const places = ({ db }: Store) => ({
  all: (guildId: string) => db.prepare('SELECT post_id, channel_id, message_id FROM embed_post WHERE guild_id = ?').all(guildId) as Place[],
  save: (guildId: string, postId: string, channelId: string, messageId: string) => void db.prepare('INSERT OR REPLACE INTO embed_post VALUES (?, ?, ?, ?)').run(guildId, postId, channelId, messageId),
  drop: (guildId: string, postId: string) => void db.prepare('DELETE FROM embed_post WHERE guild_id = ? AND post_id = ?').run(guildId, postId),
});

/** The message as Discord wants it. Also drawn while someone is still typing, so what Discord would refuse is left out. */
export function build(store: Store, guildId: string, p: Post) {
  const picture = (url: string) => (isLink(url) ? url : null);
  const embeds = p.embeds.map((e) => {
    const embed = new EmbedBuilder().setColor(colorOf(store, guildId, e.color)).setTitle(e.title || null).setDescription(e.text || null).setURL(picture(e.url)).setImage(picture(e.image)).setThumbnail(picture(e.thumbnail));
    if (e.author) embed.setAuthor({ name: e.author, iconURL: picture(e.authorIcon) ?? undefined });
    if (e.footer) embed.setFooter({ text: e.footer, iconURL: picture(e.footerIcon) ?? undefined });
    return embed.addFields(e.fields.filter((f) => f.name && f.value).map(({ name, value, inline }) => ({ name, value, inline })));
  });
  const buttons = p.links.filter((l) => l.label && isLink(l.url)).map((l) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(l.label).setURL(l.url));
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

/** Makes the messages in Discord match the settings. */
export const publish = (guild: Guild, posts: Post[], store: Store) =>
  inTurn(`embeds ${guild.id}`, async () => {
    const data = places(store);
    const at = new Map(data.all(guild.id).map((place) => [place.post_id, place]));
    const failed: string[] = [];
    const nameOf = (post: Post) => post.name || `Message ${posts.indexOf(post) + 1}`;
    const couldnt = (what: string, name: string, error: unknown) => (fail('embeds', `Couldn't ${what} a message in ${guild.name}`, error), void failed.push(name));
    for (const { post_id, channel_id, message_id } of at.values()) {
      const post = posts.find((p) => p.id === post_id);
      if (post?.enabled && post.channel === channel_id) continue;
      try {
        await textChannel(guild, channel_id)?.messages.delete(message_id).catch((error) => {
          if (!isGone(error)) throw error;
        });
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
      if (!post.enabled || (place && place.channel_id !== post.channel)) continue;
      try {
        const channel = textChannel(guild, post.channel);
        if (!channel) throw new Error('No such channel');
        const message = build(store, guild.id, post);
        const edited = place && (await channel.messages.edit(place.message_id, message).catch((error) => {
          if (!isGone(error)) throw error;
        }));
        if (!edited) data.save(guild.id, post.id, channel.id, (await channel.send(message)).id);
      } catch (error) {
        couldnt('post', nameOf(post), error);
      }
    }
    if (failed.length) return `Saved, but these messages failed: ${failed.join(', ')}. Check the bot's permissions in their channels, and the image links.`;
  });
