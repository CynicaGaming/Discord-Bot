import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { DiscordAPIError, PermissionsBitField, RateLimitError, REST, Routes } from 'discord.js';
import { isTooLong, redressBot } from '../src/core/profile.ts';
import { website } from './fake.ts';

const draw = (width: number, height: number, color: string) => {
  const canvas = createCanvas(width, height);
  const pen = canvas.getContext('2d');
  pen.fillStyle = color;
  pen.fillRect(0, 0, width, height);
  return canvas.encode('png');
};

async function setup() {
  const { store, guild, logIn, call } = await website();
  const admin = await logIn('101');
  const told: any[] = [];
  guild.members.editMe = async (changes: any) => void told.push(changes);
  const settings = async () => ((await (await call(admin, 'GET', 'servers/1')).json()) as any).modules.find((m: any) => m.id === 'dashboard').settings;
  const save = async (more: object) => {
    const answer = await call(admin, 'PUT', 'servers/1/modules/dashboard', { enabled: true, settings: { ...(await settings()), ...more } });
    return { status: answer.status, error: ((await answer.json()) as any).error };
  };
  const upload = async (key: string, png: Buffer) => ((await (await call(admin, 'POST', `servers/1/modules/dashboard/images/${key}`, png as any)).json()) as any).value as string;
  return { store, guild, logIn, call, admin, told, settings, save, upload };
}

test('a server gives the bot a name, pictures and a bio of its own', async () => {
  const t = await setup();
  // Both pictures are picked before anything is saved.
  const botAvatar = await t.upload('botAvatar', await draw(512, 512, 'red'));
  const botBanner = await t.upload('botBanner', await draw(1020, 360, 'blue'));
  const shown = await t.call(t.admin, 'GET', `servers/1/modules/dashboard/images/${botAvatar}`);
  assert.deepEqual([shown.status, shown.headers.get('content-type')], [200, 'image/png'], 'the preview can show it');
  assert.equal((await t.save({ botName: ' Tide ', botAvatar, botBanner, botBio: 'Hi there' })).status, 200);
  assert.equal(t.told.length, 1, 'everything in one go');
  const [{ avatar, banner, ...words }] = t.told;
  assert.deepEqual(words, { nick: 'Tide', bio: 'Hi there' });
  assert.deepEqual([avatar, banner].map((png) => Buffer.isBuffer(png) && png.readUInt32BE(16)), [512, 1020]);

  await t.save({ timeZone: 'Europe/Berlin' });
  assert.equal(t.told.length, 1, 'other settings leave it alone');
  await t.save({ botName: '', botAvatar: null });
  assert.deepEqual(t.told[1], { nick: null, avatar: null }, 'empty brings back the usual, and only what changed is sent');

  await redressBot(t.store, t.guild);
  assert.deepEqual([Object.keys(t.told[2]), t.told[2].bio], [['banner', 'bio'], 'Hi there'], 'back after a kick');
});

test('nothing is saved when Discord says no', async () => {
  const t = await setup();
  const refuse = (errors: object, status = 400) => (t.guild.members.editMe = async () => {
    throw new DiscordAPIError({ code: 50035, message: 'Invalid Form Body', errors } as any, 50035, status, 'PATCH', '', {} as any);
  });
  refuse({ avatar: { _errors: [{ code: 'AVATAR_RATE_LIMIT', message: 'You are changing your avatar too fast. Try again later.' }] } });
  assert.match((await t.save({ botName: 'Tide' })).error, /Wait a few minutes/);
  refuse({ nick: { _errors: [{ code: 'BAD', message: 'That name is not allowed.' }] } });
  assert.deepEqual(await t.save({ botName: 'Tide' }), { status: 400, error: "Discord didn't accept how the bot should look: That name is not allowed." });
  t.guild.members.me.permissions = new PermissionsBitField([]);
  assert.match((await t.save({ botName: 'Tide' })).error, /Change Nickname/);
  assert.equal((await t.settings()).botName, '');
});

test('Save answers right away when Discord wants a long wait', async () => {
  // With discord.js itself, since its name for this address is what counts.
  const server = createServer((_, res) => res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '600' }).end('{"retry_after":600}')).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const rest = new REST({ api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, rejectOnRateLimit: isTooLong }).setToken('x');
  await assert.rejects(rest.patch(Routes.guildMember('123456789012345678', '@me'), { body: {} }), RateLimitError);
  server.close();
  assert.equal(isTooLong({ method: 'POST', route: '/channels/:id/messages', retryAfter: 600_000 }), false, 'everything else waits, as before');
});
