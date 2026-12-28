import type { Store } from '../../core/store.ts';

/** Messages waiting to be deleted, so a restart doesn't forget them. */
export const tables = `
  CREATE TABLE IF NOT EXISTS doomed_message (
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    due        INTEGER NOT NULL,
    PRIMARY KEY (channel_id, message_id)
  );
  CREATE INDEX IF NOT EXISTS doomed_due ON doomed_message (due)`;

export const doomed = ({ db }: Store) => ({
  add: (guildId: string, channelId: string, messageId: string, due: number) =>
    void db.prepare('INSERT OR REPLACE INTO doomed_message VALUES (?, ?, ?, ?)').run(channelId, messageId, guildId, due),
  has: (channelId: string) => !!db.prepare('SELECT 1 FROM doomed_message WHERE channel_id = ? LIMIT 1').get(channelId),
  remove(channelId: string, ids: string[]) {
    const remove = db.prepare('DELETE FROM doomed_message WHERE channel_id = ? AND message_id = ?');
    for (const id of ids) remove.run(channelId, id);
  },
  /** The next 100 of each channel. */
  due(now: number) {
    const channels = db.prepare('SELECT DISTINCT guild_id AS guildId, channel_id AS channelId FROM doomed_message WHERE due <= ?').all(now) as { guildId: string; channelId: string }[];
    const messages = db.prepare('SELECT message_id AS id FROM doomed_message WHERE channel_id = ? AND due <= ? ORDER BY due LIMIT 100');
    return channels.map((c) => ({ ...c, ids: messages.all(c.channelId, now).map((m) => m.id as string) }));
  },
});
