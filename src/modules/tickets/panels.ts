import {
  ActionRowBuilder,
  ButtonBuilder,
  EmbedBuilder,
  StringSelectMenuBuilder,
  type Guild,
  type MessageActionRowComponentBuilder,
  type MessageCreateOptions,
} from 'discord.js';
import type { Store } from '../../core/store.ts';
import { tickets } from './data.ts';
import type { Panel, TicketSettings } from './settings.ts';

export function panelMessage(panel: Panel): Pick<MessageCreateOptions, 'embeds' | 'components'> {
  const embed = new EmbedBuilder()
    .setTitle(panel.title)
    .setDescription(panel.message)
    .setColor(Number.parseInt(panel.color.slice(1), 16));
  const row = () => new ActionRowBuilder<MessageActionRowComponentBuilder>();

  if (panel.style === 'menu' && panel.types.length) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`tickets:pick:${panel.id}`)
      .setPlaceholder('Pick A Topic')
      .addOptions(
        panel.types.map((type) => ({
          label: type.name,
          value: type.id,
          ...(type.description && { description: type.description }),
          ...(type.emoji && { emoji: type.emoji }),
        })),
      );
    return { embeds: [embed], components: [row().addComponents(menu)] };
  }
  const buttons = panel.types.map((type) => {
    const button = new ButtonBuilder().setCustomId(`tickets:open:${type.id}`).setLabel(type.name).setStyle(Number(type.buttonColor));
    return type.emoji ? button.setEmoji(type.emoji) : button;
  });
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(row().addComponents(buttons.slice(i, i + 5)));
  return { embeds: [embed], components: rows };
}

/** Makes the panels in Discord match the settings: posts new ones, edits changed ones, removes the rest. */
export async function publishPanels(settings: TicketSettings, store: Store, enabled: boolean, guild: Guild) {
  const data = tickets(store);
  const posted = data.panels(guild.id);
  const wanted = enabled ? settings.panels.filter((p) => p.types.length) : [];
  const failed: string[] = [];

  const message = async (p: { channel_id: string; message_id: string }) => {
    const channel = guild.channels.cache.get(p.channel_id);
    return channel?.isTextBased() ? channel.messages.fetch(p.message_id).catch(() => null) : null;
  };
  for (const old of posted) {
    if (wanted.some((p) => p.id === old.panel_id && p.channel === old.channel_id)) continue;
    await (await message(old))?.delete().catch(() => {});
    data.forgetPanel(guild.id, old.panel_id);
  }
  for (const panel of wanted) {
    try {
      const old = posted.find((p) => p.panel_id === panel.id && p.channel_id === panel.channel);
      const existing = old && (await message(old));
      if (existing) {
        await existing.edit(panelMessage(panel));
        continue;
      }
      const channel = guild.channels.cache.get(panel.channel ?? '');
      if (!channel?.isSendable()) throw new Error('No such channel');
      const sent = await channel.send(panelMessage(panel));
      data.savePanel(guild.id, { panel_id: panel.id, channel_id: channel.id, message_id: sent.id });
    } catch (error) {
      console.error(`Posting panel ${panel.id} in ${guild.id} failed:`, error);
      failed.push(panel.title);
    }
  }
  if (failed.length) return `Saved, but these panels couldn't be posted: ${failed.join(', ')}. Check their emoji and the bot's permissions.`;
  const empty = enabled ? settings.panels.filter((p) => !p.types.length) : [];
  if (empty.length) return `Saved. These panels aren't posted because they have no ticket types: ${empty.map((p) => p.title).join(', ')}.`;
}
