import { createCanvas } from '@napi-rs/canvas';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder, type Guild, type MessageCreateOptions } from 'discord.js';
import { buildMessage } from '../../core/embed.ts';
import { harmless } from '../../core/fill.ts';
import { drawBackground, fitText } from '../../core/image.ts';
import type { Store } from '../../core/store.ts';
import type { Alert, AlertSettings } from './settings.ts';
import type { Post, Site } from './sites.ts';

interface Desk {
  settings: AlertSettings;
  store: Store;
}

const TYPES = { stream: 'live stream', video: 'video', short: 'Short', post: 'post' };

/** What an alert posts. */
export function buildAlert({ settings, store }: Desk, site: Site, alert: Alert, post: Post, guild: Guild): MessageCreateOptions {
  const { name, title, text = '', category, link, preview, avatar } = post;
  const own = alert.ownText ? { ...settings, [`${site.id}Text`]: alert.text } : settings;
  const message = buildMessage({ settings: own, store }, guild.id, site.id, {
    name: harmless(name), title: harmless(title), category: harmless(category || 'no category'), type: TYPES[post.kind], text: harmless(text.length > 1000 ? `${text.slice(0, 1000).toWellFormed()}…` : text), link, preview, avatar, server: guild.name,
  });
  const embed = message.embeds?.[0] as EmbedBuilder | undefined;
  if (embed?.data.title) embed.setURL(link);
  const { notify, roles } = alert;
  // In an embed, a mention notifies nobody.
  const mention = notify === 'roles' ? roles.map((id) => `<@&${id}>`).join(' ') : notify === 'nobody' ? '' : `@${notify}`;
  const button = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(post.kind === 'post' ? 'View Post' : 'Watch').setURL(link);
  return {
    ...message,
    content: [mention, message.content].filter(Boolean).join(' ').slice(0, 2000),
    allowedMentions: notify === 'roles' ? { roles } : { parse: notify === 'nobody' ? [] : ['everyone'] },
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
  };
}

/** The same with a made-up stream, for the website. It notifies nobody. */
export async function buildExample(desk: Desk, site: Site, alert: Alert, guild: Guild, avatar: string): Promise<MessageCreateOptions> {
  const { settings } = desk;
  const isPost = site.id === 'bluesky' || site.id === 'rss';
  const account = site.read(alert.account)?.replace(/^@/, '');
  const name = account ? (site.id === 'rss' ? new URL(account).hostname : account) : site.id === 'rss' ? 'Feed' : 'Channel';
  const kind = isPost ? 'post' : site.id !== 'youtube' || !(alert.videos || alert.shorts) ? 'stream' : alert.videos ? 'video' : 'short';
  const message = buildAlert(desk, site, alert, { id: '', kind, live: true, at: 0, name, ...(isPost ? { title: 'Patch 2.4 Is Here', text: 'Two new maps, and a lot of fixes.' } : { title: 'Friday Night With Friends' }), category: 'Minecraft', link: `https://www.${site.id}.com`, preview: '', avatar }, guild);
  message.allowedMentions = { parse: [] };
  const embed = message.embeds?.[0] as EmbedBuilder | undefined;
  if (!embed || !settings[`${site.id}Image`].includes('{preview}')) return message;
  const canvas = createCanvas(1280, 720);
  const ctx = canvas.getContext('2d');
  await drawBackground(ctx, '#2b2d35', null);
  ctx.fillStyle = '#9a9ca5';
  ctx.textAlign = 'center';
  ctx.fillText(fitText(ctx, 'Preview', 600, 64, 1100), 640, 382);
  embed.setImage('attachment://preview.png');
  return { ...message, files: [new AttachmentBuilder(await canvas.encode('png'), { name: 'preview.png' })] };
}
