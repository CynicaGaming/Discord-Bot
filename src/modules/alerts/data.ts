import type { Store } from '../../core/store.ts';

export const tables = `
  -- What was seen on an account, once per server. An empty item says when the server's first alert for it was added.
  CREATE TABLE IF NOT EXISTS alert_item (
    guild_id TEXT NOT NULL,
    site     TEXT NOT NULL,
    account  TEXT NOT NULL,
    item     TEXT NOT NULL,
    at       INTEGER NOT NULL,
    -- When it was last seen live. 0 for what isn't, or no longer.
    live_at  INTEGER NOT NULL DEFAULT 0,
    -- The alerts that were posted for a stream that is on: [[channel, message]].
    posts    TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (guild_id, site, account, item)
  ) WITHOUT ROWID`;

export interface Seen {
  item: string;
  at: number;
  live_at: number;
  posts: string;
}

/** Whose account on which website, for which server. */
export type Place = [guildId: string, site: string, account: string];

const WHERE = 'WHERE guild_id = ? AND site = ? AND account = ?';

export const seen = ({ db }: Store) => ({
  /** Starts with accounts that are new, and forgets those without an alert. One that is added again starts over. */
  follow(site: string, places: Place[], now: number) {
    const list = JSON.stringify(places.map(([guildId, , account]) => `${guildId} ${account}`));
    db.prepare("DELETE FROM alert_item WHERE site = ? AND guild_id || ' ' || account NOT IN (SELECT value FROM json_each(?))").run(site, list);
    db.prepare("DELETE FROM alert_item WHERE site = ? AND item <> '' AND MAX(at, live_at) < ?").run(site, now - 2 * 86_400_000);
    const add = db.prepare("INSERT OR IGNORE INTO alert_item (guild_id, site, account, item, at) VALUES (?, ?, ?, '', ?)");
    for (const place of places) add.run(...place, now);
  },
  of: (place: Place) => db.prepare(`SELECT item, at, live_at, posts FROM alert_item ${WHERE}`).all(...place) as unknown as Seen[],
  add: (place: Place, item: string, now: number, isLive: boolean) =>
    db.prepare('INSERT INTO alert_item (guild_id, site, account, item, at, live_at) VALUES (?, ?, ?, ?, ?, ?)').run(...place, item, now, isLive ? now : 0),
  /** Still live, perhaps under another number after a break. */
  goesOn: (place: Place, item: string, as: string, now: number) => db.prepare(`UPDATE alert_item SET item = ?, live_at = ? ${WHERE} AND item = ?`).run(as, now, ...place, item),
  posted: (place: Place, item: string, posts: [string, string][]) => db.prepare(`UPDATE alert_item SET posts = ? ${WHERE} AND item = ?`).run(JSON.stringify(posts), ...place, item),
  ended: (place: Place, item: string) => db.prepare(`UPDATE alert_item SET live_at = 0, posts = '[]' ${WHERE} AND item = ?`).run(...place, item),
});
