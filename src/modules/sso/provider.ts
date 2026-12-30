// The bot as a login for other apps, by the OpenID Connect standard: an app sends someone here, gets a code back, and trades it for who they are.
import { createHash, randomBytes } from 'node:crypto';
import type { Guild, GuildMember } from 'discord.js';
import { publicUrl } from '../../core/address.ts';
import { HttpError } from '../../core/http.ts';
import { log } from '../../core/log.ts';
import type { Context, OpenRequest, PageRequest } from '../../core/module.ts';
import { sendForm } from '../../core/outside.ts';
import { fail } from '../../core/output.ts';
import { isAllowed } from '../../core/roles.ts';
import { HOUR, MINUTE } from '../../core/time.ts';
import { publicKey, signed, sso } from './data.ts';
import { redirectsOf, type App, type settings } from './settings.ts';

export type Desk = Context<typeof settings> & { guild: Guild };

/** Things that are only good for a while, for each server, so that nobody can crowd out another one. shortcut: in memory, so a login that is under way during a restart has to start over. */
function shortLived<T>(life: number, most: number) {
  const servers = new Map<string, Map<string, { value: T; until: number }>>();
  const get = (guildId: string, id: string) => {
    const found = servers.get(guildId)?.get(id);
    return found && found.until > Date.now() ? found.value : undefined;
  };
  return {
    get,
    add(guildId: string, value: T) {
      const now = Date.now();
      const all = servers.get(guildId) ?? new Map();
      servers.set(guildId, all);
      // The oldest come first, and all live equally long.
      for (const [id, { until }] of all) {
        if (until > now && all.size < most) break;
        all.delete(id);
      }
      const id = randomBytes(32).toString('base64url');
      all.set(id, { value, until: now + life });
      return id;
    },
    drop: (guildId: string, id: string) => void servers.get(guildId)?.delete(id),
  };
}
interface Asked { appId: string; redirect: string; state: string | null; nonce: string | null; challenge: string | null; scope: string }
/** From the app, until the member has logged in and agreed. */
const requests = shortLived<Asked>(10 * MINUTE, 1000);
/** token: once it was used, the one that it was used for. */
const codes = shortLived<Asked & { userId: string; isUsed?: true; token?: string }>(MINUTE, 1000);
const tokens = shortLived<{ appId: string; userId: string; scope: string }>(HOUR, 5000);

export const issuerOf = (guildId: string) => `${publicUrl()}/sso/${guildId}`;

export const describeProvider = (issuer: string) => ({
  issuer,
  authorization_endpoint: `${issuer}/authorize`,
  token_endpoint: `${issuer}/token`,
  userinfo_endpoint: `${issuer}/userinfo`,
  jwks_uri: `${issuer}/keys`,
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code'],
  backchannel_logout_supported: true,
  backchannel_logout_session_supported: false,
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
  authorization_response_iss_parameter_supported: true,
  code_challenge_methods_supported: ['S256'],
  scopes_supported: ['openid', 'profile', 'email', 'groups'],
  claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'nonce', 'name', 'preferred_username', 'picture', 'email', 'email_verified', 'groups'],
});

const appOf = ({ settings }: Desk, appId: string | undefined) => settings.apps.find(({ id, enabled }) => id === appId && enabled);
/** Asked from Discord each time, so that a role that is gone counts at once. */
async function memberFor({ guild }: Desk, app: App, userId: string, force = true): Promise<GuildMember | null> {
  const member = await guild.members.fetch({ user: userId, force }).catch((error) => {
    // Unknown Member. Anything else is no answer, and no reason to say they may not.
    if (error?.code === 10007) return null;
    throw error;
  });
  return member && !member.user.bot && !member.pending && isAllowed(app, member) ? member : null;
}

const SCOPES = ['openid', 'profile', 'email', 'groups'];
/** Only what the app asked for, and the member agreed to. */
function claimsFor({ store, guild }: Desk, app: App, member: GuildMember, scope: string) {
  const { username, email } = sso(store).nameFor(guild.id, app, member.user);
  const asks = (one: string) => scope.split(' ').includes(one);
  return {
    // Never changes, unlike every name.
    sub: member.id,
    ...(asks('profile') && { name: member.displayName, preferred_username: username, picture: member.displayAvatarURL({ extension: 'png', size: 256 }) }),
    // Many apps insist on one. The bot doesn't know the real one, so this one leads nowhere, and is nobody else's.
    ...(asks('email') && { email: email ?? `${member.id}@users.${new URL(issuerOf(guild.id)).hostname}`, email_verified: !!email }),
    ...(asks('groups') && { groups: app.groups.filter(({ roles }) => roles.some((id) => member.roles.cache.has(id))).map(({ name }) => name) }),
  };
}

const back = (to: string, more: Record<string, string | null>) => {
  const url = new URL(to);
  for (const [name, value] of Object.entries(more)) if (value !== null) url.searchParams.set(name, value);
  return url.href;
};
const reply = (status: number, body: unknown, more: Record<string, string> = {}) => ({ status, body, headers: { 'Cache-Control': 'no-store', ...more } });

/** What apps ask, at /sso/<server>/…. Nobody is logged in here. */
export async function open(desk: Desk, { method, path, query, headers, form }: OpenRequest) {
  const { store, guild } = desk;
  const what = path.join('/');
  if (method === 'GET' && what === '.well-known/openid-configuration') return reply(200, describeProvider(issuerOf(guild.id)));
  if (method === 'GET' && what === 'keys') return reply(200, { keys: [publicKey(store)] });

  if (method === 'GET' && what === 'authorize') {
    const app = appOf(desk, sso(store).appBy(guild.id, query.get('client_id') ?? ''));
    const redirect = query.get('redirect_uri') ?? '';
    // Without a known address, nobody is sent anywhere.
    if (!app) throw new HttpError(400, "This app isn't set up for Single Sign-On, or it is turned off. Check its client ID.");
    if (!redirectsOf(app).includes(redirect)) throw new HttpError(400, `${app.name} uses a redirect URL that isn't in its settings: ${redirect.slice(0, 300)}`);
    const state = query.get('state');
    // Told here and not in the app: anyone can run a server with an app, and nobody should be sent to it by a link alone.
    const refuse = (error: string, description: string) => new HttpError(400, `${app.name} sent a request that can't be answered (${error}). ${description}`);
    if (query.get('response_type') !== 'code') throw refuse('unsupported_response_type', 'Only the authorization code flow is supported.');
    const asked = query.get('scope')?.split(' ') ?? [];
    if (!asked.includes('openid')) throw refuse('invalid_scope', 'The scope must include openid.');
    const challenge = query.get('code_challenge');
    if (challenge && (query.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(challenge))) throw refuse('invalid_request', 'Only S256 code challenges are supported.');
    if (query.get('prompt') === 'none') throw refuse('interaction_required', 'The member has to be asked.');
    const nonce = query.get('nonce');
    if ((state?.length ?? 0) > 4000 || (nonce?.length ?? 0) > 1000) throw new HttpError(400, 'The request is too long.');
    return { status: 302, to: `/#sso/${guild.id}/${requests.add(guild.id, { appId: app.id, redirect, state, nonce, challenge, scope: SCOPES.filter((one) => asked.includes(one)).join(' ') })}` };
  }

  if (method === 'POST' && what === 'token') {
    const sent = await form();
    const basic = /^Basic (.+)$/i.exec(headers.authorization ?? '');
    let [clientId, secret] = [sent.get('client_id') ?? '', sent.get('client_secret') ?? ''];
    if (basic) {
      const [id, ...rest] = Buffer.from(basic[1], 'base64').toString().split(':');
      const plain = (text: string) => { try { return decodeURIComponent(text.replaceAll('+', ' ')); } catch { return text; } };
      [clientId, secret] = [plain(id), plain(rest.join(':'))];
    }
    const app = appOf(desk, sso(store).appBy(guild.id, clientId));
    if (!app || !sso(store).isSecret(guild.id, app.id, secret)) return reply(401, { error: 'invalid_client' }, { 'WWW-Authenticate': 'Basic realm="sso"' });
    if (sent.get('grant_type') !== 'authorization_code') return reply(400, { error: 'unsupported_grant_type' });
    const asked = codes.get(guild.id, sent.get('code') ?? '');
    const isAgain = asked?.isUsed;
    if (asked) asked.isUsed = true;
    // One of the two who used it stole it, so neither keeps what it gave.
    if (isAgain && asked.token) tokens.drop(guild.id, asked.token);
    const isMine = asked?.appId === app.id && asked.redirect === sent.get('redirect_uri');
    const verifier = sent.get('code_verifier') ?? '';
    // A verifier without a challenge means that someone removed the challenge on the way here.
    const isSame = asked?.challenge ? createHash('sha256').update(verifier).digest('base64url') === asked.challenge : !verifier;
    if (!asked || isAgain || !isMine || !isSame) return reply(400, { error: 'invalid_grant' });
    const member = await memberFor(desk, app, asked.userId);
    if (!member) return reply(400, { error: 'invalid_grant' });
    const now = Math.floor(Date.now() / 1000);
    const id_token = signed(store, { iss: issuerOf(guild.id), aud: clientId, iat: now, exp: now + HOUR / 1000, ...(asked.nonce && { nonce: asked.nonce }), ...claimsFor(desk, app, member, asked.scope) });
    asked.token = tokens.add(guild.id, { appId: app.id, userId: member.id, scope: asked.scope });
    return reply(200, { access_token: asked.token, token_type: 'Bearer', expires_in: HOUR / 1000, scope: asked.scope, id_token });
  }

  if ((method === 'GET' || method === 'POST') && what === 'userinfo') {
    const token = tokens.get(guild.id, /^Bearer (.+)$/i.exec(headers.authorization ?? '')?.[1] ?? '');
    const app = token && appOf(desk, token.appId);
    const member = app && (await memberFor(desk, app, token.userId));
    return member ? reply(200, claimsFor(desk, app, member, token.scope)) : reply(401, { error: 'invalid_token' }, { 'WWW-Authenticate': 'Bearer error="invalid_token"' });
  }
  throw new HttpError(404, 'Not found.');
}

/** The page where a member agrees, once they are logged in to the website. */
export async function visit(desk: Desk, user: { id: string }, { method, path: [id = ''] }: Pick<PageRequest, 'method' | 'path'>) {
  const { store, guild } = desk;
  const asked = requests.get(guild.id, id);
  const app = asked && appOf(desk, asked.appId);
  if (!asked || !app || !redirectsOf(app).includes(asked.redirect)) throw new HttpError(404, 'Not found.');
  const url = new URL(asked.redirect);
  const host = url.host || url.protocol.slice(0, -1);
  const member = await memberFor(desk, app, user.id);
  const cancel = back(asked.redirect, { error: 'access_denied', state: asked.state });
  if (!member) {
    // Strangers could fill the log.
    const known = guild.members.cache.get(user.id);
    if (known) log(store, guild, 'sso', { title: 'Login Rejected', level: 'warning', action: app.name, who: known });
    requests.drop(guild.id, id);
    return { app: app.name, host, isRejected: true, cancel };
  }
  if (method === 'GET') return { app: app.name, host, scope: asked.scope, isKnown: sso(store).hasAgreed(guild.id, app.id, user.id, host, asked.scope), cancel };
  if (method !== 'POST') throw new HttpError(404, 'Not found.');
  requests.drop(guild.id, id);
  sso(store).agree(guild.id, app.id, user.id, host, asked.scope);
  log(store, guild, 'sso', { title: 'Logged In', action: app.name, who: member });
  return { to: back(asked.redirect, { code: codes.add(guild.id, { ...asked, userId: user.id }), state: asked.state, iss: issuerOf(guild.id) }) };
}

/** Names next to the bot's own, such as watch.example.com for bot.example.com, may lead into its network: they are its owner's. */
export function isOurs(host: string) {
  const own = new URL(publicUrl()!).hostname;
  const domain = own.split('.').length > 2 ? own.slice(own.indexOf('.') + 1) : own;
  return host === domain || host.endsWith(`.${domain}`);
}
const MOST_TRIES = 8;
/** When to try again, for apps that didn't answer. */
const later = new Map<string, { tries: number; at: number }>();
let isBusy = false;

/**
 * Has apps log out whoever lost access: left, lost a role, or isn't in the settings anymore. Looking at everyone now and then also finds
 * what happened while the bot was off.
 */
export async function logOutLost(desk: Desk, send: typeof sendForm = sendForm) {
  const { store, guild, settings } = desk;
  const data = sso(store);
  data.dropLinked(guild.id, settings.apps);
  for (const app of settings.apps) {
    if (!app.enabled || !app.logout) continue;
    for (const userId of data.loggedIn(guild.id, app.id)) {
      const key = `${guild.id} ${app.id} ${userId}`;
      const { tries, at } = later.get(key) ?? { tries: 0, at: 0 };
      if (at > Date.now()) continue;
      // No answer from Discord is no reason to log anyone out.
      const member = await memberFor(desk, app, userId, false).catch(() => undefined);
      if (member === undefined || member) continue;
      const now = Math.floor(Date.now() / 1000);
      const logout_token = signed(store, { iss: issuerOf(guild.id), aud: data.clientOf(guild.id, app.id).clientId, sub: userId, iat: now, exp: now + 120, jti: randomBytes(16).toString('hex'), events: { 'http://schemas.openid.net/event/backchannel-logout': {} } }, 'logout+jwt');
      const status = await send(app.logout, { logout_token }, isOurs).catch(() => 0);
      const isDone = status === 200 || status === 204;
      if (!isDone && status !== 400 && tries + 1 < MOST_TRIES) {
        later.set(key, { tries: tries + 1, at: Date.now() + MINUTE * 2 ** tries });
        continue;
      }
      later.delete(key);
      data.forget(guild.id, app.id, userId);
      const who = { id: userId, displayName: (await guild.client.users.fetch(userId).catch(() => null))?.displayName ?? userId };
      if (isDone) log(store, guild, 'sso', { title: 'Logged Out', action: app.name, who });
      else log(store, guild, 'sso', { title: 'Not Logged Out', level: 'warning', action: `${app.name} ${status ? `answered ${status}` : "couldn't be reached"}. Remove them there`, who });
    }
  }
}

/** Never waited for: apps can take their time. */
export function lookForLost(desks: () => Iterable<Desk>) {
  if (isBusy) return;
  isBusy = true;
  void (async () => {
    for (const desk of desks()) await logOutLost(desk).catch((error) => fail('Single Sign-On', `Couldn't log members out of apps in ${desk.guild.name}`, error));
  })().finally(() => (isBusy = false));
}
