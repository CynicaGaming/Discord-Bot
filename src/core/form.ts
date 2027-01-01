import { randomBytes } from 'node:crypto';
import { ChannelType, type GuildMember, type PermissionsString } from 'discord.js';
import { emojiOf } from './emoji.ts';
import type { AnyModule, Field, Fields } from './module.ts';
import { outranks, roleProblem } from './roles.ts';
import type { ModuleState, Settings, Store, Value } from './store.ts';

/** A problem with what someone did or entered. Its message is shown to them, in Discord below the title. The website shows the message alone. */
export class FormError extends Error {
  readonly title: string;
  constructor(message: string, title = 'Check Your Entry') {
    super(message);
    this.title = title;
  }
}
/** what: such as "roll dice". */
export const denied = (what: string) => new FormError(`Your roles don't let you ${what} in this server. Contact an administrator if that's a mistake.`, 'Permission Required');

const POSTING: PermissionsString[] = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'];
/** A list of ids longer than this isn't something a person picked. */
const MAX_IDS = 1000;
/** What a curve can have: as many points as are still easy to grab, up to the highest level that a reward can have. */
const CURVE = { points: 9, level: 1000, xp: 1_000_000_000 };

type Raw = Record<string, unknown>;

function isVisible({ showIf }: Pick<Field, 'showIf'>, raw: Raw, parent: Raw, fields: Fields): boolean {
  if (!showIf) return true;
  if (Array.isArray(showIf)) return showIf.some((one) => isVisible({ showIf: one }, raw, parent, fields));
  if (typeof showIf === 'string') return (raw[showIf] === true || (typeof raw[showIf] === 'string' && raw[showIf] !== '')) && isVisible(fields[showIf], raw, parent, fields);
  const { is }: { is: unknown[] } = showIf;
  if ('parent' in showIf) return is.includes(parent[showIf.parent]);
  return is.includes(raw[showIf.field]) && isVisible(fields[showIf.field], raw, parent, fields);
}

/** Every role these settings already hand out, lists included. */
const givenRoles = (fields: Fields, settings: Settings): string[] =>
  Object.entries(fields).flatMap(([key, field]) => {
    if (field.type === 'list') return (settings[key] as Settings[]).flatMap((item) => givenRoles(field.fields, item));
    return field.type === 'roles' && field.give ? (settings[key] as string[]) : [];
  });

/**
 * Checks settings sent by the website. Nothing in `input` is trusted.
 * `member` is the admin making the change, `before` what is saved now.
 */
export function readSettings(
  module: AnyModule,
  input: unknown,
  { member, before, store, enabled, isTaken }: {
    member: GuildMember;
    before: ModuleState;
    store: Store;
    enabled: boolean;
    isTaken: (name: string) => boolean;
  },
): Settings {
  const { guild } = member;
  const already = new Set(givenRoles(module.settings, before.settings));
  const checked = readFields(module.settings, input, '', {});
  module.check?.(checked, isTaken, guild);
  return checked;

  /** `where` says which list entry a problem is in, such as "Panel 2: ". */
  function readFields(fields: Fields, input: unknown, where: string, parent: Raw): Settings {
    if (typeof input !== 'object' || input === null) throw new FormError(`${where}Settings are missing.`);
    const raw = input as Raw;
    const settings: Settings = {};
    let tab: string | undefined;
    for (const [key, field] of Object.entries(fields)) {
      tab = field.tab ?? tab;
      // Several tabs may have a field with the same name. A list says where it is by itself.
      const place = !where && tab && tab !== 'General' && field.type !== 'list' ? `${tab}: ` : where;
      settings[key] = readField(field, raw[key], isVisible(field, raw, parent, fields), place, raw);
    }
    return settings;
  }

  function readField(field: Field, value: unknown, visible: boolean, where: string, raw: Raw): Value {
    const invalid = (rule: string) => new FormError(`${where}${field.label} ${rule}.`);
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
        if (field.embed && value === '') return '';
        if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw invalid('must be a color like #1f3a47');
        return value.toLowerCase();
      case 'emoji': {
        const emoji = typeof value === 'string' && value ? emojiOf(guild, value) : value;
        if (typeof emoji !== 'string') throw invalid('must be an emoji this server can use');
        return emoji;
      }
      case 'choice':
        if (!field.options.some((o) => o.value === value)) throw invalid('must be one of the choices');
        return value as string;
      case 'curve': {
        const isPoint = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every(Number.isInteger) && p[0] >= 1 && p[0] <= CURVE.level && p[1] >= 1 && p[1] <= CURVE.xp;
        if (!Array.isArray(value) || value.length > CURVE.points || !value.every(isPoint)) throw invalid(`can have at most ${CURVE.points} points, each with a level up to ${CURVE.level} and its XP`);
        if (value.length && (value.length < 2 || value[0][0] !== 1 || value.some(([level], i) => i > 0 && level <= value[i - 1][0]))) throw invalid('must start at level 1 and go up');
        return value;
      }
      case 'button':
        return null;
      case 'image':
        if (value !== null && (typeof value !== 'string' || !store.image(guild.id, value))) {
          throw invalid('is no longer available. Upload it again');
        }
        return value;
      case 'channel': {
        const channel = typeof value === 'string' ? guild.channels.cache.get(value) : undefined;
        const fits = field.category ? channel?.type === ChannelType.GuildCategory : channel?.isTextBased();
        if (!channel || !fits) {
          if (enabled && visible && !field.optional) throw invalid('must be selected before turning this on');
          return null;
        }
        const needed: PermissionsString[] = field.category ? ['ViewChannel', 'ManageChannels'] : POSTING;
        const missing = channel.permissionsFor(guild.members.me!)!.missing(needed);
        if (enabled && visible && missing.length) {
          throw new FormError(
            `${where}The bot can't ${field.category ? 'create channels in' : 'post in #'}${field.category ? ' ' : ''}${channel.name}. It's missing: ${spaced(missing)}.`,
          );
        }
        return channel.id;
      }
      case 'members':
      case 'channels': {
        if (!Array.isArray(value) || value.length > MAX_IDS) throw invalid('must be a list');
        // Members may have left, and stay on the list. A deleted channel is dropped.
        const isKnown = (id: unknown) => (field.type === 'channels' ? guild.channels.cache.has(id as string) : /^\d{1,20}$/.test(id as string));
        const kept = [...new Set(value)].filter((id) => typeof id === 'string' && isKnown(id));
        if (field.type === 'channels' && field.narrows && value.length && !kept.length) {
          throw new FormError(`${where}The selected channels no longer exist. Select another, or remove this entry.`);
        }
        return kept;
      }
      case 'roles': {
        if (!Array.isArray(value)) throw invalid('must be a list');
        return [...new Set(value)].filter((id) => {
          const role = guild.roles.cache.get(id);
          if (!role || role.id === guild.id) return false;
          // A role picked earlier may stay even if this admin couldn't pick it.
          if (!field.give || already.has(id)) return true;
          const problem = roleProblem(role) ?? (outranks(member, role) ? null : 'Above Your Role');
          if (problem) throw new FormError(`${where}${role.name} can't be assigned: ${problem}.`);
          return true;
        });
      }
      case 'list': {
        if (!Array.isArray(value)) throw invalid('must be a list');
        if (value.length > field.max) throw invalid(`can have at most ${field.max} entries`);
        const ids = new Set<string>();
        return value.map((entry, index) => {
          const settings = readFields(field.fields, entry, `${where}${field.item} ${index + 1}: `, raw);
          // Kept when it's one of ours, so buttons already posted keep working.
          const known = typeof entry.id === 'string' && /^[0-9a-f]{12}$/.test(entry.id) && !ids.has(entry.id);
          const id: string = known ? entry.id : randomBytes(6).toString('hex');
          ids.add(id);
          return { ...settings, id };
        });
      }
    }
  }
}

/** "ManageRoles" to "Manage Roles". */
export const spaced = (permissions: string[]) => permissions.map((p) => p.replace(/(?<=[a-z])(?=[A-Z])/g, ' ')).join(', ');
