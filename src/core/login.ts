// Logging in with Discord, and who is logged in.
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { PermissionFlagsBits, type Client } from 'discord.js';
import { isPublic } from './outside.ts';
import { headers, HttpError, isWithin, newCounter, requireWithin, type Counter } from './http.ts';
import { fail } from './output.ts';

const SESSION_MS = 7 * 24 * 60 * 60_000;
/** Requests a session may make per minute, so nobody can keep the host busy drawing cards. */
const MAX_PER_MINUTE = 120;
/** Logins per minute from one address, and by everyone together. Discord shuts out an address that keeps sending it bad requests, and the bot shares that address. */
const MAX_LOGINS = { each: 10, all: 600 };

export interface Session {
  user: { id: string; name: string; avatar: string | null };
  /** The user's servers, as Discord said at login. Only for the list: access is checked live. */
  guilds: { id: string; name: string; icon: string | null; owner: boolean; admin: boolean; members: number | null }[];
  expires: number;
  requests: Counter;
  searches: Counter;
}

/** Where Cloudflare connects from, as listed at cloudflare.com/ips. shortcut: if they add one, its visitors share a limit until it is added here. */
const cloudflare = new BlockList();
for (const range of ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32']) {
  const [address, bits] = range.split('/');
  cloudflare.addSubnet(address, Number(bits), isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Who is asking. Headers can be made up, so each is only believed from whoever would really set it: the web server in front, which is on
 * the same network, and Cloudflare. One home has many IPv6 addresses, which start the same.
 */
export function addressOf({ headers, socket }: Pick<IncomingMessage, 'headers' | 'socket'>) {
  const plain = (address = '') => address.trim().replace(/^::ffff:(?=\d+\.)/i, '');
  let address = plain(socket.remoteAddress);
  if (!isPublic(address)) address = plain(headers['x-forwarded-for']?.toString().split(',').at(-1)) || address;
  if (isIP(address) && cloudflare.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')) address = plain(headers['cf-connecting-ip']?.toString()) || address;
  return address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;
}

export function createLogin(client: Client<true>, { publicUrl, clientSecret }: { publicUrl: string; clientSecret: string }) {
  const secure = publicUrl.startsWith('https://');
  const api = `${client.options.rest!.api}/v10`;
  const redirectUri = `${publicUrl}/callback`;
  // The __Host- prefix makes browsers refuse the cookie unless it is secure and from this exact host.
  const cookieName = (name: string) => (secure ? `__Host-${name}` : name);
  const cookie = (name: string, value: string, maxAge: number) =>
    `${cookieName(name)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  const readCookie = (req: IncomingMessage, name: string) =>
    req.headers.cookie
      ?.split('; ')
      .find((c) => c.startsWith(`${cookieName(name)}=`))
      ?.slice(cookieName(name).length + 1);

  // shortcut: sessions live in memory, so a restart means one more click on Log In. Store them if that annoys people.
  const sessions = new Map<string, Session>();
  const all = newCounter();
  let visitors = new Map<string, Counter>();

  function mayLogIn(req: IncomingMessage) {
    // Those of the last minute count for nothing anymore.
    const minute = Math.floor(Date.now() / 60_000);
    if (all.minute !== minute) visitors = new Map();
    const address = addressOf(req);
    const mine = visitors.get(address) ?? newCounter();
    visitors.set(address, mine);
    // One visitor's surplus doesn't count for the others.
    return isWithin(MAX_LOGINS.each, mine) && isWithin(MAX_LOGINS.all, all);
  }

  function redirect(res: ServerResponse, location: string, cookies: string[]) {
    res.writeHead(302, { ...headers, Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store' }).end();
  }

  function login(url: URL, res: ServerResponse) {
    const state = randomBytes(24).toString('base64url');
    const to = /^(\d+|me|appeal\/\d+|sso\/\d+\/[\w-]{43}|page\/\d+\/[a-z]+(\/\d+)?)$/.exec(url.searchParams.get('to') ?? '')?.[0] ?? '';
    const query = new URLSearchParams({
      client_id: client.application.id,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: 'identify guilds',
      state,
      prompt: 'none',
    });
    redirect(res, `https://discord.com/oauth2/authorize?${query}`, [cookie('login', `${state}.${to}`, 600)]);
  }

  async function callback(url: URL, req: IncomingMessage, res: ServerResponse) {
    const [state, to] = (readCookie(req, 'login') ?? '').split('.');
    const clear = cookie('login', '', 0);
    const code = url.searchParams.get('code');
    // No match means the login wasn't started in this browser. No code means the user pressed Cancel.
    if (!state || state !== url.searchParams.get('state') || !code) return redirect(res, '/', [clear]);
    if (!mayLogIn(req)) return redirect(res, '/?login=failed', [clear]);

    const signal = AbortSignal.timeout(15_000);
    const tokenResponse = await fetch(`${api}/oauth2/token`, {
      method: 'POST',
      signal,
      body: new URLSearchParams({
        client_id: client.application.id,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });
    if (!tokenResponse.ok) {
      fail('Website', `Login failed: Discord answered ${tokenResponse.status}. Check DISCORD_CLIENT_SECRET and the redirect URL`);
      return redirect(res, '/?login=failed', [clear]);
    }
    // The access token is used for these two requests and then forgotten.
    const authorization = `Bearer ${((await tokenResponse.json()) as { access_token: string }).access_token}`;
    const [user, guilds] = await Promise.all(
      ['/users/@me', '/users/@me/guilds?with_counts=true'].map(async (path) => {
        const response = await fetch(api + path, { signal, headers: { authorization } });
        if (!response.ok) throw new Error(`Discord answered ${response.status} for ${path}`);
        return (await response.json()) as any;
      }),
    );

    const now = Date.now();
    for (const [id, session] of sessions) if (session.expires < now) sessions.delete(id);
    const id = randomBytes(32).toString('base64url');
    sessions.set(id, {
      user: { id: user.id, name: user.global_name ?? user.username, avatar: user.avatar },
      guilds: guilds.map((g: any) => ({
        id: g.id,
        name: g.name,
        icon: g.icon,
        owner: !!g.owner,
        members: g.approximate_member_count ?? null,
        admin: g.owner || !!(BigInt(g.permissions) & PermissionFlagsBits.Administrator),
      })),
      expires: now + SESSION_MS,
      requests: newCounter(),
      searches: newCounter(),
    });
    redirect(res, to ? `/#${to}` : '/', [clear, cookie('session', id, SESSION_MS / 1000)]);
  }

  function authenticate(req: IncomingMessage) {
    const id = readCookie(req, 'session');
    const session = id && sessions.get(id);
    if (!session || session.expires < Date.now()) throw new HttpError(401, 'Log in to continue.');
    requireWithin(MAX_PER_MINUTE, session.requests, 'requests');
    return session;
  }

  function logOut(req: IncomingMessage, res: ServerResponse) {
    sessions.delete(readCookie(req, 'session') ?? '');
    res.writeHead(204, { ...headers, 'Set-Cookie': cookie('session', '', 0) }).end();
  }

  return { login, callback, authenticate, logOut, fail: (res: ServerResponse) => redirect(res, '/?login=failed', []) };
}
