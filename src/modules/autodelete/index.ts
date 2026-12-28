import { GatewayIntentBits, type Client } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { erase, filters, isModerator, lacking, lengthOf, LENGTHS, picks, units } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import type { Store } from '../../core/store.ts';
import { doomed, tables } from './doomed.ts';

/** Deletes everything that is due. */
export async function sweep(client: Client, store: Store, now = Date.now()) {
  for (const { guildId, channelId, ids } of doomed(store).due(now)) {
    const guild = client.guilds.cache.get(guildId);
    // An outage hides the server for a while: keep the rows and try again later.
    if (guild && !guild.available) continue;
    doomed(store).remove(channelId, ids);
    if (guild && store.get(guildId, module).enabled) await erase(guild, channelId, ids).catch((error) => console.error(`autodelete failed in ${guildId}:`, error));
  }
}

const NEEDED = ['ViewChannel', 'ReadMessageHistory', 'ManageMessages'] as const;

const module = defineModule({
  id: 'autodelete',
  name: 'Auto Delete',
  description: 'Deletes new messages in the channels you pick, right away or after a while.',
  intents: [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  permissions: [...NEEDED],
  tables,
  settings: {
    rules: {
      type: 'list',
      item: 'Rule',
      titleKey: 'name',
      label: 'Rules',
      section: 'Rules',
      max: 50,
      fields: {
        name: { type: 'text', label: 'Name', default: '', maxLength: 60, optional: true },
        channels: { type: 'channels', label: 'Channels', help: 'Their threads are included.' },
        delay: { type: 'number', half: true, label: 'Delete After', help: 'Use 0 to delete right away. Pinned messages are kept.', default: 0, min: 0, max: 10_000 },
        unit: { type: 'choice', half: true, label: 'Unit', default: 'seconds', options: units },
        ...filters,
      },
    },
    skipModerators: { type: 'toggle', label: 'Skip Moderators', help: 'Leaves messages by anyone who can manage messages.', section: 'Exceptions', default: true },
    skipBots: { type: 'toggle', label: 'Skip Bots', default: true },
    ignoredRoles: { type: 'roles', label: 'Ignored Roles', help: 'Messages by members with any of these roles are kept.' },
  },
  check({ rules }) {
    rules.forEach(({ channels, delay, unit }, i) => {
      if (!channels.length) throw new FormError(`Rule ${i + 1}: Pick at least one channel.`);
      if (lengthOf(delay, unit) > 365 * LENGTHS.days) throw new FormError(`Rule ${i + 1}: Delete After can be at most 365 days.`);
    });
  },
  saved: async ({ enabled }, guild) => (enabled ? lacking(guild, [...NEEDED]) : undefined),

  events: {
    async messageCreate({ settings, store }, message) {
      const { member, channel, guild, client } = message;
      if (!guild || message.system) return;
      // The bot's own messages are its other features at work.
      if (message.author.id === client.user.id || (settings.skipBots && (message.author.bot || message.webhookId))) return;
      if (member && ((settings.skipModerators && isModerator(member)) || settings.ignoredRoles.some((id) => member.roles.cache.has(id)))) return;
      const place = (channel.isThread() && channel.parentId) || channel.id;
      const waits = settings.rules.filter((r) => r.channels.includes(place) && picks(r, message)).map((r) => lengthOf(r.delay, r.unit));
      if (!waits.length) return;
      const wait = Math.min(...waits);
      if (!wait) return erase(guild, channel.id, [message.id]);
      doomed(store).add(guild.id, channel.id, message.id, Date.now() + wait);
      // The regular look is only every 10 seconds or so.
      if (wait <= LENGTHS.minutes) setTimeout(() => void sweep(client, store).catch(console.error), wait + 50).unref();
    },
    async channelPinsUpdate({ store }, channel) {
      if (!doomed(store).has(channel.id)) return;
      const { items } = await channel.messages.fetchPins();
      doomed(store).remove(channel.id, items.map((pin) => pin.message.id));
    },
  },
  async tick(client, store) {
    await sweep(client, store);
  },
});

export default module;
