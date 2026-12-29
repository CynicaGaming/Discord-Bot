import type { Store } from '../../core/store.ts';

/** post_id: empty once an administrator deleted the post, so that it isn't posted again. needed: what it took when it was posted. */
export const tables = `
  CREATE TABLE IF NOT EXISTS star_post (
    message_id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    post_id    TEXT,
    needed     INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS star_post_post ON star_post (post_id)`;

/** channelId: the starboard it is in. */
export type Post = { channelId: string; postId: string | null; needed: number };

export const posts = ({ db }: Store) => ({
  get: (messageId: string) => db.prepare('SELECT channel_id AS channelId, post_id AS postId, needed FROM star_post WHERE message_id = ?').get(messageId) as Post | undefined,
  add: (messageId: string, { channelId, postId, needed }: Post) => void db.prepare('INSERT OR REPLACE INTO star_post VALUES (?, ?, ?, ?)').run(messageId, channelId, postId, needed),
  forget: (messageId: string) => void db.prepare('DELETE FROM star_post WHERE message_id = ?').run(messageId),
  isPost: (postId: string) => !!db.prepare('SELECT 1 FROM star_post WHERE post_id = ?').get(postId),
  dismiss: (postId: string) => void db.prepare('UPDATE star_post SET post_id = NULL WHERE post_id = ?').run(postId),
});
