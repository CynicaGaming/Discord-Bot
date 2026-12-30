// Stand-ins for Discord, for the tests of every feature.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after } from 'node:test';
import { ChannelType, Collection, IntentsBitField, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { ERROR, handleInteraction as handle, SUCCESS } from '../src/core/interactions.ts';
import type { AnyModule } from '../src/core/module.ts';
import { modules } from '../src/core/modules.ts';
import { openStore as open } from '../src/core/store.ts';
import { createWeb } from '../src/core/web.ts';

// The updater runs these inside the container, where the bot's own settings are there too. A test that needs one sets it.
for (const name of Object.keys(process.env)) if (/^(PUBLIC_URL|DISCORD_|TWITCH_|KICK_|YOUTUBE_)/.test(name)) delete process.env[name];

const { Administrator, ManageRoles, SendMessages } = PermissionFlagsBits;

export const openStore = () => open(':memory:', modules);
export const feature = (id: string) => modules.find((m) => m.id === id)!;
/** Settings before anyone changes them, of a feature or another page. */
export const defaults = (page: string | AnyModule) => openStore().get('1', typeof page === 'string' ? feature(page) : page).settings;

/** Changes what is set for the whole server. */
const forAll = (store: ReturnType<typeof openStore>, changes: any, guildId: string) =>
  store.save(guildId, { id: 'dashboard' }, { enabled: true, settings: { ...store.get(guildId, { id: 'dashboard', settings: {} } as any).settings, ...changes } });
/** Picks the server's log channel. */
export const logTo = (store: ReturnType<typeof openStore>, log: string, guildId = '1') => forAll(store, { log }, guildId);
/** Picks the server's staff roles. */
export const staffIs = (store: ReturnType<typeof openStore>, staff: string[], guildId = '1') => forAll(store, { staff }, guildId);

/** Picks the server's time zone. */
export const zoneIs = (store: ReturnType<typeof openStore>, timeZone: string, guildId = '1') => forAll(store, { timeZone }, guildId);

/** Triggers one of a feature's events. */
export const run = (id: string, event: string, settings: any, store: any, ...args: any[]) =>
  (feature(id).events as any)[event]({ settings: { ...defaults(id), ...settings }, store }, ...args);

export function fakeServer() {
  const guild: any = { id: '1', name: 'Test Server', memberCount: 1204, ownerId: '100', icon: null, iconURL: () => null, available: true };
  const role = (id: string, position: number, permissions = 0n, managed = false) => ({
    id, name: `role${id}`, position, managed, guild, hexColor: '#000000',
    permissions: new PermissionsBitField(permissions),
    get editable() { return !managed && position < 50; },
    comparePositionTo: (other: any) => position - other.position,
  });
  const roles = [
    role('1', 0),
    role('11', 10),
    role('12', 40),
    role('13', 5, SendMessages | ManageRoles),
    role('14', 60),
    role('15', 6, 0n, true),
  ];
  guild.roles = { cache: new Collection(roles.map((r) => [r.id, r])) };
  const member = (id: string, permissions: bigint, highest: any) => {
    const given: string[] = [];
    return {
      id, guild, given, pending: false, displayName: `user${id}`, displayAvatarURL: () => 'http://127.0.0.1:1/none.png',
      user: {
        id, bot: false, username: `name${id}`, displayName: `user${id}`, toString: () => `<@${id}>`,
        displayAvatarURL: () => 'http://127.0.0.1:1/none.png',
      },
      permissions: new PermissionsBitField(permissions),
      roles: { highest, cache: new Map(), add: async (ids: string[]) => given.push(...ids) },
    };
  };
  const members: Record<string, any> = {
    100: member('100', Administrator, roles[1]),
    101: member('101', Administrator, roles[2]),
    102: member('102', SendMessages, roles[1]),
  };
  guild.members = {
    me: { displayName: 'Bot', permissions: new PermissionsBitField(PermissionsBitField.All) },
    fetch: async (who: any) => members[who.user ?? who] ?? Promise.reject(new Error('Unknown Member')),
  };
  const channel = (id: string, allowed: bigint) => ({
    id, name: `channel${id}`, type: ChannelType.GuildText, parent: null, rawPosition: 0,
    isTextBased: () => true, isSendable: () => true, isVoiceBased: () => false, isThread: () => false,
    permissionsFor: () => new PermissionsBitField(allowed),
    sent: [] as any[],
    async send(message: any) { this.sent.push(message); },
  });
  guild.channels = {
    cache: new Collection([['21', channel('21', PermissionsBitField.All)], ['22', channel('22', 0n)]] as [string, any][]),
  };
  guild.emojis = { cache: new Collection() };
  guild.commands = { published: [] as string[][], async set(c: any[]) { this.published.push(c.map((x) => x.name)); } };
  return { guild, members };
}

/** Runs the website against a fake Discord login, where the login code is the user's id. */
export async function website() {
  const { guild, members } = fakeServer();
  const store = openStore();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).startsWith('http://discord.fake/')) return realFetch(url, init);
    if (String(url).endsWith('/oauth2/token')) return Response.json({ access_token: init.body.get('code') });
    const id = init.headers.authorization.slice(7);
    return String(url).includes('/guilds?')
      ? Response.json([
          { id: '1', name: 'Test Server', icon: null, owner: false, permissions: id === '102' ? '0' : '8' },
          { id: '2', name: 'Elsewhere', icon: null, owner: true, permissions: '0' },
        ])
      : Response.json({ id, username: `user${id}`, global_name: null, avatar: null });
  }) as typeof fetch;
  const client: any = {
    options: { rest: { api: 'http://discord.fake' }, intents: new IntentsBitField(['GuildMembers']) },
    application: { id: '999', description: 'One bot for everything.' },
    user: { displayName: 'Bot', username: 'bot', displayAvatarURL: () => 'http://127.0.0.1:1/none.png', bannerURL: () => null },
    guilds: { cache: new Collection([['1', guild]]) },
    generateInvite: () => 'https://discord.com/invite',
    users: { cache: new Map(), fetch: async (id: string) => members[id]?.user },
  };
  guild.client = client;
  const server = createWeb(client, store, { publicUrl: 'http://localhost', clientSecret: 'secret' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  after(() => {
    server.close();
    globalThis.fetch = realFetch;
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function logIn(id: string) {
    const start = await realFetch(`${base}/login?to=1`, { redirect: 'manual' });
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    const cookie = start.headers.getSetCookie()[0].split(';')[0];
    const done = await realFetch(`${base}/callback?code=${id}&state=${state}`, { redirect: 'manual', headers: { cookie } });
    assert.equal(done.headers.get('location'), '/#1');
    return done.headers.getSetCookie().find((c) => c.startsWith('session='))!.split(';')[0];
  }
  const call = (cookie: string, method: string, path: string, body?: any, origin = 'http://localhost') =>
    realFetch(`${base}/api/${path}`, {
      method,
      headers: { cookie, origin },
      body: body instanceof Uint8Array || body instanceof FormData ? (body as any) : body && JSON.stringify(body),
    });
  return { base, realFetch, store, guild, members, logIn, call };
}

/** An answer in an embed as { content, flags, components }, which is easier to test. How it looks is tested in bot.test.ts. */
const read = new WeakSet();
export function plain(m: any) {
  if (read.has(m)) return m;
  const [e, ...more] = m?.embeds?.map((e: any) => e.data ?? e) ?? [];
  // A notice: its text is added, and the embed stays. Messages that admins write have no content next to an embed.
  if (e && e.color !== ERROR && e.color !== SUCCESS && m.content !== undefined) {
    const added = { ...m, content: [m.content, e.description, e.footer && `-# ${e.footer.text}`].filter(Boolean).join('\n') };
    read.add(added);
    return added;
  }
  if (e?.color !== ERROR && e?.color !== SUCCESS) return m;
  const { embeds, content, components, ...rest } = m;
  return { ...rest, content: [e.description ?? e.title, content].filter(Boolean).join('\n\n'), ...(components?.length && { components }), ...(more.length && { embeds: m.embeds.slice(1) }) };
}

/** The bot's own, with answers as above. */
export async function handleInteraction(interaction: any, modules: any, store: any) {
  for (const way of ['reply', 'editReply', 'followUp', 'update']) {
    const send = interaction[way];
    if (send) interaction[way] = (m: any) => send.call(interaction, plain(m));
  }
  return handle(interaction, modules, store);
}
