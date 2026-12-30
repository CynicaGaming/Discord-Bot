import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual, type KeyObject } from 'node:crypto';
import type { Store } from '../../core/store.ts';
import { RESERVED, type App } from './settings.ts';

export const tables = `
  -- Signs what the bot says about people. One for all servers.
  CREATE TABLE IF NOT EXISTS sso_key (
    id  INTEGER PRIMARY KEY CHECK (id = 1),
    key BLOB NOT NULL -- Encrypted.
  );
  CREATE TABLE IF NOT EXISTS sso_app (
    guild_id  TEXT NOT NULL,
    app_id    TEXT NOT NULL,
    client_id TEXT NOT NULL UNIQUE,
    secret    BLOB, -- Its hash. The secret itself is shown once.
    PRIMARY KEY (guild_id, app_id)
  );
  -- What members are called in an app from their first login on. A name from Existing Accounts is never in here.
  CREATE TABLE IF NOT EXISTS sso_user (
    guild_id TEXT NOT NULL,
    app_id   TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    username TEXT NOT NULL COLLATE NOCASE,
    host     TEXT NOT NULL, -- Unused.
    PRIMARY KEY (guild_id, app_id, user_id),
    UNIQUE (guild_id, app_id, username)
  );
  -- Who said yes to what, and may be logged in to the app because of it.
  CREATE TABLE IF NOT EXISTS sso_login (
    guild_id TEXT NOT NULL,
    app_id   TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    host     TEXT NOT NULL,
    scope    TEXT NOT NULL,
    PRIMARY KEY (guild_id, app_id, user_id)
  )`;

export const hash = (text: string) => createHash('sha256').update(text).digest();

let known: { store: Store; key: KeyObject; jwk: Record<string, unknown>; kid: string } | undefined;
function keyOf(store: Store) {
  if (known?.store === store) return known;
  const { db } = store;
  const saved = db.prepare('SELECT key FROM sso_key').get()?.key as Uint8Array | undefined;
  let pem = saved && store.unseal(saved);
  if (!pem) {
    pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    db.prepare('INSERT OR REPLACE INTO sso_key VALUES (1, ?)').run(store.seal(pem));
  }
  const key = createPrivateKey(pem);
  const { kty, n, e } = createPublicKey(key).export({ format: 'jwk' });
  const kid = hash(n!).toString('base64url').slice(0, 16);
  return (known = { store, key, kid, jwk: { kty, n, e, kid, use: 'sig', alg: 'RS256' } });
}
export const publicKey = (store: Store) => keyOf(store).jwk;
/** A signed statement, which apps check with the public key. */
export function signed(store: Store, claims: Record<string, unknown>, typ = 'JWT') {
  const { key, kid } = keyOf(store);
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const text = `${part({ alg: 'RS256', typ, kid })}.${part(claims)}`;
  return `${text}.${sign('RSA-SHA256', Buffer.from(text), key).toString('base64url')}`;
}

export const sso = (store: Store) => {
  const { db } = store;
  return {
    clientOf(guildId: string, appId: string) {
      db.prepare('INSERT INTO sso_app (guild_id, app_id, client_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(guildId, appId, randomBytes(12).toString('hex'));
      const { client_id, secret } = db.prepare('SELECT client_id, secret FROM sso_app WHERE guild_id = ? AND app_id = ?').get(guildId, appId) as { client_id: string; secret: Uint8Array | null };
      return { clientId: client_id, hasSecret: !!secret };
    },
    /** Which of a server's apps it is. */
    appBy: (guildId: string, clientId: string) => db.prepare('SELECT app_id FROM sso_app WHERE guild_id = ? AND client_id = ?').get(guildId, clientId)?.app_id as string | undefined,
    newSecret(guildId: string, appId: string) {
      const secret = randomBytes(32).toString('base64url');
      db.prepare('UPDATE sso_app SET secret = ? WHERE guild_id = ? AND app_id = ?').run(hash(secret), guildId, appId);
      return secret;
    },
    isSecret(guildId: string, appId: string, secret: string) {
      const saved = db.prepare('SELECT secret FROM sso_app WHERE guild_id = ? AND app_id = ?').get(guildId, appId)?.secret as Uint8Array | null | undefined;
      return !!saved && timingSafeEqual(saved, hash(secret));
    },
    /** Linked names belong to the link alone. Rows from before that was so would outlive it. */
    dropLinked(guildId: string, apps: Pick<App, 'id' | 'accounts'>[]) {
      const drop = db.prepare('DELETE FROM sso_user WHERE guild_id = ? AND app_id = ? AND username = ?');
      for (const { id, accounts } of apps) for (const { username } of accounts) drop.run(guildId, id, username);
    },
    /** Forgets everything about apps that are gone. */
    keep(guildId: string, appIds: string[]) {
      for (const table of ['sso_app', 'sso_user', 'sso_login']) db.prepare(`DELETE FROM ${table} WHERE guild_id = ? AND app_id NOT IN (SELECT value FROM json_each(?))`).run(guildId, JSON.stringify(appIds));
    },

    hasAgreed: (guildId: string, appId: string, userId: string, host: string, scope: string) =>
      !!db.prepare('SELECT 1 FROM sso_login WHERE guild_id = ? AND app_id = ? AND user_id = ? AND host = ? AND scope = ?').get(guildId, appId, userId, host, scope),
    agree: (guildId: string, appId: string, userId: string, host: string, scope: string) =>
      void db.prepare('INSERT OR REPLACE INTO sso_login VALUES (?, ?, ?, ?, ?)').run(guildId, appId, userId, host, scope),
    loggedIn: (guildId: string, appId: string) => db.prepare('SELECT user_id FROM sso_login WHERE guild_id = ? AND app_id = ?').all(guildId, appId).map((row) => row.user_id as string),
    /** They are asked again next time. */
    forget: (guildId: string, appId: string, userId: string) => void db.prepare('DELETE FROM sso_login WHERE guild_id = ? AND app_id = ? AND user_id = ?').run(guildId, appId, userId),

    /**
     * What someone is called in an app. It stays the same when they change their name in Discord, and it is never the name of someone
     * else: many apps take whoever comes with a name for the account that has it.
     */
    nameFor(guildId: string, app: Pick<App, 'id' | 'accounts'>, user: { id: string; username: string }) {
      const linked = app.accounts.find(({ member }) => member[0] === user.id);
      // Not kept: when the link is taken away, the name goes with it.
      if (linked) return { username: linked.username, email: linked.email || null };
      const before = db.prepare('SELECT username FROM sso_user WHERE guild_id = ? AND app_id = ? AND user_id = ?').get(guildId, app.id, user.id)?.username as string | undefined;
      const taken = new Set([...RESERVED, ...app.accounts.map((a) => a.username.toLowerCase())]);
      const holder = db.prepare('SELECT user_id FROM sso_user WHERE guild_id = ? AND app_id = ? AND username = ?');
      const isFree = (name: string) => {
        const other = holder.get(guildId, app.id, name)?.user_id;
        return !taken.has(name.toLowerCase()) && (!other || other === user.id);
      };
      const name = [before, user.username, `${user.username}-${user.id.slice(-4)}`, `${user.username}-${user.id}`].find((one) => one && isFree(one))!;
      if (name !== before) db.prepare("INSERT INTO sso_user VALUES (?, ?, ?, ?, '') ON CONFLICT (guild_id, app_id, user_id) DO UPDATE SET username = excluded.username").run(guildId, app.id, user.id, name);
      return { username: name, email: null };
    },
  };
};
