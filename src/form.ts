import type { GuildMember } from 'discord.js';
import type { AnyModule, Field } from './module.ts';
import { outranks, roleProblem } from './roles.ts';
import type { ModuleState, Store, Value } from './store.ts';

/** A problem with what someone entered. Its message is shown to them. */
export class FormError extends Error {}

/**
 * Checks settings sent by the website. Nothing in `input` is trusted.
 * `member` is the admin making the change, `before` what is saved now.
 */
export function readSettings(
  module: AnyModule,
  input: unknown,
  { member, before, store, enabled }: { member: GuildMember; before: ModuleState; store: Store; enabled: boolean },
): ModuleState['settings'] {
  if (typeof input !== 'object' || input === null) throw new FormError('Settings are missing.');
  const raw = input as Record<string, unknown>;
  const settings: ModuleState['settings'] = {};
  for (const [key, field] of Object.entries<Field>(module.settings)) {
    const visible = !field.showIf || raw[field.showIf] === true;
    settings[key] = readField(key, field, raw[key], visible);
  }
  return settings;

  function readField(key: string, field: Field, value: unknown, visible: boolean): Value {
    const invalid = (rule: string) => new FormError(`${field.label} ${rule}.`);
    const { guild } = member;
    switch (field.type) {
      case 'text': {
        if (typeof value !== 'string') throw invalid('must be text');
        const text = value.trim();
        if (text.length > field.maxLength) throw invalid(`can have at most ${field.maxLength} characters`);
        if (!text && visible && !field.optional) throw invalid("can't be empty");
        return text;
      }
      case 'number':
        if (!Number.isInteger(value) || (value as number) < field.min || (value as number) > field.max) {
          throw invalid(`must be a whole number from ${field.min} to ${field.max}`);
        }
        return value as number;
      case 'toggle':
        if (typeof value !== 'boolean') throw invalid('must be on or off');
        return value;
      case 'color':
        if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw invalid('must be a color like #1f3a47');
        return value.toLowerCase();
      case 'image':
        if (value !== null && (typeof value !== 'string' || !store.image(guild.id, value))) {
          throw invalid('is no longer available, upload it again');
        }
        return value;
      case 'channel': {
        const channel = typeof value === 'string' ? guild.channels.cache.get(value) : undefined;
        if (!channel?.isTextBased()) {
          if (enabled && visible && !field.optional) throw invalid('must be picked before this can be on');
          return null;
        }
        const missing = channel.permissionsFor(guild.members.me!).missing(module.permissions ?? ['ViewChannel', 'SendMessages']);
        if (enabled && visible && missing.length) {
          throw new FormError(`The bot can't post in #${channel.name}. It's missing: ${spaced(missing)}.`);
        }
        return channel.id;
      }
      case 'roles': {
        if (!Array.isArray(value)) throw invalid('must be a list');
        const saved = before.settings[key] as string[];
        return [...new Set(value)].filter((id) => {
          const role = guild.roles.cache.get(id);
          // A role picked earlier may stay even if this admin couldn't pick it. A deleted one is dropped.
          if (!role || saved.includes(id)) return !!role;
          const problem = roleProblem(role) ?? (outranks(member, role) ? null : 'Above Your Role');
          if (problem) throw new FormError(`${role.name} can't be given out: ${problem}.`);
          return role.id !== guild.id;
        });
      }
    }
  }
}

/** "ManageRoles" to "Manage Roles". */
export const spaced = (permissions: string[]) => permissions.map((p) => p.replace(/(?<=[a-z])(?=[A-Z])/g, ' ')).join(', ');
