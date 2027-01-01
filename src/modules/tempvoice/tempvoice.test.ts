import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, Collection, OverwriteType, SnowflakeUtil, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, staffIs, plain } from '../../../test/fake.ts';
import { voices } from './data.ts';

const module = feature('tempvoice');
const { Connect, ViewChannel, SendMessages, Speak, Stream, Administrator } = PermissionFlagsBits;
const CREATOR = { id: 'c1', name: 'Join Me', category: null, channelName: "{username}'s Room {number}", limit: 0, access: 'open' };

/** Channel ids are never used twice. */
let next = 500;
/** The bot pauses for a few seconds after making a channel. */
let ahead = 0;
const realNow = Date.now;
Date.now = () => realNow() + ahead;
const wait = () => (ahead += 60_000);

function setup(more: any = {}, creators: any[] = [CREATOR]) {
  wait();
  const { guild, members } = fakeServer();
  const store = openStore();
  const values: any = withDefaults(module.settings, { ...more, creators } as any);
  store.save('1', module, { enabled: true, settings: values });
  const settings = () => store.get('1', module).settings as any;
  const calls: string[] = [];
  guild.client = { user: { id: '999' }, guilds: { cache: new Collection([['1', guild]]) } };
  guild.maximumBitrate = 96_000;
  guild.voiceStates = { cache: new Collection() };
  guild.members.me.permissions = new PermissionsBitField(PermissionsBitField.All & ~Administrator & ~Stream);
  guild.members.cache = new Collection(Object.entries(members));
  const fetchOne = guild.members.fetch;
  guild.members.fetch = async (who: any) => (Array.isArray(who?.user) ? guild.members.cache.filter((_: any, id: string) => who.user.includes(id)) : fetchOne(who));

  const overwritesOf = (list: any[]) => ({
    cache: new Collection(list.map((o) => [o.id, { ...o, allow: new PermissionsBitField(o.allow), deny: new PermissionsBitField(o.deny) }])),
    async set(list: any[]) { channel(this).permissionOverwrites = overwritesOf(list); calls.push('permissions'); },
  });
  const channel = (overwrites: any) => guild.channels.cache.find((c: any) => c.permissionOverwrites === overwrites);
  const sent: any[] = [];
  guild.channels.create = async (options: any) => {
    const id = String(next++);
    const made: any = {
      parentId: null, rtcRegion: null, videoQualityMode: null, nsfw: false, bitrate: 64_000, userLimit: 0,
      ...options, id, guild, get parent() { return guild.channels.cache.get(made.parentId ?? options.parent) ?? null; }, isDMBased: () => false, isTextBased: () => true, isSendable: () => true,
      permissionOverwrites: overwritesOf(options.permissionOverwrites),
      async delete() { calls.push(`delete ${made.name}`); guild.channels.cache.delete(id); await fire('channelDelete', made); },
      async setName(name: string) { calls.push(`name ${name}`); made.name = name; },
      async setUserLimit(limit: number) { calls.push(`limit ${limit}`); made.userLimit = limit; },
      async edit(changes: any) { calls.push(`edit ${changes.name}`); Object.assign(made, changes); },
      async send(message: any) { made.lastMessageId = SnowflakeUtil.generate({ timestamp: Date.now() }).toString(); sent.push({ id: `p${id}`, channel: id, ...message }); return { id: `p${id}` }; },
      messages: { edit: async (_: string, message: any) => { sent.push({ edited: true, channel: id, ...message }); return {}; } },
    };
    guild.channels.cache.set(id, made);
    calls.push(`create ${made.name}`);
    return made;
  };
  const fire = (event: string, ...args: any[]) => (module.events as any)[event]({ settings: settings(), store }, ...args);
  /** Someone joins, switches or leaves. */
  const go = async (id: string, channelId: string | null) => {
    const before = guild.voiceStates.cache.get(id) ?? { id, guild, channelId: null, member: members[id] };
    const now = { id, guild, channelId, member: members[id], disconnect: async () => void go(id, null) };
    if (channelId) guild.voiceStates.cache.set(id, now);
    else guild.voiceStates.cache.delete(id);
    await fire('voiceStateUpdate', before, now);
  };
  for (const [id, member] of Object.entries(members)) {
    member.voice = {
      get channelId() { return guild.voiceStates.cache.get(id)?.channelId ?? null; },
      setChannel: async (to: any) => go(id, to.id ?? to),
      disconnect: () => go(id, null),
    };
  }
  /** Presses a button, or sends a menu or form. Returns what the person was told. */
  const press = async (id: string, kind: 'Button' | 'StringSelectMenu' | 'UserSelectMenu' | 'Modal', action: string, channelId: string, input: any = []) => {
    const said: any[] = [];
    const say = async (message: any) => void said.push(plain(message));
    const is = (name: string) => () => kind === name;
    await module.component!(
      {
        guild, member: members[id], message: { id: `p${channelId}` }, values: input, inCachedGuild: () => true,
        members: new Collection([].concat(input).filter((x) => members[x]).map((x) => [x, members[x]])),
        fields: { getTextInputValue: () => input },
        isButton: is('Button'), isStringSelectMenu: is('StringSelectMenu'), isUserSelectMenu: is('UserSelectMenu'), isModalSubmit: is('Modal'),
        channelId, deferUpdate: async () => {}, deferReply: async () => {}, reply: say, editReply: say, showModal: say,
      } as any,
      { settings: settings(), store, guild } as any, action, channelId,
    );
    // Discord reports what came of it on its own time.
    await new Promise((resolve) => setImmediate(resolve));
    return said.at(-1);
  };
  const tick = () => module.tick!(guild.client, store);
  const publish = (enabled = true) => module.saved!({ settings: settings(), store, enabled } as any, guild, {} as any);
  const can = (channelId: string, id: string) => {
    const { allow, deny } = guild.channels.cache.get(channelId).permissionOverwrites.cache.get(id) ?? { allow: new PermissionsBitField(), deny: new PermissionsBitField() };
    const say = (bit: bigint) => (allow.has(bit) ? 'yes' : deny.has(bit) ? 'no' : '-');
    return `see ${say(ViewChannel)}, join ${say(Connect)}`;
  };
  const named = (name: string) => guild.channels.cache.find((c: any) => c.name === name);
  const lines = () => store.db.prepare('SELECT title, action FROM log_entry ORDER BY id').all().map((l: any) => `${l.title}: ${l.action}`);
  return { guild, members, store, settings, data: voices(store), calls, sent, go, press, tick, publish, can, named, lines, fire };
}

/** A server where user102 made a channel. */
async function withChannel(more: any = {}, creator: any = {}) {
  const t = setup(more, [{ ...CREATOR, ...creator }]);
  await t.publish();
  await t.go('102', t.named('Join Me').id);
  const id = t.members[102].voice.channelId;
  return { ...t, id, channel: t.guild.channels.cache.get(id) };
}

test('joining the creator channel makes a channel, which goes when everyone has left', async () => {
  const t = await withChannel();
  assert.equal(t.channel.name, "user102's Room 1");
  assert.equal(t.sent[0].embeds[0].data.title, 'Channel Controls');
  assert.equal(t.data.get(t.id)!.panel_id, `p${t.id}`);
  await t.go('101', t.id);
  await t.go('102', null);
  assert.ok(t.guild.channels.cache.has(t.id), 'someone is still there');
  assert.match(t.sent.at(-1).embeds[0].data.description, /has left/);
  // A second one gets the next number.
  await t.go('100', t.named('Join Me').id);
  assert.ok(t.named("user100's Room 2"));
  await t.go('101', null);
  assert.ok(!t.guild.channels.cache.has(t.id));
  assert.equal(t.data.get(t.id), undefined);
  assert.ok(t.named('Join Me'), 'the creator channel stays');
  assert.deepEqual(t.lines(), ['Voice Channel Created: ', 'Voice Channel Created: ', "Voice Channel Deleted: user102's Room 1"]);
});

test('bots alone do not keep a channel, but strangers do', async () => {
  const t = await withChannel();
  const { cache } = t.guild.voiceStates;
  cache.set('b', { id: 'b', channelId: t.id, member: { user: { bot: true } } });
  cache.set('s', { id: 's', channelId: t.id, member: null });
  await t.go('102', null);
  assert.ok(t.guild.channels.cache.has(t.id));
  cache.delete('s');
  await t.go('101', t.id);
  await t.go('101', null);
  assert.ok(!t.guild.channels.cache.has(t.id));
});

test('who joins the creator channel again goes back to their own', async () => {
  const t = await withChannel();
  await t.go('101', t.id);
  wait();
  await t.go('102', t.named('Join Me').id);
  assert.equal(t.members[102].voice.channelId, t.id);
  assert.equal(t.calls.filter((c) => c.startsWith('create user102')).length, 1);
});

test('members without permission are sent away', async () => {
  const t = setup({ allowedRoles: ['12'] });
  await t.publish();
  await t.go('102', t.named('Join Me').id);
  assert.equal(t.members[102].voice.channelId, null);
  assert.deepEqual(t.calls, ['create Join Me']);
});

test('a new channel copies the permissions of the creator channel, as far as the bot may', async () => {
  const t = setup({}, [{ ...CREATOR, access: 'locked' }]);
  staffIs(t.store, ['12']);
  await t.publish();
  const home = t.named('Join Me');
  const at = (id: string, allow: bigint, deny: bigint) => home.permissionOverwrites.cache.set(id, { id, type: OverwriteType.Role, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny) });
  at('1', 0n, Speak | Stream);
  at('11', Connect | Speak, 0n);
  at('77', Connect, 0n);
  assert.match((await t.publish())!, /Saved, but new channels can't copy permissions that the bot doesn't have: Stream\./);
  await t.go('102', home.id);
  const id = t.members[102].voice.channelId;
  const { cache } = t.guild.channels.cache.get(id).permissionOverwrites;
  assert.deepEqual([cache.get('1').deny.has(Speak), cache.get('1').deny.has(Stream), cache.get('11').allow.has(Speak)], [true, false, true]);
  assert.equal(t.can(id, '1'), 'see -, join no');
  assert.equal(t.can(id, '11'), 'see -, join -', 'a role let in by name must not get into a locked channel');
  assert.equal(t.can(id, '12'), 'see yes, join yes', 'staff');
  assert.equal(t.can(id, '102'), 'see yes, join yes', 'its owner');
  assert.equal(t.can(id, '999'), 'see yes, join yes', 'the bot');
  assert.ok(!cache.has('77'), 'a deleted role');
});

test('owners decide who can join', async () => {
  const t = await withChannel();
  await t.press('102', 'StringSelectMenu', 'access', t.id, ['hidden']);
  assert.equal(t.can(t.id, '1'), 'see no, join no');
  assert.match((await t.press('102', 'UserSelectMenu', 'invited', t.id, ['101', '102', '999'])).content, /<@101> can now join\./);
  assert.equal(t.can(t.id, '101'), 'see yes, join yes');
  assert.deepEqual(t.sent.at(-1).allowedMentions, { users: ['101'] });
  await t.press('102', 'StringSelectMenu', 'access', t.id, ['open']);
  assert.equal(t.can(t.id, '1'), 'see -, join -');

  t.members[101].permissions = new PermissionsBitField(0n);
  await t.go('101', t.id);
  await t.press('102', 'UserSelectMenu', 'removed', t.id, ['101']);
  assert.equal(t.members[101].voice.channelId, null);
  assert.equal(t.can(t.id, '101'), 'see -, join no');
  assert.deepEqual(t.data.get(t.id)!.choices, { access: 'open', invited: [], removed: ['101'] });
  await assert.rejects(t.press('102', 'UserSelectMenu', 'removed', t.id, ['101', '100']), /user100 is an administrator/);
  assert.match((await t.press('102', 'UserSelectMenu', 'removed', t.id, [])).content, /was updated/);
  assert.equal(t.can(t.id, '101'), 'see -, join -');
});

test('only the owner and staff can use the controls, and only those that are on', async () => {
  const t = await withChannel({ rename: false });
  t.members[101].permissions = new PermissionsBitField(0n);
  for (const [kind, action, input] of [['Button', 'invite'], ['Modal', 'limited', '5'], ['StringSelectMenu', 'access', ['hidden']], ['StringSelectMenu', 'given', ['101']]] as any) {
    await assert.rejects(t.press('101', kind, action, t.id, input), /belongs to <@102>/, action);
  }
  await t.press('100', 'Modal', 'limited', t.id, '5');
  assert.equal(t.channel.userLimit, 5);
  await assert.rejects(t.press('102', 'Modal', 'named', t.id, 'New'), /turned off/);
  await assert.rejects(t.press('102', 'Modal', 'limited', t.id, '-1'), /from 1 to 99/);
  await assert.rejects(t.press('102', 'Button', 'invite', '21'), /was deleted/);
  const labels = t.sent[0].components.flatMap((row: any) => row.components.map((c: any) => c.data.label ?? c.data.placeholder));
  assert.deepEqual(labels, ['Who Can Join', 'Invite', 'Kick', 'Block', 'Member Limit', 'Transfer']);
});

test('Discord\'s limit on new names is told instead of waited for', async () => {
  const t = await withChannel();
  await t.press('102', 'Modal', 'named', t.id, 'One');
  await t.press('102', 'Modal', 'named', t.id, 'Two');
  await assert.rejects(t.press('102', 'Modal', 'named', t.id, 'Three'), /Discord allows two renames every ten minutes/);
  assert.equal(t.channel.name, 'Two');
});

test('a channel can be claimed once its owner has left, and given away', async () => {
  const t = await withChannel();
  t.members[101].permissions = new PermissionsBitField(0n);
  await t.go('101', t.id);
  await assert.rejects(t.press('101', 'Button', 'claim', t.id), /<@102> is still in this channel/);
  await t.press('102', 'StringSelectMenu', 'access', t.id, ['locked']);
  await t.go('102', null);
  await assert.rejects(t.press('100', 'Button', 'claim', t.id), /Join this channel first/);
  await t.press('101', 'Button', 'claim', t.id);
  assert.equal(t.data.get(t.id)!.owner_id, '101');
  assert.equal(t.can(t.id, '102'), 'see yes, join yes', 'the one before can come back');
  await assert.rejects(t.press('102', 'Modal', 'limited', t.id, '3'), /belongs to <@101>/);
  await assert.rejects(t.press('101', 'StringSelectMenu', 'given', t.id, ['102']), /This member left the channel/);
  await t.go('102', t.id);
  await t.press('101', 'StringSelectMenu', 'given', t.id, ['102']);
  assert.equal(t.data.get(t.id)!.owner_id, '102');
});

test('owners can kick, which is not the same as blocking', async () => {
  const t = await withChannel();
  t.members[101].permissions = new PermissionsBitField(0n);
  await assert.rejects(t.press('102', 'Button', 'kick', t.id), /can be kicked/);
  await t.go('101', t.id);
  await t.go('100', t.id);
  const asked = await t.press('102', 'Button', 'kick', t.id);
  assert.deepEqual(asked.components[0].components[0].options.map((o: any) => o.data.label), ['user101'], 'neither themselves nor staff');
  await assert.rejects(t.press('101', 'StringSelectMenu', 'kicked', t.id, ['102']), /belongs to <@102>/);
  assert.match((await t.press('102', 'StringSelectMenu', 'kicked', t.id, ['101', '100'])).content, /^<@101> left the channel\.$/);
  assert.equal(t.members[100].voice.channelId, t.id, 'staff stay, whatever the menu sends');
  assert.equal(t.members[101].voice.channelId, null);
  assert.equal(t.can(t.id, '101'), 'see -, join -', 'they can come back');
  assert.ok(t.lines().includes('Kicked From Voice Channel: @user101'));
  await assert.rejects(t.press('102', 'StringSelectMenu', 'kicked', t.id, ['101']), /This member left the channel/);

  const strict = await withChannel({ kick: false });
  strict.members[101].permissions = new PermissionsBitField(0n);
  await strict.go('101', strict.id);
  await assert.rejects(strict.press('102', 'Button', 'kick', strict.id), /turned off/);
  await strict.press('102', 'UserSelectMenu', 'removed', strict.id, ['101']);
  assert.deepEqual([strict.members[101].voice.channelId, strict.can(strict.id, '101')], [strict.id, 'see -, join no'], 'a block is no way around it');
});

test('the controls follow a limit that staff change in Discord', async () => {
  const t = await withChannel();
  const before = { ...t.channel };
  t.channel.userLimit = 3;
  await t.fire('channelUpdate', before, t.channel);
  assert.equal(t.sent.at(-1).embeds[0].data.fields[1].value, '3');
});

test('creator channels follow the settings, and the settings follow Discord', async () => {
  const t = setup();
  const save = (creators: any[]) => {
    t.store.save('1', module, { enabled: true, settings: { ...t.settings(), creators } });
    return t.publish();
  };
  assert.equal(await t.publish(), undefined);
  await t.publish();
  assert.deepEqual(t.calls, ['create Join Me'], 'once');
  await save([{ ...CREATOR, name: 'Start Here' }, { ...CREATOR, id: 'c2', name: 'Duo' }]);
  assert.deepEqual(t.calls.slice(1), ['edit Start Here', 'create Duo']);
  await save([{ ...CREATOR, name: 'Start Here' }]);
  assert.ok(!t.named('Duo'));
  assert.match((await t.publish(false))!, /Saved\. Creator channels stay in the server, but are inactive until the module is installed again/);
  // Deleted in Discord, it doesn't come back.
  await t.named('Start Here').delete();
  assert.deepEqual(t.settings().creators, []);
  await t.tick();
  assert.equal(t.named('Start Here'), undefined);
  assert.match((await t.publish())!, /Add a creator channel/);
});

test('the bot catches up with what it missed', async () => {
  const t = setup();
  t.guild.members.me.permissions = new PermissionsBitField(PermissionsBitField.All & ~Administrator & ~Connect);
  assert.match((await t.publish())!, /Saved, but the bot is missing permissions: Connect\./);
  await t.tick();
  assert.deepEqual(t.calls, []);
  t.guild.members.me.permissions = new PermissionsBitField(PermissionsBitField.All);
  await t.tick();
  const home = t.named('Join Me');
  assert.ok(home, 'made once the permission is there, without saving again');
  // Joined while the bot was away.
  t.guild.voiceStates.cache.set('102', { id: '102', guild: t.guild, channelId: home.id, member: t.members[102] });
  await t.tick();
  const id = t.members[102].voice.channelId;
  assert.notEqual(id, home.id);
  // Left while it was away, with the module off since.
  t.guild.voiceStates.cache.clear();
  t.store.save('1', module, { enabled: false, settings: t.settings() });
  await t.tick();
  assert.ok(t.guild.channels.cache.has(id), 'a new channel gets a moment');
  t.store.db.exec('UPDATE voice_channel SET created_at = 0');
  t.guild.available = false;
  await t.tick();
  assert.ok(t.guild.channels.cache.has(id), 'an outage says nothing about who is there');
  t.guild.available = true;
  await t.tick();
  assert.ok(!t.guild.channels.cache.has(id));
  assert.ok(home.type === ChannelType.GuildVoice && t.guild.channels.cache.has(home.id));
});

/** A server with a creator channel for text, where user102 made a channel. */
async function withText(more: any = {}, creator: any = {}) {
  const t = setup(more, [{ ...CREATOR, name: 'Make One', kind: 'text', prompt: 'Press it.', idle: 2, ...creator }]);
  await t.publish();
  const home = t.named('Make One');
  const ask = async (who: string) => {
    const said: any[] = [];
    await module.component!(
      { guild: t.guild, member: t.members[who], channelId: home.id, inCachedGuild: () => true, deferReply: async () => {}, editReply: async (m: any) => void said.push(plain(m).content) } as any,
      { settings: t.settings(), store: t.store, guild: t.guild } as any, 'create', 'c1',
    );
    return said[0] as string;
  };
  const told = await ask('102');
  const id = /<#(\d+)>/.exec(told)![1];
  const mayWrite = (channel: string, who: string) => {
    const { allow, deny } = t.guild.channels.cache.get(channel).permissionOverwrites.cache.get(who) ?? {};
    return allow?.has(SendMessages) ? 'yes' : deny?.has(SendMessages) ? 'no' : '-';
  };
  return { ...t, home, ask, told, id, channel: t.guild.channels.cache.get(id), mayWrite };
}

test('a button makes a text channel, which goes once nobody writes anymore', async () => {
  const t = await withText();
  assert.deepEqual([t.home.type, t.mayWrite(t.home.id, '1'), t.sent[0].embeds[0].data.description], [ChannelType.GuildText, 'no', 'Press it.']);
  assert.match(t.told, /^Your channel is <#/);
  assert.deepEqual([t.channel.type, t.channel.name, t.mayWrite(t.id, '1'), t.mayWrite(t.id, '102')], [ChannelType.GuildText, "user102's Room 1", '-', 'yes']);
  const [{ data }] = t.sent[1].embeds;
  assert.match(data.description, /deleted after 2 hours without a message/);
  assert.deepEqual(data.fields.map((f: any) => f.name), ['Who Can Write']);
  assert.deepEqual(t.sent[1].components.flatMap((r: any) => r.components.map((c: any) => c.data.label ?? c.data.placeholder)), ['Who Can Write', 'Invite', 'Block', 'Rename', 'Transfer', 'Delete']);

  assert.equal(await t.ask('102'), `Your channel is <#${t.id}>.`);
  assert.notEqual(await t.ask('101'), t.told);

  ahead += 90 * 60_000;
  t.channel.lastMessageId = SnowflakeUtil.generate({ timestamp: Date.now() }).toString();
  ahead += 90 * 60_000;
  await t.tick();
  assert.ok(t.guild.channels.cache.has(t.id), 'someone wrote less than two hours ago');
  assert.equal(t.data.inGuild('1').length, 1, 'nobody wrote in the other one');
  ahead += 60 * 60_000;
  await t.tick();
  assert.ok(!t.guild.channels.cache.has(t.id));
  assert.ok(t.named('Make One'), 'the creator channel stays');
  assert.deepEqual(t.lines().filter((l) => /^Text/.test(l)).map((l) => l.split(':')[0]), ['Text Channel Created', 'Text Channel Created', 'Text Channel Deleted', 'Text Channel Deleted']);
});

test('the owner of a text channel decides who can write, and can give it away or delete it', async () => {
  const t = await withText();
  // Someone who isn't staff.
  t.members[101].permissions = new PermissionsBitField();
  await t.press('102', 'StringSelectMenu', 'access', t.id, ['locked']);
  assert.deepEqual([t.can(t.id, '1'), t.mayWrite(t.id, '1')], ['see -, join -', 'no']);
  await t.press('102', 'UserSelectMenu', 'invited', t.id, ['101']);
  assert.equal(t.mayWrite(t.id, '101'), 'yes');
  await t.press('102', 'StringSelectMenu', 'access', t.id, ['hidden']);
  assert.deepEqual([t.can(t.id, '1'), t.can(t.id, '101')], ['see no, join -', 'see yes, join -']);
  await t.press('102', 'UserSelectMenu', 'removed', t.id, ['101']);
  assert.equal(t.can(t.id, '101'), 'see no, join -');
  for (const action of ['kick', 'limit', 'claim']) await assert.rejects(t.press('102', 'Button', action, t.id), /turned off/, action);

  await assert.rejects(t.press('101', 'Button', 'delete', t.id), /belongs to <@102>/);
  await t.press('102', 'UserSelectMenu', 'given', t.id, ['101']);
  assert.equal(t.data.get(t.id)!.owner_id, '101');
  await assert.rejects(t.press('102', 'Button', 'deleted', t.id), /belongs to <@101>/);
  assert.match((await t.press('101', 'Button', 'delete', t.id)).content, /deletes the channel/);
  assert.ok(t.guild.channels.cache.has(t.id), 'not before it is confirmed');
  await t.press('101', 'Button', 'deleted', t.id);
  assert.deepEqual([t.guild.channels.cache.has(t.id), t.data.get(t.id)], [false, undefined], 'also right after someone wrote');
});

test('roles decide who can make a text channel, and a creator channel can change its kind', async () => {
  const t = await withText();
  t.store.save('1', module, { enabled: true, settings: { ...t.settings(), allowedRoles: ['13'] } });
  await assert.rejects(t.ask('101'), /Your roles don't let you create a channel/);
  await t.publish();
  assert.equal(t.sent.at(-1).edited, true, 'the message with the button is kept');
  t.store.save('1', module, { enabled: true, settings: { ...t.settings(), allowedRoles: [], creators: [{ ...t.settings().creators[0], kind: 'voice' }] } });
  await t.publish();
  assert.ok(!t.guild.channels.cache.has(t.home.id));
  assert.equal(t.named('Make One').type, ChannelType.GuildVoice);
  await t.go('100', t.named('Make One').id);
  assert.ok(t.data.inGuild('1').some((v) => !v.choices.text), 'and works as one');
});

test('a voice channel can not be deleted with the button of a text channel', async () => {
  const t = await withChannel();
  await assert.rejects(t.press('102', 'Button', 'deleted', t.id), /turned off/);
  assert.ok(t.guild.channels.cache.has(t.id));
});
