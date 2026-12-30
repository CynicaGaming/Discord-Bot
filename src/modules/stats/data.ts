import type { Store } from '../../core/store.ts';
import { DAY } from '../../core/time.ts';

/**
 * Days are those of the server's time zone, such as 2026-12-29. Channels and members are counted apart: who writes where isn't kept.
 * kind: channel or member. voice: in minutes.
 */
export const tables = `
  CREATE TABLE IF NOT EXISTS stat_use (
    guild_id TEXT NOT NULL,
    kind     TEXT NOT NULL,
    day      TEXT NOT NULL,
    id       TEXT NOT NULL,
    messages INTEGER NOT NULL DEFAULT 0,
    voice    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, kind, day, id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS stat_day (
    guild_id TEXT NOT NULL,
    day      TEXT NOT NULL,
    members  INTEGER,
    joined   INTEGER NOT NULL DEFAULT 0,
    gone     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, day)
  ) WITHOUT ROWID;
  -- Activity roles that the bot gave, so that it takes back no others.
  CREATE TABLE IF NOT EXISTS stat_role (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    role_id  TEXT NOT NULL,
    PRIMARY KEY (guild_id, user_id, role_id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS stat_counter (
    guild_id   TEXT NOT NULL,
    id         TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    PRIMARY KEY (guild_id, id)
  ) WITHOUT ROWID`;

export type Kind = 'channel' | 'member';
export type Measure = 'messages' | 'voice';
export type Use = { id: string; messages: number; voice: number };
export type Day = { day: string; messages: number; voice: number; members: number; joined: number; gone: number };

/** The last days up to `today`, the oldest first. */
export const daysUntil = (today: string, count: number) => Array.from({ length: count }, (_, i) => new Date(Date.parse(today) - (count - 1 - i) * DAY).toISOString().slice(0, 10));

export const stats = ({ db }: Store) => ({
  /** One more message, or one more minute. */
  add(guildId: string, day: string, what: Measure, channelId: string, userId: string) {
    const add = db.prepare(`INSERT INTO stat_use (guild_id, kind, day, id, ${what}) VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET ${what} = ${what} + 1`);
    add.run(guildId, 'channel', day, channelId);
    add.run(guildId, 'member', day, userId);
  },
  move: (guildId: string, day: string, what: 'joined' | 'gone') =>
    void db.prepare(`INSERT INTO stat_day (guild_id, day, ${what}) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET ${what} = ${what} + 1`).run(guildId, day),
  members: (guildId: string, day: string, count: number) =>
    void db.prepare('INSERT INTO stat_day (guild_id, day, members) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET members = excluded.members WHERE members IS NOT excluded.members').run(guildId, day, count),
  prune(guildId: string, before: string) {
    db.prepare("DELETE FROM stat_use WHERE guild_id = ? AND kind IN ('channel', 'member') AND day < ?").run(guildId, before);
    db.prepare('DELETE FROM stat_day WHERE guild_id = ? AND day < ?').run(guildId, before);
  },

  /** The first day that was counted. */
  since: (guildId: string) => db.prepare('SELECT MIN(day) AS day FROM stat_day WHERE guild_id = ?').get(guildId)!.day as string | null,
  /** Every one of these days, of the server or of a single channel or member. */
  perDay(guildId: string, days: string[], one?: { kind: Kind; id: string }): Day[] {
    const used = new Map(
      (db
        .prepare(`SELECT day, SUM(messages) AS messages, SUM(voice) AS voice FROM stat_use WHERE guild_id = ? AND kind = ? AND day >= ? ${one ? 'AND id = ?' : ''} GROUP BY day`)
        .all(guildId, one?.kind ?? 'channel', days[0], ...(one ? [one.id] : [])) as { day: string; messages: number; voice: number }[]).map((row) => [row.day, row]),
    );
    const whole = new Map((db.prepare('SELECT day, members, joined, gone FROM stat_day WHERE guild_id = ? AND day >= ?').all(guildId, days[0]) as any[]).map((row) => [row.day, row]));
    // A day that the bot missed has as many members as the one before it.
    let members: number = [...whole.values()].find((row) => row.members !== null)?.members ?? 0;
    return days.map((day) => {
      const { messages = 0, voice = 0 } = used.get(day) ?? {};
      const { joined = 0, gone = 0, ...rest } = whole.get(day) ?? {};
      return { day, messages, voice, joined, gone, members: (members = rest.members ?? members) };
    });
  },
  /** Those with the most, and how many places there are. shortcut: adds up every row of these days, keep monthly sums once a server has thousands of members active a day. */
  top: (guildId: string, kind: Kind, by: Measure, from: string) =>
    db
      .prepare(`SELECT id, SUM(messages) AS messages, SUM(voice) AS voice FROM stat_use WHERE guild_id = ? AND kind = ? AND day >= ? GROUP BY id HAVING SUM(${by}) > 0 ORDER BY SUM(${by}) DESC, id`)
      .all(guildId, kind, from) as Use[],
  on: (guildId: string, day: string) => ({
    messages: Number(db.prepare("SELECT SUM(messages) AS n FROM stat_use WHERE guild_id = ? AND kind = 'channel' AND day = ?").get(guildId, day)!.n ?? 0),
    joined: Number(db.prepare('SELECT joined AS n FROM stat_day WHERE guild_id = ? AND day = ?').get(guildId, day)?.n ?? 0),
  }),

  /** What a member did since that day. */
  of: (guildId: string, userId: string, from: string) =>
    db.prepare("SELECT COALESCE(SUM(messages), 0) AS messages, COALESCE(SUM(voice), 0) AS voice FROM stat_use WHERE guild_id = ? AND kind = 'member' AND day >= ? AND id = ?").get(guildId, from, userId) as { messages: number; voice: number },

  givenRoles(guildId: string) {
    const given = new Map<string, Set<string>>();
    for (const { user_id, role_id } of db.prepare('SELECT user_id, role_id FROM stat_role WHERE guild_id = ?').all(guildId) as { user_id: string; role_id: string }[]) {
      given.set(user_id, (given.get(user_id) ?? new Set()).add(role_id));
    }
    return given;
  },
  setGiven: (guildId: string, userId: string, roleId: string) => void db.prepare('INSERT OR IGNORE INTO stat_role VALUES (?, ?, ?)').run(guildId, userId, roleId),
  dropGiven: (guildId: string, userId: string, roleId: string) => void db.prepare('DELETE FROM stat_role WHERE guild_id = ? AND user_id = ? AND role_id = ?').run(guildId, userId, roleId),

  /** Which channel shows which counter. */
  counters: (guildId: string) => new Map((db.prepare('SELECT id, channel_id FROM stat_counter WHERE guild_id = ?').all(guildId) as { id: string; channel_id: string }[]).map((row) => [row.id, row.channel_id])),
  setCounter: (guildId: string, id: string, channelId: string) => void db.prepare('INSERT OR REPLACE INTO stat_counter VALUES (?, ?, ?)').run(guildId, id, channelId),
  dropCounter: (guildId: string, id: string) => void db.prepare('DELETE FROM stat_counter WHERE guild_id = ? AND id = ?').run(guildId, id),
});

/** Minutes as a length of time, such as "12.5 h". */
export const hours = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${(Math.round(minutes / 6) / 10).toLocaleString('en-US')} h`);
