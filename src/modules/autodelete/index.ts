import { GatewayIntentBits } from 'discord.js';
import { log, logField } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { erase, filters, lacking, picks, recordOf, ruleSwitch } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';

const NEEDED = ['ViewChannel', 'ReadMessageHistory', 'ManageMessages'] as const;

export default defineModule({
  id: 'autodelete',
  name: 'Auto Delete',
  description: 'Deletes new messages in the channels you pick.',
  intents: [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  permissions: [...NEEDED],
  // Rules once had a delay, and messages waited here for it.
  tables: 'DROP TABLE IF EXISTS doomed_message; DROP TABLE IF EXISTS doomed; DROP TABLE IF EXISTS waiting_message',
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
        ...filters,
      },
    },
  },
  /** A rule that used to wait would now delete at once, perhaps everything. It's off until someone has looked at it. */
  upgrade: (saved) => ({
    ...saved,
    rules: ((saved.rules ?? []) as Settings[]).map(({ delay, unit: _unit, ...rule }) => (delay ? { ...rule, enabled: false } : rule)),
  }),
  check({ rules }) {
    rules.forEach(({ channels }, i) => {
      if (!channels.length) throw new FormError(`Rule ${i + 1}: Pick at least one channel.`);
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
      const rule = settings.rules.find((r) => r.enabled && r.channels.includes(place) && picks(r, message));
      if (!rule) return;
      await erase(guild, channel.id, [message.id]);
      const who = member ?? { id: message.author.id, displayName: message.author.displayName };
      log(store, guild, 'autodelete', { title: 'Message Deleted', action: rule.name, who, channelId: channel.id, text: recordOf(message) }, settings.log);
    },
  },
});
