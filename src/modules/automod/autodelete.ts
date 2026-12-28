// Auto Delete was a module of its own. Its rules are message rules now.
import type { Settings } from '../../core/store.ts';

/** Puts what Auto Delete had saved next to Auto Mod's settings, once. */
export const tables = `
  DROP TABLE IF EXISTS doomed;
  DROP TABLE IF EXISTS doomed_message;
  DROP TABLE IF EXISTS waiting_message;
  BEGIN;
  INSERT OR IGNORE INTO module_state
    SELECT guild_id, 'automod', 0, '{}' FROM module_state WHERE module_id = 'autodelete' AND json_array_length(settings, '$.rules') > 0;
  UPDATE module_state AS mod SET
    enabled = max(mod.enabled, old.enabled),
    settings = json_set(mod.settings, '$.autoDelete', json_object('on', old.enabled, 'modWasOn', mod.enabled, 'settings', json(old.settings)))
    FROM module_state AS old
    WHERE mod.module_id = 'automod' AND old.module_id = 'autodelete' AND old.guild_id = mod.guild_id AND json_array_length(old.settings, '$.rules') > 0;
  DELETE FROM module_state WHERE module_id = 'autodelete';
  UPDATE log_entry SET module_id = 'automod' WHERE module_id = 'autodelete';
  COMMIT`;

const off = (rules: Settings[] = []) => rules.map((rule) => ({ ...rule, enabled: false }));

/** Turns those into message rules. A rule that would delete more than it did is off until someone has looked at it. */
export function upgrade({ autoDelete, ...saved }: Settings): Settings {
  if (!autoDelete) return saved;
  const { on, modWasOn, settings: old } = autoDelete as any;
  // Auto Mod is on now for the rules that move in. Its own were not in use, and stay that way.
  const takesOver = on && !modWasOn;
  const mine: any = takesOver ? { ...saved, rules: off(saved.rules as Settings[]), joinRules: off(saved.joinRules as Settings[]) } : saved;
  const spared: string[] = old.ignoredRoles ?? [];
  const ignoredRoles: string[] = [...new Set([...(mine.ignoredRoles ?? []), ...(takesOver ? spared : [])])];

  const moved = old.rules.flatMap((rule: any, i: number) => {
    const { filters = [], matchAll } = rule;
    const channels = (rule.channels ?? []).filter((id: string) => !old.ignoredChannels?.includes(id));
    const isSame = (filters.length < 2 || matchAll === 'any') && channels.length && spared.every((id) => ignoredRoles.includes(id)) && !rule.delay;
    // Any of several filters: a rule for each. All of them: only the first fits in a rule.
    const kinds = !filters.length ? [{ kind: 'any' }] : matchAll === 'any' ? filters : filters.slice(0, 1);
    return kinds.map((kind: any, n: number) => ({
      ...kind,
      id: n ? `${rule.id}-${n}` : rule.id,
      name: rule.name || `Auto Delete ${i + 1}`,
      // None would mean every channel.
      channels: channels.length ? channels : rule.channels,
      // Sent By A Bot can't be reversed here.
      enabled: !!on && rule.enabled !== false && !!isSame && !(kind.kind === 'bots' && kind.not),
    }));
  });
  return { ...mine, ignoredRoles, log: mine.log ?? old.log ?? null, rules: [...(mine.rules ?? []), ...moved] };
}
