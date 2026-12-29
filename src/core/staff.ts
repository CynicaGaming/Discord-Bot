import type { DatabaseSync } from 'node:sqlite';
import { PermissionFlagsBits, type GuildMember } from 'discord.js';
import type { AnyModule, Fields } from './module.ts';
import type { Store } from './store.ts';

/** Who helps run the server, for every module that needs to know. Part of the dashboard's settings. */
export const staffSettings = {
  staff: {
    type: 'roles',
    label: 'Administrator Roles',
    section: 'Administrators',
    help: "They can see and answer tickets, decide on suggestions, edit and delete quotes, and manage every temporary channel. Anyone with Discord's Administrator permission always can. This doesn't let them use this website.",
  },
} as const satisfies Fields;

/** The dashboard's settings, as far as they are about staff. */
const keeper = { id: 'dashboard', settings: staffSettings } as unknown as AnyModule;

export const staffOf = (store: Store, guildId: string) => store.get(guildId, keeper).settings.staff as string[];

export const isStaff = (store: Store, member: GuildMember) =>
  member.permissions.has(PermissionFlagsBits.Administrator) || staffOf(store, member.guild.id).some((id) => member.roles.cache.has(id));

/**
 * Staff roles used to be picked in each of these modules. Moves them, once. Where tickets are in use, those of Tickets
 * count, even if there are none: anyone added to them could suddenly read private tickets.
 */
export function moveStaff(db: DatabaseSync) {
  const where = "module_id IN ('tickets', 'tempvoice', 'suggestions') AND json_type(settings, '$.staff') IS NOT NULL";
  const rows = db.prepare(`SELECT guild_id, module_id, settings FROM module_state WHERE ${where}`).all() as { guild_id: string; module_id: string; settings: string }[];
  for (const [guildId, own] of Map.groupBy(rows, (row) => row.guild_id)) {
    const [tickets, ...others] = ['tickets', 'tempvoice', 'suggestions'].map((id) => JSON.parse(own.find((row) => row.module_id === id)?.settings ?? '{}'));
    const staff: string[] = tickets.staff?.length || tickets.panels?.length ? (tickets.staff ?? []) : [...new Set<string>(others.flatMap((settings) => settings.staff ?? []))];
    db.prepare(
      `INSERT INTO module_state VALUES (?1, 'dashboard', 1, json_object('staff', json(?2)))
      ON CONFLICT DO UPDATE SET settings = json_set(settings, '$.staff', json(?2)) WHERE json_type(settings, '$.staff') IS NULL`,
    ).run(guildId, JSON.stringify(staff));
  }
  db.exec(`UPDATE module_state SET settings = json_remove(settings, '$.staff') WHERE ${where}`);
}
