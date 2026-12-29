import type { Client } from 'discord.js';
import { logFailure } from '../../core/log.ts';
import type { Store } from '../../core/store.ts';

/** Bans that end by themselves. */
export const tables = `
  CREATE TABLE IF NOT EXISTS temporary_ban (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    until    INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  )`;

export const bans = ({ db }: Store) => ({
  /** null: the ban is for good. */
  set(guildId: string, userId: string, until: number | null) {
    db.prepare('DELETE FROM temporary_ban WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    if (until) db.prepare('INSERT INTO temporary_ban VALUES (?, ?, ?)').run(guildId, userId, until);
  },
  due: (now: number) => db.prepare('SELECT guild_id AS guildId, user_id AS userId FROM temporary_ban WHERE until <= ?').all(now) as { guildId: string; userId: string }[],
});

const UNKNOWN_BAN = 10026;
/** Also: missing access, and missing permissions. */
const FINAL = [UNKNOWN_BAN, 50001, 50013];

/** Lifts bans whose time is up. `done` is told about each one. Also while the module is off: someone was promised this. */
export async function liftBans(client: Client<true>, store: Store, done: (guildId: string, userId: string) => Promise<void>, now = Date.now()) {
  for (const { guildId, userId } of bans(store).due(now)) {
    const guild = client.guilds.cache.get(guildId);
    // During an outage the server is hidden for a while. Try again later.
    if (guild && !guild.available) continue;
    try {
      await guild?.bans.remove(userId, 'The ban was temporary');
    } catch (error: any) {
      if (error?.code !== UNKNOWN_BAN) logFailure(store, guild!, 'moderation', error, { who: userId });
      // Unbanned already, or the bot isn't allowed to anymore. Anything else may pass, so it is tried again.
      if (FINAL.includes(error?.code)) bans(store).set(guildId, userId, null);
      continue;
    }
    bans(store).set(guildId, userId, null);
    if (guild) await done(guildId, userId);
  }
}
