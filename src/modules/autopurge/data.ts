import type { Store } from '../../core/store.ts';

/** What each rule knows about each of its channels. basis is the schedule it was started with. */
export const tables = `
  CREATE TABLE IF NOT EXISTS purge_state (
    guild_id     TEXT NOT NULL,
    rule_id      TEXT NOT NULL,
    channel_id   TEXT NOT NULL,
    basis        TEXT NOT NULL,
    since        INTEGER NOT NULL,
    messages     INTEGER NOT NULL DEFAULT 0,
    last_message INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, rule_id, channel_id)
  )`;

export type State = { basis: string; since: number; messages: number; last_message: number };

export const states = ({ db }: Store) => ({
  get: (guildId: string, ruleId: string, channelId: string) =>
    db.prepare('SELECT basis, since, messages, last_message FROM purge_state WHERE guild_id = ? AND rule_id = ? AND channel_id = ?').get(guildId, ruleId, channelId) as State | undefined,
  /** Starts counting from now. */
  start: (guildId: string, ruleId: string, channelId: string, basis: string, now: number) =>
    void db.prepare('INSERT OR REPLACE INTO purge_state (guild_id, rule_id, channel_id, basis, since) VALUES (?, ?, ?, ?, ?)').run(guildId, ruleId, channelId, basis, now),
  count: (guildId: string, channelId: string, now: number) =>
    void db.prepare('UPDATE purge_state SET messages = messages + 1, last_message = ? WHERE guild_id = ? AND channel_id = ?').run(now, guildId, channelId),
  /** Of one rule, or of all. */
  forget: (guildId: string, ruleId: string | null = null) =>
    void db.prepare('DELETE FROM purge_state WHERE guild_id = ?1 AND (?2 IS NULL OR rule_id = ?2)').run(guildId, ruleId),
});
