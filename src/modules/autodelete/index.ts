import { GatewayIntentBits, type Client } from 'discord.js';
import { log, logFailure, logField } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { erase, filters, lacking, lengthOf, LENGTHS, picks, recordOf, ruleSwitch, units } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import type { Settings, Store } from '../../core/store.ts';
import { doomed, tables } from './doomed.ts';

/** Deletes everything that is due. */
export async function sweep(client: Client, store: Store, now = Date.now()) {
  for (const { guildId, channelId, messages } of doomed(store).due(now)) {
    const guild = client.guilds.cache.get(guildId);
    // An outage hides the server for a while: keep the rows and try again later.
    if (guild && !guild.available) continue;
    doomed(store).remove(channelId, messages.map((m) => m.id));
    const { enabled, settings } = store.get(guildId, module);
    // A rule that was turned off or removed since then no longer deletes anything.
    const on = new Set((settings.rules as Settings[]).filter((r) => r.enabled).map((r) => r.id));
    const going = messages.filter((m) => on.has(m.ruleId));
    if (!guild || !enabled || !going.length) continue;
    const logTo = settings.log as string | null;
    try {
      await erase(guild, channelId, going.map((m) => m.id));
      for (const { userId, userName, text } of going) {
        log(store, guild, 'autodelete', { title: 'Message Deleted', action: 'After its delay', who: userId ? { id: userId, displayName: userName ?? userId } : null, channelId, text: text ?? undefined }, logTo);
      }
    } catch (error) {
      logFailure(store, guild, 'autodelete', error, { channelId }, logTo);
    }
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
    ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', help: 'Nothing is deleted in these channels and their threads.', tab: 'General', section: 'Ignored' },
    ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Messages by members and bots with any of these roles are kept.' },
    log: logField,
    rules: {
      type: 'list',
      item: 'Rule',
      titleKey: 'name',
      label: 'Rules',
      tab: 'Rules',
      section: 'Rules',
      max: 50,
      fields: {
        enabled: ruleSwitch,
        name: { type: 'text', label: 'Name', default: '', maxLength: 60, optional: true },
        channels: { type: 'channels', label: 'Channels', help: 'Their threads are included.' },
        delay: { type: 'number', half: true, label: 'Delete After', help: 'Use 0 to delete right away. Pinned messages are kept.', default: 0, min: 0, max: 10_000 },
        unit: { type: 'choice', half: true, label: 'Unit', default: 'seconds', options: units },
        ...filters,
      },
    },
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
      if (message.author.id === client.user.id) return;
      if (settings.ignoredRoles.some((id) => member?.roles.cache.has(id))) return;
      const place = (channel.isThread() && channel.parentId) || channel.id;
      if (settings.ignoredChannels.includes(place)) return;
      const waits = settings.rules
        .filter((r) => r.enabled && r.channels.includes(place) && picks(r, message))
        .map((r) => ({ id: r.id, wait: lengthOf(r.delay, r.unit) }))
        .sort((a, b) => a.wait - b.wait);
      if (!waits.length) return;
      const [{ id, wait }] = waits;
      const who = member ?? { id: message.author.id, displayName: message.author.displayName };
      if (!wait) {
        await erase(guild, channel.id, [message.id]);
        return log(store, guild, 'autodelete', { title: 'Message Deleted', who, channelId: channel.id, text: recordOf(message) }, settings.log);
      }
      doomed(store).add(guild.id, channel.id, Date.now() + wait, { id: message.id, ruleId: id, userId: who.id, userName: who.displayName, text: recordOf(message) });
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
