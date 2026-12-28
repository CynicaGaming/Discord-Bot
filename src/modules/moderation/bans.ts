import type { Client } from 'discord.js';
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

/** Lifts bans whose time is up. `done` is told about each one. Also while the module is off: someone was promised this. */
export async function liftBans(client: Client<true>, store: Store, done: (guildId: string, userId: string) => Promise<void>, now = Date.now()) {
  for (const { guildId, userId } of bans(store).due(now)) {
    const guild = client.guilds.cache.get(guildId);
    // During an outage the server is hidden for a while. Try again later.
    if (guild && !guild.available) continue;
    try {
      await guild?.bans.remove(userId, 'The ban was temporary');
      bans(store).set(guildId, userId, null);
      if (guild) await done(guildId, userId);
    } catch (error: any) {
      // Unbanned already, or the bot isn't allowed to anymore. Trying again every few seconds wouldn't change that.
      bans(store).set(guildId, userId, null);
      if (error?.code !== 10026) throw error;
    }
  }
}
