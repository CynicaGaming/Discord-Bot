import { MessageFlags } from 'discord.js';
import { notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { build, publish, senderOf, tables } from './publish.ts';
import { check, settings, upgrade } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;

export default defineModule({
  id: 'embeds',
  name: 'Embed Messages',
  description: 'Messages you design on the website, such as rules and announcements, and can change after they are posted.',
  look: {
    icon: ['M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M7 4v16', 'M11 9h6', 'M11 14h4'],
    sample: { embed: { title: 'Server Rules', description: '**1.** Be kind to each other.\n**2.** No spam or advertising.', color: 0xf2b84b, footer: { text: 'Thank you for reading' } } },
  },
  permissions: [...NEEDED, 'MentionEveryone', 'ManageWebhooks'],
  tables,
  settings,
  stays: true,
  noTest: true,
  check,
  upgrade,

  async component(interaction, { settings, store, guild }, _action, postId, buttonId) {
    const button = settings.posts.find((p) => p.id === postId && p.enabled)?.links.find((l) => l.id === buttonId && l.kind === 'reply');
    if (!button) throw new FormError('This button was removed.', 'No Longer Available');
    await interaction.reply({ ...notice(store, guild.id, button.reply), flags: MessageFlags.Ephemeral });
  },

  async saved({ settings, store, enabled }, guild, by) {
    if (!enabled) return;
    const isLoud = settings.posts.some((p) => p.notify !== 'nobody');
    return (await publish(guild, settings.posts, store, by)) ?? lacking(guild, [...NEEDED, ...(settings.posts.some((p) => p.enabled && p.asMember) ? (['ManageWebhooks'] as const) : []), ...(isLoud ? (['MentionEveryone'] as const) : [])]);
  },

  async messages({ settings, store }, member, focus = 0) {
    const post = settings.posts[focus] ?? settings.posts[0];
    return post ? [{ label: post.name || 'Message', channel: post.channel ?? '', message: build(store, member.guild, post), as: await senderOf(store, post, member) }] : [];
  },
});
