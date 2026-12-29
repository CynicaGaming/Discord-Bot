import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync } from 'node:zlib';
import {
  AttachmentBuilder,
  ChannelType,
  GatewayIntentBits,
  OAuth2Scopes,
  PermissionFlagsBits,
  PermissionsBitField,
  type Client,
  type Guild,
  type GuildMember,
  type MessageCreateOptions,
} from 'discord.js';
import { brand } from '../brand.ts';
import { isAllowedUrl } from './address.ts';
import { isTaken, syncCommands } from './commands.ts';
import { dashboard, hasAccess, isAdmin, isShared, theme } from './dashboard.ts';
import { deliver } from './deliver.ts';
import { FormError, readSettings, spaced } from './form.ts';
import { redraw } from './image.ts';
import { countLog, findInLog, lastChange, log, logFailure, readLog } from './log.ts';
import type { AnyModule, Field, Fields, Personal } from './module.ts';
import { modules } from './modules.ts';
import { defaultColor } from './embed.ts';
import { customize, dressBot, usualLook } from './profile.ts';
import { outranks, roleProblem } from './roles.ts';
import { personOf, type Store } from './store.ts';

const SESSION_MS = 7 * 24 * 60 * 60_000;
const MAX_BODY = 4 * 1024 * 1024;
/** Requests a session may make per minute, so nobody can keep the host busy drawing cards. */
const MAX_PER_MINUTE = 120;
/** Logins per minute, by everyone together. Discord shuts out an address that keeps sending it bad requests, and the bot shares that address. */
const MAX_LOGINS = 60;

/** Counts a request. False once there were too many in this minute. */
function isWithin(most: number, counter: { minute: number; requests: number }) {
  const minute = Math.floor(Date.now() / 60_000);
  if (counter.minute !== minute) Object.assign(counter, { minute, requests: 0 });
  return ++counter.requests <= most;
}

interface Session {
  user: { id: string; name: string; avatar: string | null };
  /** The user's servers, as Discord said at login. Only for the list: access is checked live. */
  guilds: { id: string; name: string; icon: string | null; owner: boolean; admin: boolean; members: number | null }[];
  expires: number;
  minute: number;
  requests: number;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};
const webFolder = new URL('../../web/', import.meta.url);
/** Everything in web/ that a browser can use, read once at startup. */
const files: Record<string, { type: string; body: Buffer; packed: Buffer | null; tag: string }> = {};
for (const name of readdirSync(webFolder)) {
  const type = types[extname(name)];
  if (!type) continue;
  const body = readFileSync(new URL(name, webFolder));
  // Fonts are packed already.
  const packed = type === 'font/woff2' ? null : gzipSync(body);
  files[name === 'index.html' ? '/' : `/${name}`] = { type, body, packed, tag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 16)}"` };
}

const headers = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; " +
    "img-src 'self' https: data: blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export interface WebOptions {
  /** Where people reach the website, without a trailing slash. */
  publicUrl: string;
  clientSecret: string;
}

export function createWeb(client: Client<true>, store: Store, { publicUrl, clientSecret }: WebOptions) {
  const secure = publicUrl.startsWith('https://');
  if (!isAllowedUrl(publicUrl)) {
    throw new Error(`PUBLIC_URL must look like https://bot.example.com, or http://10.0.0.10:8080 on a home network, not ${publicUrl}`);
  }
  if (!secure) console.warn('PUBLIC_URL is not HTTPS, so logins are readable on your network. Use it for testing only.');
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
  const logins = { minute: 0, requests: 0 };

  function invite(guild?: string) {
    const permissions = new PermissionsBitField(['ViewChannel', 'SendMessages']);
    for (const module of modules) permissions.add(module.permissions ?? []);
    return client.generateInvite({
      scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
      permissions: permissions.freeze(),
      ...(guild && { guild, disableGuildSelect: true }),
    });
  }

  function redirect(res: ServerResponse, location: string, cookies: string[]) {
    res.writeHead(302, { ...headers, Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store' }).end();
  }

  function json(res: ServerResponse, status: number, body: unknown) {
    res
      .writeHead(status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(body));
  }

  async function readBody(req: IncomingMessage) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new HttpError(413, 'The upload is too large.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
    try {
      const body = JSON.parse((await readBody(req)).toString());
      if (typeof body === 'object' && body !== null) return body;
    } catch (error) {
      if (error instanceof HttpError) throw error;
    }
    throw new HttpError(400, "The request couldn't be read.");
  }

  function login(url: URL, res: ServerResponse) {
    const state = randomBytes(24).toString('base64url');
    const to = /^(\d+|me|list\/\d+\/[a-z]+)$/.exec(url.searchParams.get('to') ?? '')?.[0] ?? '';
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
    if (!isWithin(MAX_LOGINS, logins)) return redirect(res, '/?login=failed', [clear]);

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
      console.error(`Login failed: Discord answered ${tokenResponse.status}. Check DISCORD_CLIENT_SECRET and the redirect URL.`);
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
      minute: 0,
      requests: 0,
    });
    redirect(res, to ? `/#${to}` : '/', [clear, cookie('session', id, SESSION_MS / 1000)]);
  }

  function authenticate(req: IncomingMessage) {
    const id = readCookie(req, 'session');
    const session = id && sessions.get(id);
    if (!session || session.expires < Date.now()) throw new HttpError(401, 'Log in to continue.');
    if (!isWithin(MAX_PER_MINUTE, session)) throw new HttpError(429, 'Too many requests. Wait a minute and try again.');
    return { id, session };
  }

  /** The gate in front of every server: may this user in, right now? */
  async function memberOf(guildId: string, userId: string) {
    // Without this intent, Discord doesn't say when someone leaves or loses a role, so ask again every time.
    const force = !client.options.intents.has(GatewayIntentBits.GuildMembers);
    return client.guilds.cache.get(guildId)?.members.fetch({ user: userId, force }).catch(() => null);
  }

  async function requireAccess(guildId: string, userId: string): Promise<GuildMember> {
    const member = await memberOf(guildId, userId);
    // One answer for every case, so this can't be used to find out which servers have the bot.
    if (!member || !hasAccess(store, member)) {
      throw new HttpError(404, "The bot isn't in this server, or you don't have dashboard access.");
    }
    return member;
  }

  /** Members who are online, by server. Asked for again after five minutes. */
  const online = new Map<string, { at: number; count: Promise<number | null> }>();
  function countOnline(guild: Guild) {
    const known = online.get(guild.id);
    if (known && Date.now() - known.at < 5 * 60_000) return known.count;
    // The list of servers is there without the number too, so it never waits long.
    const count = Promise.race([(async () => (await guild.fetch()).approximatePresenceCount ?? null)().catch(() => null), sleep(2000, null, { ref: false })]);
    online.set(guild.id, { at: Date.now(), count });
    return count;
  }

  /** What the list of servers says about one that has the bot. */
  async function sumUp(member: GuildMember) {
    const { guild } = member;
    const on = modules.filter((m) => store.get(guild.id, m).enabled);
    const limping = on.find((m) => guild.members.me!.permissions.missing(m.permissions ?? []).length);
    return {
      members: guild.memberCount,
      online: await countOnline(guild),
      role: guild.ownerId === member.id ? 'Owner' : isAdmin(member) ? 'Administrator' : 'Dashboard Access',
      on: on.map((m) => m.id),
      problem: limping ? `${limping.name} is missing permissions` : null,
      // Only administrators may read the logs.
      last: isAdmin(member) ? lastChange(store, guild.id) : null,
    };
  }

  /** What this person can open. Someone who was let in must not be able to let in others. */
  const pagesFor = (member: GuildMember) => (isAdmin(member) ? [...modules, dashboard, customize] : modules);

  const introduce = ({ id, name, description, look, settings }: AnyModule | Personal<any>) => ({ id, name, description, look: look && { hue: look.hue, icon: look.icon }, fields: settings });

  const isAlwaysOn = (module: AnyModule) => module === dashboard || module === customize;

  function describeModule(module: AnyModule, { guild }: GuildMember) {
    const missing = guild.members.me!.permissions.missing(module.permissions ?? []);
    return {
      ...introduce(module),
      alwaysOn: isAlwaysOn(module),
      list: module.list?.name,
      canPreview: !!module.messages || module === customize,
      canTest: !!module.messages && !module.noTest,
      missing: missing.length ? spaced(missing) : null,
      ...store.get(guild.id, module),
    };
  }

  /** Members by the start of their name, or the names behind ids that were picked earlier. */
  async function findMembers(guild: Guild, params: URLSearchParams) {
    const query = params.get('q')?.trim().slice(0, 100);
    if (query) return (await guild.members.search({ query, limit: 25 })).map((m) => ({ id: m.id, name: m.displayName, detail: m.user.username }));
    // Only those the settings mention, so this can't be used to make the bot look up strangers all day.
    const ids = (params.get('ids') ?? '').split(',').filter((id) => /^\d{1,20}$/.test(id) && store.mentions(guild.id, id)).slice(0, 100);
    return Promise.all(
      ids.map(async (id) => {
        const user = await client.users.fetch(id).catch(() => null);
        return { id, name: guild.members.cache.get(id)?.displayName ?? user?.displayName ?? id, detail: user?.username ?? '' };
      }),
    );
  }

  function describeGuild(member: GuildMember) {
    const { guild } = member;
    return {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      invite: invite(guild.id),
      channels: guild.channels.cache
        .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
        .sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition)
        .map((c) => ({ id: c.id, name: c.name, category: c.parent?.name ?? null })),
      voiceChannels: guild.channels.cache
        .filter((c) => c.isVoiceBased())
        .sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition)
        .map((c) => ({ id: c.id, name: c.name })),
      categories: guild.channels.cache
        .filter((c) => c.type === ChannelType.GuildCategory)
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .map((c) => ({ id: c.id, name: c.name })),
      emojis: guild.emojis.cache.filter((e) => e.available !== false).map((e) => ({ value: e.toString(), name: e.name })),
      roles: guild.roles.cache
        .filter((role) => role.id !== guild.id)
        .sort((a, b) => b.comparePositionTo(a))
        .map((role) => ({
          id: role.id,
          name: role.name,
          color: role.hexColor,
          problem: roleProblem(role) ?? (outranks(member, role) ? null : 'Above Your Role'),
        })),
      theme: theme(store, guild.id),
      embedColor: defaultColor(store, guild.id),
      bot: usualLook(store, guild),
      modules: pagesFor(member).map((module) => describeModule(module, member)),
    };
  }

  /** Turns a message into something the website can draw. Files become data URLs. */
  function describeMessage({ label, channel, message, reactions = [] }: { label: string; channel?: string | null; message: MessageCreateOptions; reactions?: string[] }) {
    const image = (message.files ?? []).find((f) => f instanceof AttachmentBuilder)?.attachment as Buffer | undefined;
    const embed = message.embeds?.[0];
    return {
      label,
      channel,
      content: message.content ?? '',
      embed: embed && 'toJSON' in embed ? embed.toJSON() : null,
      buttons: describeButtons(message),
      reactions,
      image: image ? `data:image/png;base64,${image.toString('base64')}` : null,
    };
  }

  /** The buttons or menus under a message. */
  function describeButtons(message: MessageCreateOptions) {
    return (message.components ?? []).flatMap((row) => {
      const { components = [] } = ('toJSON' in row ? row.toJSON() : row) as { components?: any[] };
      return components.map((c) => ({
        label: c.label ?? c.placeholder,
        emoji: c.emoji?.id ? `<:${c.emoji.name}:${c.emoji.id}>` : (c.emoji?.name ?? null),
        style: c.style ?? 0,
        options: c.options?.map((o: any) => ({ label: o.label, description: o.description })),
      }));
    });
  }

  /** What is open on the website: the position of a list entry, and the tab. */
  const view = ({ focus, tab }: Record<string, unknown>) => [Number.isInteger(focus) ? (focus as number) : undefined, typeof tab === 'string' ? tab : undefined] as const;

  /** The website crops and converts uploads itself, so anything but a PNG of the exact size was tampered with. */
  async function saveUpload(req: IncomingMessage, owner: string, field: Extract<Field, { type: 'image' }>) {
    const png = await readBody(req);
    const signature = '89504e470d0a1a0a0000000d49484452';
    const fits = png.length > 33 && png.subarray(0, 16).toString('hex') === signature && png.readUInt32BE(16) === field.width && png.readUInt32BE(20) === field.height;
    const picture = fits && (await redraw(png, field.width, field.height).catch(() => null));
    if (!picture) throw new HttpError(400, "This image isn't supported.");
    return { value: store.saveImage(owner, picture) };
  }

  function sendImage(owner: string, hash: string, res: ServerResponse) {
    const png = store.image(owner, hash);
    if (!png) throw new HttpError(404, 'Not found.');
    // Its address is made from what is in it, so it never changes.
    res.writeHead(200, { ...headers, 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=31536000, immutable' }).end(png);
  }

  /** What everyone's profile has: a page for each module that lets people set something for themselves. */
  const profile: Personal<any>[] = modules.flatMap((module) => module.personal ?? []);

  /** Lists for every member of a server, whether or not they may open its dashboard. */
  const listsOf = (guildId: string) => (client.guilds.cache.has(guildId) ? modules.filter((m) => m.list && store.get(guildId, m).enabled) : []);
  async function readList(guildId: string, moduleId: string, params: URLSearchParams, session: Session) {
    const module = listsOf(guildId).find((m) => m.id === moduleId);
    const member = module && (await memberOf(guildId, session.user.id));
    // One answer for every case, as for the dashboard.
    if (!member) throw new HttpError(404, "The list is turned off, or you aren't a member of that server.");
    const { id, name, icon } = member.guild;
    const { name: title, read } = module.list!;
    return { server: { id, name, icon }, name: title, ...read(store, member.guild, params.get('q')?.trim().slice(0, 100) ?? '', Math.max(0, Math.trunc(Number(params.get('skip')) || 0))) };
  }

  /** Someone's profile. To the website it looks like one more server, called "me", with a module for each page. */
  async function handlePersonal([pageId, action, key]: string[], req: IncomingMessage, session: Session) {
    const { user } = session;
    const owner = personOf(user.id);
    const describe = (page: Personal<any>) => ({ ...introduce(page), canPreview: true, enabled: true, settings: store.get(owner, page).settings });
    if (req.method === 'GET' && !pageId) return { id: 'me', name: user.name, channels: [], voiceChannels: [], categories: [], emojis: [], roles: [], theme: null, modules: profile.map(describe) };
    const page = profile.find(({ id }) => id === pageId);
    if (!page) throw new HttpError(404, 'Not found.');
    const check = (input: unknown) =>
      // There is no server here. The types of settings that a personal page can have don't ask for more than whose images to look in.
      readSettings(page as unknown as AnyModule, input, { member: { guild: { id: owner } } as GuildMember, before: store.get(owner, page), store, enabled: false, isTaken });

    if (req.method === 'PUT' && !action) {
      const body = await readJson(req);
      store.save(owner, page, { enabled: true, settings: check(body.settings) });
      store.dropImages(owner);
      console.log(`${user.name} (${user.id}) saved their own ${page.name}`);
      return describe(page);
    }
    if (req.method === 'POST' && action === 'preview') {
      const settings = check((await readJson(req)).settings);
      return (await page.preview({ settings, store }, await client.users.fetch(user.id))).map(describeMessage);
    }
    const field = page.settings[key] as Field | undefined;
    if (req.method === 'POST' && action === 'images' && field?.type === 'image') return saveUpload(req, owner, field);
    throw new HttpError(404, 'Not found.');
  }

  async function handleApi(url: URL, req: IncomingMessage, res: ServerResponse) {
    // With SameSite cookies, a second lock against other websites sending requests as the user.
    if (req.method !== 'GET' && req.headers.origin !== publicUrl) throw new HttpError(403, `This page is open at an old address. Go to ${publicUrl} instead.`);
    const [, , root, guildId, what, moduleId, action, key] = url.pathname.split('/');
    const route = `${req.method} ${root}`;
    if (route === 'GET brand') {
      return json(res, 200, { name: brand.name, tagline: brand.tagline, invite: invite(), modules: modules.map(({ id, name, description, look }) => ({ id, name, description, look })) });
    }

    const { id: sessionId, session } = authenticate(req);
    if (route === 'POST logout') {
      sessions.delete(sessionId);
      return res.writeHead(204, { ...headers, 'Set-Cookie': cookie('session', '', 0) }).end();
    }
    if (route === 'GET me') {
      const guilds = await Promise.all(
        session.guilds.map(async ({ id, name, icon, owner, admin, members }) => {
          const hasBot = client.guilds.cache.has(id);
          const member = hasBot && (admin || isShared(store, id)) ? await requireAccess(id, session.user.id).catch(() => null) : null;
          if (!admin && !member) return [];
          return [{ id, name, icon, hasBot, invite: invite(id), members, role: owner ? 'Owner' : 'Administrator', ...(member && (await sumUp(member))) }];
        }),
      );
      const lists = session.guilds.flatMap(({ id, name }) => listsOf(id).map((m) => ({ server: name, module: m.id, name: m.list!.name, path: `list/${id}/${m.id}` })));
      return json(res, 200, { user: session.user, guilds: guilds.flat(), lists, pages: profile.map(({ id, name }) => ({ id, name })) });
    }
    if (route === 'GET list') return json(res, 200, await readList(guildId, what, url.searchParams, session));
    if (root !== 'servers' || !guildId) throw new HttpError(404, 'Not found.');

    if (guildId === 'me' && req.method === 'GET' && action === 'images') return sendImage(personOf(session.user.id), key, res);
    if (guildId === 'me') return json(res, 200, await handlePersonal([moduleId, action, key], req, session));

    const member = await requireAccess(guildId, session.user.id);
    if (req.method === 'GET' && what === 'members') return json(res, 200, await findMembers(member.guild, url.searchParams));
    if (req.method === 'GET' && what === 'log') {
      if (!isAdmin(member)) throw new HttpError(404, 'Not found.');
      const { searchParams: q } = url;
      const search = q.get('q')?.trim().slice(0, 100) ?? '';
      const list = (name: string) => q.get(name)?.split(',').filter(Boolean).slice(0, 100) ?? [];
      if (moduleId === 'days') return json(res, 200, countLog(store, guildId, list('at').map(Number).filter(Number.isFinite)));
      if (moduleId === 'people') return json(res, 200, search ? findInLog(store, guildId, search) : []);
      const page = readLog(store, guildId, {
        modules: list('module'),
        levels: list('level').map(Number),
        users: list('member'),
        days: Number(q.get('days')) || Infinity,
        search,
        sort: q.get('sort') ?? 'time',
        ascending: q.get('order') === 'asc',
        skip: Number(q.get('skip')) || 0,
        take: Number(q.get('take')) || 50,
        upTo: Number(q.get('upto')) || 0,
        names: Object.fromEntries([...modules, dashboard, customize].map((m) => [m.id, m.name])),
      });
      return json(res, 200, page);
    }
    if (req.method === 'GET' && !moduleId) return json(res, 200, describeGuild(member));
    const module = pagesFor(member).find((m) => m.id === moduleId);
    if (!module) throw new HttpError(404, 'Not found.');
    const before = store.get(guildId, module);

    if (req.method === 'PUT' && !action) {
      const body = await readJson(req);
      const enabled = body.enabled === true || isAlwaysOn(module);
      const settings = readSettings(module, body.settings, { member, before, store, enabled, isTaken });
      if (module === customize) await dressBot(store, member.guild, before.settings, settings);
      store.save(guildId, module, { enabled, settings });
      console.log(`${session.user.name} (${session.user.id}) saved ${module.id} in ${guildId}, ${enabled ? 'on' : 'off'}`);
      const changes = Object.entries(module.settings as Fields)
        .filter(([key]) => !isDeepStrictEqual(before.settings[key], settings[key]))
        .map(([, field]) => field.label);
      const isSwitched = !isAlwaysOn(module) && enabled !== before.enabled;
      if (isSwitched || changes.length) {
        const title = !isSwitched ? 'Settings Changed' : enabled ? 'Turned On' : 'Turned Off';
        log(store, member.guild, module.id, { title, action: [...new Set(changes)].join(', '), who: member });
      }
      let warning = await module.saved?.({ settings, store, enabled }, member.guild).catch((error) => {
        console.error(`${module.id} failed after saving:`, error);
        return "Saved, but something didn't work. Check the bot's permissions and save again.";
      });
      if (module === dashboard && !isDeepStrictEqual(before.settings.staff, settings.staff)) {
        for (const other of modules) {
          const state = store.get(guildId, other);
          if (state.enabled) void other.staffChanged?.({ settings: state.settings, store }, member.guild).catch((error) => logFailure(store, member.guild, other.id, error));
        }
      }
      if (module === dashboard && before.settings.embedColor !== settings.embedColor) {
        for (const other of modules) {
          const state = store.get(guildId, other);
          if (state.enabled && other.stays) void other.saved?.({ settings: state.settings, store, enabled: true }, member.guild).catch((error) => logFailure(store, member.guild, other.id, error));
        }
      }
      if (module.custom || module.commands?.some((c) => c.adapt) || (module.commands && enabled !== before.enabled)) {
        await syncCommands(member.guild, store).catch((error) => {
          console.error(`Publishing commands in ${guildId} failed:`, error);
          warning = "Saved, but Discord didn't accept the commands. Try saving again in a minute.";
        });
      }
      return json(res, 200, { ...describeModule(module, member), warning });
    }
    if (req.method === 'POST' && action === 'preview' && module.messages) {
      const { settings: draft, ...shown } = await readJson(req);
      const settings = readSettings(module, draft, { member, before, store, enabled: false, isTaken });
      const messages = await module.messages({ settings, store }, member, ...view(shown));
      return json(res, 200, messages.map(describeMessage));
    }
    if (req.method === 'POST' && action === 'test' && module.messages && !module.noTest) {
      // The same ones as in the preview.
      const messages = await module.messages({ settings: before.settings, store }, member, ...view(await readJson(req)));
      for (const { label, channel, message } of messages) {
        await deliver(member.guild, member.user, channel, message).catch(() => {
          throw new FormError(`Discord didn't accept the ${label} message. Check the bot's permissions${channel === null ? ' and your privacy settings' : ''}.`);
        });
      }
      return json(res, 200, {});
    }
    if (req.method === 'POST' && action === 'run' && Object.hasOwn(module.actions ?? {}, key)) {
      if (!before.enabled) throw new FormError(`Turn on ${module.name} first.`);
      return json(res, 200, { done: await module.actions![key]({ settings: before.settings, store }, member) });
    }
    if (req.method === 'GET' && action === 'images') return sendImage(guildId, key, res);
    const field = key ? (module.settings[key] as Field | undefined) : undefined;
    if (req.method === 'POST' && action === 'images' && field?.type === 'image') return json(res, 200, await saveUpload(req, guildId, field));
    throw new HttpError(404, 'Not found.');
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', publicUrl);
      if (url.pathname.startsWith('/api/')) return await handleApi(url, req, res);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');
      if (url.pathname === '/login') return login(url, res);
      if (url.pathname === '/callback') {
        return await callback(url, req, res).catch((error) => {
          console.error('Login failed:', error);
          redirect(res, '/?login=failed', []);
        });
      }
      const found = Object.hasOwn(files, url.pathname) && files[url.pathname];
      if (!found) throw new HttpError(404, 'Not found.');
      // no-cache: browsers and Cloudflare check for a new version after every update.
      const about = { ...headers, 'Cache-Control': found.type === 'font/woff2' ? 'max-age=604800' : 'no-cache', ETag: found.tag, Vary: 'Accept-Encoding', ...(secure && { 'Strict-Transport-Security': 'max-age=31536000' }) };
      if (req.headers['if-none-match']?.replace(/^W\//, '') === found.tag) return res.writeHead(304, about).end();
      const packed = /\bgzip\b/.test(req.headers['accept-encoding']?.toString() ?? '') && found.packed;
      res.writeHead(200, { ...about, 'Content-Type': found.type, ...(packed && { 'Content-Encoding': 'gzip' }) }).end(packed || found.body);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : error instanceof FormError ? 400 : 500;
      if (status === 500) console.error('Website error:', error);
      if (res.headersSent) return res.destroy();
      json(res, status, { error: status === 500 ? 'Something went wrong. Try again.' : (error as Error).message });
    }
  });
}
