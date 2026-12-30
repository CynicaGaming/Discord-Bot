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
  -- Who said yes to an app, and what they are called there from then on.
  CREATE TABLE IF NOT EXISTS sso_user (
    guild_id TEXT NOT NULL,
    app_id   TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    username TEXT NOT NULL COLLATE NOCASE,
    host     TEXT NOT NULL,
    PRIMARY KEY (guild_id, app_id, user_id),
    UNIQUE (guild_id, app_id, username)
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
export function signed(store: Store, claims: Record<string, unknown>) {
  const { key, kid } = keyOf(store);
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const text = `${part({ alg: 'RS256', typ: 'JWT', kid })}.${part(claims)}`;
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
    /** Forgets everything about apps that are gone. */
    keep(guildId: string, appIds: string[]) {
      for (const table of ['sso_app', 'sso_user']) db.prepare(`DELETE FROM ${table} WHERE guild_id = ? AND app_id NOT IN (SELECT value FROM json_each(?))`).run(guildId, JSON.stringify(appIds));
    },

    hasAgreed: (guildId: string, appId: string, userId: string, host: string) =>
      !!db.prepare('SELECT 1 FROM sso_user WHERE guild_id = ? AND app_id = ? AND user_id = ? AND host = ?').get(guildId, appId, userId, host),

    /**
     * What someone is called in an app. It stays the same when they change their name in Discord, and it is never the name of someone
     * else: many apps take whoever comes with a name for the account that has it.
     */
    nameFor(guildId: string, app: Pick<App, 'id' | 'accounts'>, user: { id: string; username: string }, host?: string) {
      const linked = app.accounts.find(({ member }) => member[0] === user.id);
      const before = db.prepare('SELECT username FROM sso_user WHERE guild_id = ? AND app_id = ? AND user_id = ?').get(guildId, app.id, user.id)?.username as string | undefined;
      const others = new Set([...RESERVED, ...app.accounts.filter((a) => a !== linked).map((a) => a.username.toLowerCase())]);
      const holder = db.prepare('SELECT user_id FROM sso_user WHERE guild_id = ? AND app_id = ? AND username = ?');
      const isFree = (name: string) => {
        const other = holder.get(guildId, app.id, name)?.user_id;
        return !others.has(name.toLowerCase()) && (!other || other === user.id);
      };
      const wanted = [linked?.username, before, user.username, `${user.username}-${user.id.slice(-4)}`, `${user.username}-${user.id}`];
      const name = linked ? linked.username : wanted.find((one) => one && isFree(one))!;
      if (name !== before || host) {
        // An account that was linked just now may have been someone's by chance.
        if (linked) db.prepare('DELETE FROM sso_user WHERE guild_id = ? AND app_id = ? AND username = ? AND user_id <> ?').run(guildId, app.id, name, user.id);
        db.prepare('INSERT INTO sso_user VALUES (?, ?, ?, ?, ?) ON CONFLICT (guild_id, app_id, user_id) DO UPDATE SET username = excluded.username, host = COALESCE(NULLIF(excluded.host, \'\'), host)').run(guildId, app.id, user.id, name, host ?? '');
      }
      return { username: name, email: linked?.email || null };
    },
  };
};
