import type { Store } from '../../core/store.ts';
import type { Access } from './settings.ts';

export const tables = `
  CREATE TABLE IF NOT EXISTS voice_creator (
    guild_id   TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    channel_id TEXT NOT NULL UNIQUE,
    PRIMARY KEY (guild_id, creator_id)
  );
  CREATE TABLE IF NOT EXISTS voice_channel (
    channel_id TEXT PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    owner_id   TEXT NOT NULL,
    panel_id   TEXT,
    number     INTEGER NOT NULL,
    base       TEXT NOT NULL,
    choices    TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS voice_channel_guild ON voice_channel (guild_id);
  CREATE TABLE IF NOT EXISTS voice_memory (
    guild_id   TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    choices    TEXT NOT NULL,
    PRIMARY KEY (guild_id, creator_id, user_id)
  )`;

/** What an owner decided about their channel. Without a name or limit, it still has the one it started with. */
export interface Choices {
  name?: string;
  limit?: number;
  access: Access;
  invited: string[];
  removed: string[];
}

/** Someone's permissions in the creator channel at the time. */
export type Overwrite = { id: string; type: number; allow: string; deny: string };

/** A temporary channel. */
export interface Voice {
  channel_id: string;
  guild_id: string;
  /** The entry in the settings it was made with. */
  creator_id: string;
  owner_id: string;
  /** The message with the controls. */
  panel_id: string | null;
  number: number;
  /** The permissions it started with. */
  base: Overwrite[];
  choices: Choices;
  created_at: number;
}

const read = (row: any): Voice | undefined => row && { ...row, base: JSON.parse(row.base), choices: JSON.parse(row.choices) };

export const voices = ({ db }: Store) => {
  const run = (sql: string, ...values: (string | number)[]) => void db.prepare(sql).run(...values);
  const data = {
    /** The creator channels the bot made in a server. */
    creators: (guildId: string) => db.prepare('SELECT creator_id, channel_id FROM voice_creator WHERE guild_id = ?').all(guildId) as { creator_id: string; channel_id: string }[],
    /** The entry in the settings that a channel belongs to, if it is a creator channel. */
    creatorAt: (channelId: string) => db.prepare('SELECT creator_id FROM voice_creator WHERE channel_id = ?').get(channelId)?.creator_id as string | undefined,
    saveCreator: (guildId: string, id: string, channelId: string) => run('INSERT OR REPLACE INTO voice_creator VALUES (?, ?, ?)', guildId, id, channelId),
    dropCreator: (channelId: string) => run('DELETE FROM voice_creator WHERE channel_id = ?', channelId),

    get: (channelId: string) => read(db.prepare('SELECT * FROM voice_channel WHERE channel_id = ?').get(channelId)),
    all: () => db.prepare('SELECT * FROM voice_channel').all().map((row) => read(row)!),
    inGuild: (guildId: string) => db.prepare('SELECT * FROM voice_channel WHERE guild_id = ? ORDER BY number').all(guildId).map((row) => read(row)!),
    add: (v: Voice) =>
      run(
        'INSERT INTO voice_channel (channel_id, guild_id, creator_id, owner_id, number, base, choices, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        v.channel_id, v.guild_id, v.creator_id, v.owner_id, v.number, JSON.stringify(v.base), JSON.stringify(v.choices), v.created_at,
      ),
    drop: (channelId: string) => run('DELETE FROM voice_channel WHERE channel_id = ?', channelId),
    setPanel: (channelId: string, messageId: string) => run('UPDATE voice_channel SET panel_id = ? WHERE channel_id = ?', messageId, channelId),
    setOwner: (channelId: string, ownerId: string, choices: Choices) => run('UPDATE voice_channel SET owner_id = ?, choices = ? WHERE channel_id = ?', ownerId, JSON.stringify(choices), channelId),
    /** Saves what changed, and only that for the owner's next channel: the rest may be a former owner's. */
    choose(v: Voice, changes: Partial<Choices>, remember: boolean) {
      run('UPDATE voice_channel SET choices = ? WHERE channel_id = ?', JSON.stringify({ ...v.choices, ...changes }), v.channel_id);
      if (!remember) return;
      run('INSERT OR REPLACE INTO voice_memory VALUES (?, ?, ?, ?)', v.guild_id, v.creator_id, v.owner_id, JSON.stringify({ ...data.remembered(v.guild_id, v.creator_id, v.owner_id), ...changes }));
    },
    remembered: (guildId: string, creatorId: string, userId: string): Partial<Choices> =>
      JSON.parse((db.prepare('SELECT choices FROM voice_memory WHERE guild_id = ? AND creator_id = ? AND user_id = ?').get(guildId, creatorId, userId)?.choices as string | undefined) ?? '{}'),
    /** Everything in the server, or only what belongs to one creator channel. */
    forget: (guildId: string, creatorId?: string) =>
      creatorId ? run('DELETE FROM voice_memory WHERE guild_id = ? AND creator_id = ?', guildId, creatorId) : run('DELETE FROM voice_memory WHERE guild_id = ?', guildId),
  };
  return data;
};
