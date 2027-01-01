import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { build, publish, tables } from './publish.ts';
import { check, settings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;

export default defineModule({
  id: 'embeds',
  name: 'Embed Messages',
  description: 'Messages you design on the website, such as rules and announcements, and can change after they are posted.',
  look: {
    icon: ['M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M7 4v16', 'M11 9h6', 'M11 14h4'],
    sample: { embed: { title: 'Server Rules', description: '**1.** Be kind to each other.\n**2.** No spam or advertising.', color: 0xf2b84b, footer: { text: 'Thank you for reading' } } },
  },
  permissions: [...NEEDED, 'MentionEveryone'],
  tables,
  settings,
  stays: true,
  noTest: true,
  check,

  async saved({ settings, store, enabled }, guild) {
    if (!enabled) return;
    const isLoud = settings.posts.some((p) => p.notify !== 'nobody');
    return (await publish(guild, settings.posts, store)) ?? lacking(guild, [...NEEDED, ...(isLoud ? (['MentionEveryone'] as const) : [])]);
  },

  async messages({ settings, store }, { guild }, focus = 0) {
    const post = settings.posts[focus] ?? settings.posts[0];
    return post ? [{ label: post.name || 'Message', channel: post.channel ?? '', message: build(store, guild.id, post) }] : [];
  },
});
