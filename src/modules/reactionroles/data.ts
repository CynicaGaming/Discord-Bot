import type { Store } from '../../core/store.ts';

/** Where each entry lives in Discord. own is 0 for a message that was already there. */
export const tables = `
  CREATE TABLE IF NOT EXISTS role_post (
    guild_id   TEXT NOT NULL,
    post_id    TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    own        INTEGER NOT NULL,
    PRIMARY KEY (guild_id, post_id)
  );
  CREATE INDEX IF NOT EXISTS role_post_message ON role_post (message_id)`;

export type Place = { post_id: string; channel_id: string; message_id: string; own: number };

export const places = ({ db }: Store) => ({
  all: (guildId: string) => db.prepare('SELECT post_id, channel_id, message_id, own FROM role_post WHERE guild_id = ?').all(guildId) as Place[],
  save: (guildId: string, p: Place) => void db.prepare('INSERT OR REPLACE INTO role_post VALUES (?, ?, ?, ?, ?)').run(guildId, p.post_id, p.channel_id, p.message_id, p.own),
  forget: (guildId: string, postId: string) => void db.prepare('DELETE FROM role_post WHERE guild_id = ? AND post_id = ?').run(guildId, postId),
  /** Which entry a message belongs to. */
  postAt: (messageId: string) => db.prepare('SELECT post_id FROM role_post WHERE message_id = ?').get(messageId)?.post_id as string | undefined,
});
