import { GatewayIntentBits, type Guild, type Message } from 'discord.js';
import { log, logFailure } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { erase, filters, lacking, lengthOf, LENGTHS, picks, ruleSwitch, units } from '../../core/messages.ts';
import { defineModule, type Context, type Fields } from '../../core/module.ts';
import { states, tables, type State } from './data.ts';

const settings = {
  rules: {
    type: 'list',
    item: 'Rule',
    titleKey: 'name',
    label: 'Rules',
    help: 'Each one deletes old messages in the channels you pick.',
    section: 'Rules',
    max: 50,
    fields: {
      enabled: ruleSwitch,
      name: { type: 'text', label: 'Name', help: 'To recognize the rule here and in the logs.', default: '', maxLength: 60, optional: true },
      channels: { type: 'channels', label: 'Channels', help: 'Where messages are deleted.' },
      when: {
        type: 'choice',
        label: 'When',
        help: 'Counting starts when you save, so nothing is purged right away.',
        default: 'interval',
        options: [
          { value: 'interval', label: 'On an Interval' },
          { value: 'count', label: 'After a Number of New Messages' },
          { value: 'quiet', label: 'When the Channel Goes Quiet' },
        ],
      },
      every: { type: 'number', half: true, label: 'Time', help: 'How often to purge, or how long nobody has posted.', default: 24, min: 1, max: 10_000, showIf: { field: 'when', is: ['interval', 'quiet'] } },
      unit: { type: 'choice', half: true, label: 'Unit', help: 'What the number next to it counts.', default: 'hours', options: units.slice(1), showIf: { field: 'when', is: ['interval', 'quiet'] } },
      count: { type: 'number', label: 'New Messages', help: 'How many new messages it takes.', default: 100, min: 1, max: 5000, showIf: { field: 'when', is: ['count'] } },
      keep: { type: 'number', label: 'Keep the Newest', help: 'This many of the latest messages always stay.', unit: 'messages', default: 0, min: 0, max: 1000 },
      keepPins: { type: 'toggle', label: 'Keep Pinned Messages', help: 'Pinned messages are never deleted.', default: true },
      ...filters,
    },
  },
} as const satisfies Fields;

type Desk = Context<typeof settings>;
export type Rule = Desk['settings']['rules'][number];

const basisOf = ({ when, every, unit, count }: Rule) => (when === 'count' ? `count ${count}` : `${when} ${every} ${unit}`);

export function isDue(rule: Rule, state: State, now: number) {
  if (rule.when === 'count') return state.messages >= rule.count;
  const time = lengthOf(rule.every, rule.unit);
  return rule.when === 'quiet' ? state.messages > 0 && now - state.last_message >= time : now - state.since >= time;
}

const MAX_MESSAGES = 5000;
/** Discord only lets a bot delete these one at a time, so a purge doesn't try to do thousands. The next one goes on. */
const MAX_OLD = 500;

/** Returns how many messages it deleted. */
export async function purge(guild: Guild, channelId: string, rule: Rule) {
  const channel = guild.channels.cache.get(channelId);
  if (!channel?.isTextBased()) return 0;
  const found: Message<true>[] = [];
  let before: string | undefined;
  for (let seen = 0; seen < MAX_MESSAGES; seen += 100) {
    const page = await channel.messages.fetch({ limit: 100, cache: false, ...(before && { before }) });
    found.push(...page.values());
    before = page.lastKey();
    if (page.size < 100) break;
  }
  const now = Date.now();
  let old = 0;
  // The newest come first.
  const doomed = found
    .slice(rule.keep)
    .filter((m) => !(rule.keepPins && m.pinned) && picks(rule, m))
    .filter((m) => now - m.createdTimestamp < 13 * LENGTHS.days || ++old <= MAX_OLD);
  await erase(guild, channelId, doomed.map((m) => m.id));
  return doomed.length;
}

/** Channels being purged. A big one takes minutes, and must not hold up the rest of the bot. */
const busy = new Set<string>();

export function look(guild: Guild, { settings, store }: Desk, now = Date.now()) {
  const data = states(store);
  const started: Promise<void>[] = [];
  for (const rule of settings.rules) {
    if (!rule.enabled) continue;
    for (const channelId of rule.channels) {
      const state = data.get(guild.id, rule.id, channelId);
      const basis = basisOf(rule);
      if (state?.basis === basis && (!isDue(rule, state, now) || busy.has(channelId))) continue;
      data.start(guild.id, rule.id, channelId, basis, now);
      if (state?.basis !== basis) continue;
      busy.add(channelId);
      started.push(
        purge(guild, channelId, rule)
          .then((count) => {
            const action = `${count} ${count === 1 ? 'message' : 'messages'}${rule.name && `, by ${rule.name}`}`;
            if (count) log(store, guild, 'autopurge', { title: 'Channel Purged', action, channelId });
          })
          .catch((error) => logFailure(store, guild, 'autopurge', error, { channelId }))
          .finally(() => busy.delete(channelId)),
      );
    }
  }
  return Promise.all(started);
}

const NEEDED = ['ViewChannel', 'ReadMessageHistory', 'ManageMessages'] as const;

const module = defineModule({
  id: 'autopurge',
  name: 'Auto Purge',
  description: "Empties channels on a schedule or when they fill up. Purged messages can't be brought back.",
  look: {
    hue: 55,
    icon: ['m16 22-1-4', 'M19 14a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2h-3a1 1 0 0 1-1-1V4a2 2 0 0 0-4 0v5a1 1 0 0 1-1 1H6a2 2 0 0 0-2 2v1a1 1 0 0 0 1 1', 'M19 14H5l-1.973 6.767A1 1 0 0 0 4 22h16a1 1 0 0 0 .973-1.233z', 'm8 22 1-4'],
    sample: { embed: { title: 'Channel Purged', description: '214 messages, by Clean Up Every Night', color: 0x5b7b88 } },
  },
  intents: [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  permissions: [...NEEDED],
  tables,
  settings,
  check({ rules }) {
    rules.forEach(({ channels, when, every, unit }, i) => {
      if (!channels.length) throw new FormError(`Rule ${i + 1}: Pick at least one channel.`);
      if (when !== 'count' && lengthOf(every, unit) > 365 * LENGTHS.days) throw new FormError(`Rule ${i + 1}: Time can be at most 365 days.`);
    });
  },
  async saved({ settings, store, enabled }, guild) {
    // Turned off, the clocks stop. Otherwise turning it on again months later would purge everything at once.
    if (!enabled) return void states(store).forget(guild.id);
    for (const rule of settings.rules) if (!rule.enabled) states(store).forget(guild.id, rule.id);
    void look(guild, { settings, store });
    return lacking(guild, [...NEEDED]);
  },
  events: {
    async messageCreate({ store }, message) {
      if (message.guild) states(store).count(message.guild.id, message.channelId, Date.now());
    },
  },
  async tick(client, store) {
    for (const guild of client.guilds.cache.values()) {
      if (!guild.available) continue;
      const { enabled, settings } = store.get(guild.id, module);
      if (enabled) void look(guild, { settings: settings as unknown as Desk['settings'], store });
    }
  },
});

export default module;
