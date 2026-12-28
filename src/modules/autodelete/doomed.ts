import type { Store } from '../../core/store.ts';

/** Messages waiting to be deleted, so a restart doesn't forget them. text is sealed. */
export const tables = `
  CREATE TABLE IF NOT EXISTS waiting_message (
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    rule_id    TEXT NOT NULL,
    due        INTEGER NOT NULL,
    user_id    TEXT,
    user_name  TEXT,
    text       BLOB,
    PRIMARY KEY (channel_id, message_id)
  );
  CREATE INDEX IF NOT EXISTS waiting_by_due ON waiting_message (due);
  -- Brings along those from before there was a text to keep. Made first, so this works whether or not it's there.
  CREATE TABLE IF NOT EXISTS doomed (channel_id TEXT, message_id TEXT, guild_id TEXT, rule_id TEXT, due INTEGER);
  INSERT OR IGNORE INTO waiting_message (channel_id, message_id, guild_id, rule_id, due) SELECT channel_id, message_id, guild_id, rule_id, due FROM doomed;
  DROP TABLE doomed`;

export type Waiting = { id: string; ruleId: string; userId: string | null; userName: string | null; text: string | null };

export const doomed = ({ db, seal }: Store) => ({
  add: (guildId: string, channelId: string, due: number, m: Waiting) =>
    void db.prepare('INSERT OR REPLACE INTO waiting_message VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(channelId, m.id, guildId, m.ruleId, due, m.userId, m.userName, m.text ? seal(m.text) : null),
  has: (channelId: string) => !!db.prepare('SELECT 1 FROM waiting_message WHERE channel_id = ? LIMIT 1').get(channelId),
  remove(channelId: string, ids: string[]) {
    const remove = db.prepare('DELETE FROM waiting_message WHERE channel_id = ? AND message_id = ?');
    for (const id of ids) remove.run(channelId, id);
  },
  /** The next 100 of each channel. */
  due(now: number) {
    const channels = db.prepare('SELECT DISTINCT guild_id AS guildId, channel_id AS channelId FROM waiting_message WHERE due <= ?').all(now) as { guildId: string; channelId: string }[];
    const messages = db.prepare('SELECT message_id AS id, rule_id AS ruleId, user_id AS userId, user_name AS userName, unseal(text) AS text FROM waiting_message WHERE channel_id = ? AND due <= ? ORDER BY due LIMIT 100');
    return channels.map((c) => ({ ...c, messages: messages.all(c.channelId, now) as Waiting[] }));
  },
});
