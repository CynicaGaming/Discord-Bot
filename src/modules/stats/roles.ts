// Roles for members who are active, or who aren't.
import type { Guild } from 'discord.js';
import { log, logFailure } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import { givable } from '../../core/roles.ts';
import { DAY } from '../../core/time.ts';
import { dayIn, zoneOf } from '../../core/zone.ts';
import { daysUntil, stats } from './data.ts';
import type { settings } from './settings.ts';

type Desk = Context<typeof settings>;
const running = new Set<string>();

/** Gives and takes the roles of every rule. Only takes back what it gave, so a role someone got in another way is safe. */
export async function syncActivityRoles({ settings, store }: Desk, guild: Guild, now = Date.now()) {
  const data = stats(store);
  const given = data.givenRoles(guild.id);
  if ((!settings.activity.length && !given.size) || running.has(guild.id)) return;
  running.add(guild.id);
  try {
    const members = await guild.members.fetch();
    const today = dayIn(zoneOf(store, guild.id), now);
    const since = data.since(guild.id);
    const rules = settings.activity.map((rule) => {
      const from = daysUntil(today, rule.days)[0];
      const used = new Map(data.top(guild.id, 'member', 'messages', from).concat(data.top(guild.id, 'member', 'voice', from)).map((use) => [use.id, use]));
      // Before that much was counted, everyone would pass for inactive.
      return { ...rule, used, isReady: rule.kind === 'active' || (!!since && since <= from), start: now - rule.days * DAY };
    });
    let [added, removed] = [0, 0];
    for (const member of members.values()) {
      if (member.user.bot || member.pending) continue;
      const isExempt = settings.activityIgnored.some((id) => member.roles.cache.has(id));
      const earned = rules.filter(({ kind, used, isReady, start, messages, voice }) => {
        if (isExempt || !isReady) return false;
        const { messages: sent = 0, voice: minutes = 0 } = used.get(member.id) ?? {};
        const isActive = (!!messages && sent >= messages) || (!!voice && minutes >= voice * 60);
        return kind === 'active' ? isActive : !isActive && (member.joinedTimestamp ?? now) < start;
      });
      const wanted = new Set(givable(guild, new Set(earned.flatMap((rule) => rule.roles))));
      const mine = given.get(member.id) ?? new Set<string>();
      const add = [...wanted].filter((id) => !member.roles.cache.has(id));
      const gone = [...mine].filter((id) => !wanted.has(id));
      const remove = givable(guild, gone).filter((id) => member.roles.cache.has(id));
      try {
        if (add.length) await member.roles.add(add, 'Activity');
        for (const id of add) data.setGiven(guild.id, member.id, id);
        if (remove.length) await member.roles.remove(remove, 'Activity');
        for (const id of gone) data.dropGiven(guild.id, member.id, id);
        added += add.length;
        removed += remove.length;
      } catch (error) {
        logFailure(store, guild, 'stats', error, { who: member });
      }
    }
    if (added || removed) log(store, guild, 'stats', { title: 'Activity Roles Updated', quiet: true, action: [added && `${added} given`, removed && `${removed} removed`].filter(Boolean).join(', ') });
  } finally {
    running.delete(guild.id);
  }
}
