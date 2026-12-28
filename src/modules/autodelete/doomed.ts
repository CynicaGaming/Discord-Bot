import type { Store } from '../../core/store.ts';

/** Messages waiting to be deleted, so a restart doesn't forget them. */
export const tables = `
  -- The first version didn't know which rule a message was for.
  DROP TABLE IF EXISTS doomed_message;
  CREATE TABLE IF NOT EXISTS doomed (
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    rule_id    TEXT NOT NULL,
    due        INTEGER NOT NULL,
    PRIMARY KEY (channel_id, message_id)
  );
  CREATE INDEX IF NOT EXISTS doomed_by_due ON doomed (due)`;

export const doomed = ({ db }: Store) => ({
  add: (guildId: string, ruleId: string, channelId: string, messageId: string, due: number) =>
    void db.prepare('INSERT OR REPLACE INTO doomed VALUES (?, ?, ?, ?, ?)').run(channelId, messageId, guildId, ruleId, due),
  has: (channelId: string) => !!db.prepare('SELECT 1 FROM doomed WHERE channel_id = ? LIMIT 1').get(channelId),
  remove(channelId: string, ids: string[]) {
    const remove = db.prepare('DELETE FROM doomed WHERE channel_id = ? AND message_id = ?');
    for (const id of ids) remove.run(channelId, id);
  },
  /** The next 100 of each channel. */
  due(now: number) {
    const channels = db.prepare('SELECT DISTINCT guild_id AS guildId, channel_id AS channelId FROM doomed WHERE due <= ?').all(now) as { guildId: string; channelId: string }[];
    const messages = db.prepare('SELECT message_id AS id, rule_id AS ruleId FROM doomed WHERE channel_id = ? AND due <= ? ORDER BY due LIMIT 100');
    return channels.map((c) => ({ ...c, messages: messages.all(c.channelId, now) as { id: string; ruleId: string }[] }));
  },
});
