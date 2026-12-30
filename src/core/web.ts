import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import {
  AttachmentBuilder,
  ChannelType,
  GatewayIntentBits,
  OAuth2Scopes,
  PermissionsBitField,
  type Client,
  type Guild,
  type GuildMember,
  type MessageCreateOptions,
} from 'discord.js';
import { brand } from '../brand.ts';
import { isAllowedUrl } from './address.ts';
import { commandsOf, isTaken, syncCommands } from './commands.ts';
import { dashboard, hasAccess, isAdmin, isShared, theme } from './dashboard.ts';
import { deliver } from './deliver.ts';
import { Download, links } from './export.ts';
import { sendFile } from './files.ts';
import { FormError, readSettings, spaced } from './form.ts';
import { headers, HttpError, json, newCounter, requireWithin, type Counter } from './http.ts';
import { redraw } from './image.ts';
import { countLog, findInLog, log, logFailure, searchLog } from './log.ts';
import { createLogin, type Session } from './login.ts';
import type { AnyModule, Field, Fields, Personal, ChannelList } from './module.ts';
import { modules } from './modules.ts';
import { defaultColor } from './embed.ts';
import { caution, fail, say } from './output.ts';
import { customize, dressBot, usualLook } from './profile.ts';
import { outranks, roleProblem, withOnly } from './roles.ts';
import { personOf, type Store } from './store.ts';

const MAX_BODY = 4 * 1024 * 1024;
/** Searches of a log per minute, for each person. Each one may have to look at every entry. */
const MAX_SEARCHES = 20;
/** Visits of a secret link per minute. A spreadsheet comes once an hour, for each formula. */
const MAX_SHARED = 30;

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
  if (!secure) caution('Website', 'PUBLIC_URL is not HTTPS, so logins are readable on your network. Use it for testing only');
  const access = createLogin(client, { publicUrl, clientSecret });

  function invite(guild?: string) {
    const permissions = new PermissionsBitField(['ViewChannel', 'SendMessages']);
    for (const module of modules) permissions.add(module.permissions ?? []);
    return client.generateInvite({
      scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
      permissions: permissions.freeze(),
      ...(guild && { guild, disableGuildSelect: true }),
    });
  }

  async function readBody(req: IncomingMessage, most = MAX_BODY) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > most) throw new HttpError(413, 'The upload is too large.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  // shortcut: whole forms are in memory while they are read, stream them if many people ever upload at once.
  async function readForm(req: IncomingMessage, most: number) {
    const body = await readBody(req, most);
    return new Response(body, { headers: { 'Content-Type': req.headers['content-type'] ?? '' } }).formData().catch(() => {
      throw new HttpError(400, "The request couldn't be read.");
    });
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

  /** The gate in front of every server: may this user in, right now? */
  async function realMember(guildId: string, userId: string) {
    // Without this intent, Discord doesn't say when someone leaves or loses a role, so ask again every time.
    const force = !client.options.intents.has(GatewayIntentBits.GuildMembers);
    return client.guilds.cache.get(guildId)?.members.fetch({ user: userId, force }).catch(() => null);
  }

  /** The same, but as the role that an administrator is looking through. */
  async function memberOf(guildId: string, { user, viewAs }: Session) {
    const member = await realMember(guildId, user.id);
    const role = viewAs?.guildId === guildId && member?.guild.roles.cache.get(viewAs.roleId);
    return member && role && isAdmin(member) ? withOnly(member, role) : member;
  }

  /** What the website says about the view while it is on. */
  function describeView({ viewAs }: Session) {
    const guild = client.guilds.cache.get(viewAs?.guildId ?? '');
    const role = guild?.roles.cache.get(viewAs!.roleId);
    return viewAs ? { server: viewAs.guildId, serverName: guild?.name ?? '', role: role && role.id !== guild!.id ? role.name : null } : null;
  }

  async function startView(req: IncomingMessage, session: Session) {
    const { server, role } = await readJson(req);
    const member = await realMember(String(server), session.user.id);
    if (!member || !isAdmin(member)) throw new HttpError(403, 'Only administrators can view the website as a role.');
    if (!member.guild.roles.cache.has(String(role))) throw new HttpError(400, 'This role no longer exists.');
    session.viewAs = { guildId: member.guild.id, roleId: String(role) };
    return { hasAccess: hasAccess(store, (await memberOf(member.guild.id, session))!) };
  }

  async function requireAccess(guildId: string, session: Session): Promise<GuildMember> {
    const member = await memberOf(guildId, session);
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
    };
  }

  /** What this person can open. Someone who was let in must not be able to let in others. */
  const pagesFor = (member: GuildMember) => (isAdmin(member) ? [...modules, dashboard, customize] : modules);

  const introduce = ({ id, name, description, look, settings }: AnyModule | Personal<any>) => ({ id, name, description, look: look && { hue: look.hue, icon: look.icon }, fields: settings });

  const isAlwaysOn = (module: AnyModule) => module === dashboard || module === customize;

  function describeModule(module: AnyModule, member: GuildMember) {
    const { guild } = member;
    const now = store.get(guild.id, module);
    const missing = guild.members.me!.permissions.missing(module.permissions ?? []);
    return {
      ...introduce(module),
      commands: commandsOf(module, now.settings),
      shieldedFor: module.shieldedFor,
      alwaysOn: isAlwaysOn(module),
      list: module.list?.name,
      // Access to the dashboard doesn't open it.
      page: module.page?.mayOpen({ settings: now.settings, store, guild }, member) ? module.page.name : undefined,
      pageBefore: module.page?.before,
      report: module.report?.name,
      reportBefore: module.report?.before,
      canPreview: !!module.messages || module === customize,
      canTest: !!module.messages && !module.noTest,
      missing: missing.length ? spaced(missing) : null,
      ...now,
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
  function describeMessage({ label, channel, message, reactions = [], channels }: { label: string; channel?: string | null; message: MessageCreateOptions; reactions?: string[]; channels?: ChannelList }) {
    const image = (message.files ?? []).find((f) => f instanceof AttachmentBuilder)?.attachment as Buffer | undefined;
    const embed = message.embeds?.[0];
    return {
      label,
      channel,
      content: message.content ?? '',
      embed: embed && 'toJSON' in embed ? embed.toJSON() : null,
      buttons: describeButtons(message),
      reactions,
      channels,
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
    const member = module && (await memberOf(guildId, session));
    // One answer for every case, as for the dashboard.
    if (!member) throw new HttpError(404, "The module isn't installed, or you aren't a member of that server.");
    const { id, name, icon } = member.guild;
    const { name: title, read } = module.list!;
    return { server: { id, name, icon }, name: title, ...read(store, member.guild, params.get('q')?.trim().slice(0, 100) ?? '', Math.max(0, Math.trunc(Number(params.get('skip')) || 0))) };
  }

  /** A module's own page, for whoever the module lets in. */
  async function openPage(guildId: string, moduleId: string, session: Session) {
    const module = modules.find((m) => m.id === moduleId && m.page);
    const { enabled, settings } = module ? store.get(guildId, module) : { enabled: false, settings: {} };
    const member = enabled ? await memberOf(guildId, session) : null;
    const context = member && { settings, store, guild: member.guild };
    return member && context && module!.page!.mayOpen(context, member) ? { module: module!, member, context } : null;
  }

  async function answerPage(url: URL, req: IncomingMessage, res: ServerResponse, session: Session) {
    const [, , , guildId, moduleId, ...path] = url.pathname.split('/');
    const open = await openPage(guildId, moduleId, session);
    // One answer for every case, as for the dashboard.
    if (!open) throw new HttpError(404, "The module isn't installed, or you don't have access to it.");
    const { module, member, context } = open;
    const found = await module.page!.answer(context, { member, method: req.method!, path: path.filter(Boolean), query: url.searchParams, body: () => readJson(req), form: (most) => readForm(req, most) });
    if (!(found instanceof Download)) {
      const { id, name, icon } = member.guild;
      return json(res, 200, { server: { id, name, icon }, name: module.page!.name, ...(found as object) });
    }
    const { name, type, body, size, isShown } = found;
    // The second is for names that aren't plain letters.
    const names = `filename="${name.replace(/[^\w. -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
    res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Disposition': `${isShown ? 'inline' : 'attachment'}; ${names}`, 'Cache-Control': 'no-store', ...(size !== undefined && { 'Content-Length': size }) });
    if (typeof body === 'string') return res.end(body);
    // Whoever closes the page ends it early, which is no failure. Neither can be told anymore.
    await pipeline(body, res).catch(() => res.destroy());
  }

  const visits = new Map<string, Counter>();
  /** For spreadsheets, which can't log in: /export/<secret>/<file>. */
  async function sendShared(url: URL, res: ServerResponse) {
    const [, , token, file = ''] = url.pathname.split('/');
    const link = links(store).find(token);
    const module = modules.find((m) => m.id === link?.module_id);
    const guild = client.guilds.cache.get(link?.guild_id ?? '');
    const { enabled, settings } = module && guild ? store.get(guild.id, module) : { enabled: false, settings: {} };
    if (!link || !enabled) throw new HttpError(404, 'Not found.');
    const key = `${link.guild_id} ${link.module_id}`;
    const counter = visits.get(key) ?? newCounter();
    visits.set(key, counter);
    requireWithin(MAX_SHARED, counter, 'requests');
    const body = await module!.page?.shared?.({ settings, store, guild: guild! }, file, !!link.is_full);
    if (body === null || body === undefined) throw new HttpError(404, 'Not found.');
    res.writeHead(200, { ...headers, 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' }).end(body);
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
      say(page.name, `${user.name} changed their own`);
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
      return json(res, 200, { name: brand.name, tagline: brand.tagline, invite: invite(), modules: modules.map((m) => ({ id: m.id, name: m.name, description: m.description, look: m.look, commands: commandsOf(m) })) });
    }

    const session = access.authenticate(req);
    if (route === 'POST logout') return access.logOut(req, res);
    // A role that was deleted meanwhile must not leave them with half of a view.
    if (session.viewAs && !client.guilds.cache.get(session.viewAs.guildId)?.roles.cache.has(session.viewAs.roleId)) delete session.viewAs;
    if (route === 'GET me') {
      const { viewAs } = session;
      // Only the server it is about, as that role finds it.
      const all = viewAs ? session.guilds.filter((g) => g.id === viewAs.guildId).map((g) => ({ ...g, owner: false, admin: false })) : session.guilds;
      const guilds = await Promise.all(
        all.map(async ({ id, name, icon, owner, admin, members }) => {
          const hasBot = client.guilds.cache.has(id);
          const member = hasBot && (admin || viewAs || isShared(store, id)) ? await requireAccess(id, session).catch(() => null) : null;
          if (!admin && !member) return [];
          return [{ id, name, icon, hasBot, invite: invite(id), members, role: owner ? 'Owner' : 'Administrator', ...(member && (await sumUp(member))), ...(viewAs && member && { role: isAdmin(member) ? 'Administrator' : 'Dashboard Access' }) }];
        }),
      );
      const lists = all.flatMap(({ id, name }) => listsOf(id).map((m) => ({ server: name, module: m.id, name: m.list!.name, path: `list/${id}/${m.id}` })));
      // Pages for some roles, which someone may have without access to the dashboard.
      const own = await Promise.all(all.flatMap(({ id, name }) => modules.filter((m) => m.page && client.guilds.cache.has(id)).map(async (m) => ((await openPage(id, m.id, session)) ? [{ isForAll: !!m.page!.forAll, entry: { server: name, module: m.id, name: m.page!.forAll ?? m.page!.name, path: `page/${id}/${m.id}` } }] : []))));
      const pagesOf = (isForAll: boolean) => own.flat().filter((p) => p.isForAll === isForAll).map((p) => p.entry);
      return json(res, 200, { user: session.user, guilds: guilds.flat(), lists: [...lists, ...pagesOf(true)], rolePages: pagesOf(false), viewAs: describeView(session), pages: profile.map(({ id, name }) => ({ id, name })) });
    }
    if (route === 'POST view') return json(res, 200, await startView(req, session));
    if (route === 'DELETE view') {
      delete session.viewAs;
      return json(res, 200, {});
    }
    // It is still the administrator who would be changing things, with rights that the role may not have.
    if (session.viewAs && req.method !== 'GET' && !url.pathname.endsWith('/preview')) throw new HttpError(403, "Nothing can be changed while viewing as a role. Exit the view first.");
    if (root === 'page') return answerPage(url, req, res, session);
    if (route === 'GET list') return json(res, 200, await readList(guildId, what, url.searchParams, session));
    if (root !== 'servers' || !guildId) throw new HttpError(404, 'Not found.');

    if (guildId === 'me' && req.method === 'GET' && action === 'images') return sendImage(personOf(session.user.id), key, res);
    if (guildId === 'me') return json(res, 200, await handlePersonal([moduleId, action, key], req, session));

    const member = await requireAccess(guildId, session);
    if (req.method === 'GET' && what === 'members') return json(res, 200, await findMembers(member.guild, url.searchParams));
    if (req.method === 'GET' && what === 'log') {
      if (!isAdmin(member)) throw new HttpError(404, 'Not found.');
      const { searchParams: q } = url;
      const search = q.get('q')?.trim().slice(0, 100) ?? '';
      const list = (name: string) => q.get(name)?.split(',').filter(Boolean).slice(0, 100) ?? [];
      if (moduleId === 'days') return json(res, 200, countLog(store, guildId, list('at').map(Number).filter(Number.isFinite)));
      if (moduleId === 'people') return json(res, 200, search ? findInLog(store, guildId, search) : []);
      const gone = new AbortController();
      // Whoever typed on doesn't wait for this one anymore.
      res.on('close', () => gone.abort());
      const page = await searchLog(store, guildId, {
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
      }, { signal: gone.signal, begin: () => requireWithin(MAX_SEARCHES, session.searches, 'searches') });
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
      const changes = Object.entries(module.settings as Fields)
        .filter(([key]) => !isDeepStrictEqual(before.settings[key], settings[key]))
        .map(([, field]) => field.label);
      const isSwitched = !isAlwaysOn(module) && enabled !== before.enabled;
      if (isSwitched || changes.length) {
        const title = !isSwitched ? 'Settings Changed' : enabled ? 'Installed' : 'Uninstalled';
        const action = [...new Set(changes)].join(', ');
        log(store, member.guild, module.id, { title, action, who: member });
        say(module === dashboard ? 'Settings' : module.name, `${session.user.name} ${isSwitched ? `${enabled ? 'installed' : 'uninstalled'} it` : `changed ${action}`} in ${member.guild.name}`);
      }
      let warning = await module.saved?.({ settings, store, enabled }, member.guild).catch((error) => {
        fail(module.name, `Saved, but something went wrong in ${member.guild.name}`, error);
        return "Saved, but an error occurred. Check the bot's permissions and save again.";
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
          fail('Commands', `Discord rejected them in ${member.guild.name}`, error);
          warning = "Saved, but Discord rejected the commands. Save again in a minute.";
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
          throw new FormError(`Discord rejected the ${label} message. Check the bot's permissions${channel === null ? ' and your privacy settings' : ''}.`);
        });
      }
      return json(res, 200, {});
    }
    if (req.method === 'POST' && action === 'run' && Object.hasOwn(module.actions ?? {}, key)) {
      if (!before.enabled) throw new FormError(`Install ${module.name} first.`);
      return json(res, 200, { done: await module.actions![key]({ settings: before.settings, store }, member) });
    }
    if (req.method === 'GET' && action === 'report' && module.report) {
      return json(res, 200, await module.report.read(store, member.guild, Math.min(365, Math.max(1, Math.trunc(Number(url.searchParams.get('days'))) || 30))));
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
      if (url.pathname.startsWith('/export/')) return await sendShared(url, res);
      if (url.pathname === '/login') return access.login(url, res);
      if (url.pathname === '/callback') {
        return await access.callback(url, req, res).catch((error) => {
          fail('Website', 'Login failed', error);
          access.fail(res);
        });
      }
      sendFile(url.pathname, req, res, secure);
    } catch (error) {
      // They closed the page, or searched for something else.
      if (error instanceof Error && error.name === 'AbortError') return res.destroy();
      const status = error instanceof HttpError ? error.status : error instanceof FormError ? 400 : 500;
      if (status === 500) fail('Website', 'Something went wrong', error);
      if (res.headersSent || res.destroyed) return res.destroy();
      json(res, status, { error: status === 500 ? 'Something went wrong. Try again.' : (error as Error).message, ...(error instanceof HttpError && error.wait && { wait: error.wait }) });
    }
  });
}
