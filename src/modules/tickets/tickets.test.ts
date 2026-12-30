import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, Collection, MessageType, PermissionFlagsBits as P, SnowflakeUtil } from 'discord.js';
import { modules } from '../../core/modules.ts';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, staffIs, website, handleInteraction, plain } from '../../../test/fake.ts';
import { check } from './automation.ts';
import { typeOf } from './channel.ts';
import { contents } from './content.ts';
import { tickets } from './data.ts';
import { awayUntil, isOpen } from './hours.ts';
import { answerMessages, nextQuestions } from './open.ts';
import { settings as fields, typeById, upgrade, withStaff } from './settings.ts';
import { statsEmbed } from './stats.ts';
import { makeTranscript } from './transcript.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const STAFF = '11';
const [OWNER, MEMBER, HELPER, OUTSIDER] = ['100', '102', '103', '104'];

/** A server with one ticket type, whose staff is the helper. The owner is an administrator. */
function setup(type: any = {}, more: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  const settings: any = withDefaults(fields, {
    transcriptChannel: '21',
    // Given to both: the type ignores shared settings unless it is told to use its own.
    ...type,
    panels: [{ id: 'p', channel: '21', types: [{ id: 't', name: 'Support', ...type }] }],
    ...more,
  } as any);
  store.save('1', feature('tickets'), { enabled: true, settings });
  staffIs(store, [STAFF]);

  const base = members[MEMBER];
  for (const id of [HELPER, OUTSIDER]) members[id] = { ...base, id, user: { ...base.user, id, displayName: `user${id}` }, roles: { ...base.roles, cache: new Map() } };
  members[HELPER].roles.cache.set(STAFF, {});
  const dms: any[] = [];
  for (const m of Object.values<any>(members)) {
    Object.assign(m.user, { username: m.user.displayName, createdTimestamp: 0, send: async (x: any) => void dms.push({ to: m.id, ...plain(x) }) });
    Object.assign(m, { joinedTimestamp: 0, displayName: m.user.displayName, toString: () => `<@${m.id}>` });
  }
  guild.client = { user: { id: '999' }, users: { cache: new Map(), fetch: async (id: string) => members[id].user } };
  guild.members.cache = new Map();

  let next = 500;
  guild.channels.create = async (options: any) => {
    const id = `${next++}`;
    const channel: any = {
      ...options, id, access: options.permissionOverwrites, sent: [], history: new Collection(), deleted: false,
      isTextBased: () => true, isSendable: () => true, isThread: () => false,
      send: async (m: any) => (channel.sent.push(typeof m === 'string' ? { content: m } : plain(m)), { id: `m${channel.sent.length}` }),
      permissionOverwrites: { cache: new Map(), set: async (list: any) => void (channel.access = list) },
      messages: { edit: async () => {}, fetch: async () => channel.history },
      delete: async () => void ((channel.deleted = true), guild.channels.cache.delete(id)),
    };
    guild.channels.cache.set(id, channel);
    return channel;
  };
  const log = guild.channels.cache.get('21');

  /** Presses a button, or sends a form when `values` is given. Returns everything the person was told. */
  async function press(who: string, customId: string, values?: Record<string, string>, inServer = true) {
    const said: any[] = [];
    const say = async (m: any) => void said.push(typeof m === 'string' ? { content: m } : plain(m));
    const i: any = {
      customId, guild: inServer ? guild : null, member: inServer ? members[who] : null, user: members[who].user, client: { guilds: { cache: new Map([['1', guild]]) } },
      message: { flags: { has: () => false }, content: 'Closed' }, deferred: false, replied: false, ephemeral: null,
      isMessageComponent: () => !values, isButton: () => !values, isModalSubmit: () => !!values, isStringSelectMenu: () => false,
      isFromMessage: () => true, inCachedGuild: () => inServer, isRepliable: () => true,
      deferReply: async () => void ((i.deferred = true), (i.ephemeral = true)), deferUpdate: async () => void (i.deferred = true),
      reply: say, followUp: say, editReply: say, update: say, showModal: async (m: any) => void said.push({ form: m.toJSON() }),
      fields: { fields: new Map(Object.entries(values ?? {})), getTextInputValue: (k: string) => values![k] },
    };
    await handleInteraction(i, modules, store);
    return said;
  }
  const data = tickets(store);
  const desk: any = { get settings() { return withStaff(settings, store, '1'); }, store, guild };
  const latest = () => data.since('1', 0).at(-1)!;
  const room = () => guild.channels.cache.get(latest().channel_id!);
  const open = async (who = MEMBER) => (await press(who, 'tickets:open:t'), latest());
  const canSee = (channel: any) =>
    channel.access.filter((o: any) => o.allow.includes(P.ViewChannel)).map((o: any) => o.id).filter((id: string) => id !== '999').sort();
  const say = (who: string, at: number) =>
    feature('tickets').events!.messageCreate!({ settings, store }, {
      author: { id: who, bot: false }, member: members[who], guild, channelId: latest().channel_id, createdTimestamp: at, inGuild: () => true,
    } as any);
  return { guild, members, store, settings, data, desk, press, open, latest, room, canSee, say, dms, log };
}

// ---------- Access ----------

test('a ticket is visible to its staff, the member and whoever staff add, and nobody else', async () => {
  const t = setup();
  await t.open();
  const channel = t.room();
  assert.equal(channel.name, 'Support-0001');
  assert.deepEqual(t.canSee(channel), [MEMBER, STAFF]);
  assert.ok(channel.access.find((o: any) => o.id === '1').deny.includes(P.ViewChannel), 'everyone else is shut out');
  assert.deepEqual(channel.sent[0].allowedMentions, { users: [MEMBER], roles: [STAFF] });

  const { setMember } = await import('./actions.ts');
  await setMember(t.desk, t.latest(), t.members[OUTSIDER], true, HELPER);
  assert.deepEqual(t.canSee(channel), [MEMBER, OUTSIDER, STAFF]);
  await setMember(t.desk, t.latest(), t.members[OUTSIDER], false, HELPER);
  assert.deepEqual(t.canSee(channel), [MEMBER, STAFF]);

  await t.press(HELPER, 'tickets:closed:1', { reason: 'Done' });
  assert.deepEqual(t.canSee(channel), [STAFF], 'a closed ticket is for staff only');
});

test('claiming leaves the other staff with full access', async () => {
  const t = setup();
  await t.open();
  await t.press(HELPER, 'tickets:claim:1');
  assert.equal(t.latest().claimed_by, HELPER);
  assert.deepEqual(t.canSee(t.room()), [MEMBER, HELPER, STAFF].sort());
  assert.ok(t.room().access.find((o: any) => o.id === STAFF).allow.includes(P.SendMessages));
  assert.match((await t.press(OWNER, 'tickets:claim:1'))[0].content, /already claimed/);
});

test('buttons only work for the people they are meant for', async () => {
  const t = setup({ memberCloses: false, application: true });
  await t.open();
  for (const who of [MEMBER, OUTSIDER]) {
    for (const action of ['claim', 'unclaim', 'approve', 'deny', 'reopen', 'delete']) {
      const [answer] = await t.press(who, `tickets:${action}:1`);
      assert.match(answer.content, /Only administrators/, `${who} ${action}`);
    }
    // Sent by hand, without ever seeing the form.
    for (const action of ['closed', 'approved', 'denyd']) assert.match((await t.press(who, `tickets:${action}:1`, { reason: '' }))[0].content, /Only administrators/);
    assert.match((await t.press(who, 'tickets:close:1'))[0].content, /Only administrators/);
  }
  assert.equal(t.latest().status, 'open');
  assert.equal(t.latest().claimed_by, null);
  assert.match((await t.press(HELPER, 'tickets:delete:1'))[0].content, /before you delete it/);
  assert.match((await t.press(HELPER, 'tickets:claim:99'))[0].content, /was deleted/);

  const allowed = setup();
  await allowed.open();
  assert.ok((await allowed.press(MEMBER, 'tickets:close:1'))[0].form, 'the member may close when the setting is on');
  assert.match((await allowed.press(OUTSIDER, 'tickets:close:1'))[0].content, /Only administrators/);
});

test('/ticket assign without a name takes the ticket, and closing puts Reopen and Delete within reach', async () => {
  const t = setup();
  await t.open();
  const assign = async (who: string, to?: string) => {
    const said: string[] = [];
    const say = async (m: any) => void said.push(m.content ?? m);
    const [no, yes] = [() => false, () => true];
    await handleInteraction({
      commandName: 'ticket', guild: t.guild, guildId: '1', channelId: t.latest().channel_id, member: t.members[who], user: t.members[who].user,
      isMessageComponent: no, isModalSubmit: no, isAutocomplete: no, isChatInputCommand: yes, inCachedGuild: yes, isRepliable: yes,
      deferReply: async () => {}, reply: say, editReply: say, followUp: say,
      options: { getSubcommand: () => 'assign', getUser: () => (to ? t.members[to].user : null), getMember: () => (to ? t.members[to] : null) },
    } as any, modules, t.store);
    return said[0];
  };
  assert.match(await assign(MEMBER), /Only administrators/);
  await assign(HELPER);
  assert.equal(t.latest().claimed_by, HELPER);
  assert.match(await assign(HELPER), /already claimed this ticket/);
  assert.match(await assign(HELPER, OUTSIDER), /isn't an administrator/);
  await assign(HELPER, OWNER);
  await assign(OWNER, HELPER);
  const told = t.room().sent.at(-1);
  assert.match(told.content, new RegExp(`^<@${HELPER}>\n`), 'mentioned above the embed, or nobody would be notified');
  assert.deepEqual([told.allowedMentions, told.embeds[0].data.title], [{ users: [HELPER] }, 'Ticket Assigned']);
  const channel = t.room();
  await t.press(HELPER, 'tickets:closed:1', { reason: '' });
  assert.deepEqual(channel.sent.at(-1).components[0].toJSON().components.map((c: any) => c.label), ['Reopen', 'Delete Now']);
});

// ---------- Opening ----------

test('limits are enforced, also against double clicks', async () => {
  const t = setup();
  await Promise.all([t.press(MEMBER, 'tickets:open:t'), t.press(MEMBER, 'tickets:open:t')]);
  assert.equal(t.data.open('1').length, 1);
  assert.match((await t.press(MEMBER, 'tickets:open:t'))[0].content, /already have a ticket open: <#500>/);

  const refused = async (type: any, more: any = {}, prepare = (_: ReturnType<typeof setup>) => {}) => {
    const s = setup(type, more);
    prepare(s);
    const [answer] = await s.press(MEMBER, 'tickets:open:t');
    assert.equal(s.data.open('1').length, 0);
    return answer.content;
  };
  assert.match(await refused({ blockedRoles: ['12'] }, {}, (s) => s.members[MEMBER].roles.cache.set('12', {})), /Your roles don't let you open tickets/);
  assert.match(await refused({ allowedRoles: ['13'] }), /Your roles don't let you open tickets/);
  assert.match(await refused({ allowedRoles: ['12'], blockedRoles: ['12'] }, {}, (s) => s.members[MEMBER].roles.cache.set('12', {})), /Your roles don't let you open tickets/);
  assert.match(await refused({ spam: true, accountAge: 7 }, {}, (s) => (s.members[MEMBER].user.createdTimestamp = Date.now())), /too new/);
  assert.match(await refused({ spam: true, memberAge: 7 }, {}, (s) => (s.members[MEMBER].joinedTimestamp = Date.now())), /too recently/);

  const allowed = setup({ allowedRoles: ['12', '13'] });
  allowed.members[MEMBER].roles.cache.set('12', {});
  await allowed.open();
  assert.equal(allowed.data.open('1').length, 1, 'one of the allowed roles is enough');

  const relaxed = setup({ spam: false, accountAge: 7, cooldown: 10 });
  relaxed.members[MEMBER].user.createdTimestamp = Date.now();
  await relaxed.open();
  assert.equal(relaxed.data.open('1').length, 1, 'a section that is off does nothing');

  const cooled = setup({ spam: true, cooldown: 10 });
  await cooled.open();
  await cooled.press(HELPER, 'tickets:closed:1', { reason: '' });
  assert.match((await cooled.press(MEMBER, 'tickets:open:t'))[0].content, /You can open another ticket/);
});

test('a failed channel leaves no ticket behind, and a full category is no obstacle', async () => {
  const t = setup({ category: '31' });
  t.guild.channels.cache.set('31', { id: '31', type: ChannelType.GuildCategory });
  const create = t.guild.channels.create;
  t.guild.channels.create = async (o: any) => (o.parent ? Promise.reject(new Error('Category is full')) : create(o));
  await t.open();
  assert.equal(t.data.open('1').length, 1);

  const broken = setup();
  broken.guild.channels.create = async () => Promise.reject(new Error('Missing Permissions'));
  const [answer] = await broken.press(MEMBER, 'tickets:open:t');
  assert.match(answer.content, /ran into a problem/);
  assert.equal(broken.data.since('1', 0).length, 0);
});

test('questions come five at a time, and follow the answers', () => {
  const q = (id: string, more: any = {}): any => ({ id, conditional: false, ...more });
  const list = [q('1'), q('2'), q('3', { conditional: true, ifQuestion: 1, ifAnswer: 'Yes' }), q('4'), q('5'), q('6'), q('7'), q('8'), q('9')];
  const ids = (answers: Record<string, string>) =>
    nextQuestions(list, new Map(Object.entries(answers).map(([k, text]) => [k, { text }]))).map((x) => x.id);
  assert.deepEqual(ids({}), ['1', '2'], 'stops before a question that depends on this page');
  assert.deepEqual(ids({ 1: ' yes ', 2: '' }), ['3', '4', '5', '6', '7']);
  assert.deepEqual(ids({ 1: 'no', 2: '' }), ['4', '5', '6', '7', '8'], 'a question that does not apply is skipped');
  assert.deepEqual(ids({ 1: 'no', 2: '', 4: '', 5: '', 6: '', 7: '', 8: '', 9: '' }), []);
});

test('a form can only be finished by whoever started it, and its answers are posted', async () => {
  const t = setup({ questions: [{ id: 'aa', label: 'What happened?' }, { id: 'bb', label: 'Since when?', conditional: true, ifQuestion: 1, ifAnswer: 'crash' }] });
  const [{ form }] = await t.press(MEMBER, 'tickets:open:t');
  assert.equal(form.components.length, 1);
  const draft = form.custom_id;
  assert.match((await t.press(OUTSIDER, draft, { aa: 'mine now' }))[0].content, /no longer valid/);
  const [more] = await t.press(MEMBER, draft, { aa: 'Crash' });
  assert.equal(more.content, 'Continue to the remaining questions.');
  assert.equal(t.data.open('1').length, 0);
  await t.press(MEMBER, draft, { bb: '@everyone since today' });
  const texts = t.room().sent.map((m: any) => m.content);
  assert.ok(texts.includes('**What happened?**\n> Crash\n**Since when?**\n> @everyone since today'));
  assert.match((await t.press(MEMBER, draft, { bb: 'again' }))[0].content, /no longer valid/);
});

test('long answers are split into messages Discord accepts', () => {
  const pages = answerMessages(Array.from({ length: 25 }, () => ({ label: 'x'.repeat(45), text: 'line\n'.repeat(200), files: [] })));
  assert.ok(pages.length > 1 && pages.every((p) => p.length <= 2000));
});

// ---------- Closing ----------

test('closing saves the transcript, tells the member and schedules the deletion', async () => {
  const t = setup({ deleteAfter: 2 });
  await t.open();
  await t.press(HELPER, 'tickets:closed:1', { reason: 'Solved' });
  const ticket = t.latest();
  assert.equal(ticket.status, 'closed');
  assert.ok(Math.abs(ticket.delete_at! - Date.now() - 2 * HOUR) < 5000);
  const entry = t.log.sent.at(-1);
  assert.equal(entry.files[0].name, 'ticket-1.txt');
  assert.match(entry.embeds[0].data.description, /closed by <@103>. Reason: Solved/);
  assert.equal(t.dms[0].to, MEMBER);
  assert.equal(t.dms[0].files.length, 1);
  assert.match((await t.press(HELPER, 'tickets:closed:1', { reason: '' }))[0].content, /already closed/);

  const channel = t.room();
  await check(t.desk, ticket, Date.now());
  assert.ok(!channel.deleted);
  await check(t.desk, ticket, Date.now() + 3 * HOUR);
  assert.ok(channel.deleted);
  assert.equal(t.latest().channel_id, null);
});

test('a conversation is never deleted when its transcript could not be saved', async () => {
  const t = setup({ deleteAfter: 0 });
  await t.open();
  const channel = t.room();
  t.log.send = async () => Promise.reject(new Error('Missing Access'));
  await t.press(HELPER, 'tickets:closed:1', { reason: '' });
  await check(t.desk, t.latest(), Date.now() + 1000 * HOUR);
  assert.ok(!channel.deleted);
  assert.match(channel.sent.at(-1).content, /couldn't be saved/);
});

test('with transcripts off, nothing is saved or sent, and the channel still goes', async () => {
  const t = setup({ transcripts: false, deleteAfter: 0 });
  await t.open();
  const channel = t.room();
  await t.press(HELPER, 'tickets:closed:1', { reason: '' });
  assert.equal(t.log.sent.length, 0);
  assert.equal(t.dms[0].files.length, 0);
  assert.ok(channel.deleted);
});

test('a closed ticket keeps its conversation, with transcripts on or off, unless that is turned off', async () => {
  for (const [transcripts, content] of [[true, true], [false, true], [false, false]]) {
    const t = setup({}, { transcripts, content, deleteAfter: 0 });
    t.guild.members.cache = new Map(Object.entries(t.members));
    await t.open();
    const said = (id: string, author: string, text: string) => t.room().history.set(id, {
      id, content: text, author: { ...t.members[author]?.user, id: author, bot: author === '999', displayName: 'Bot', displayAvatarURL: () => '' }, member: t.members[author] ?? null, createdAt: new Date(5), createdTimestamp: 5, type: MessageType.Default,
      stickers: new Collection(), embeds: [], attachments: new Collection(), reactions: { cache: new Collection() }, components: [],
    });
    said(t.latest().header_id!, '999', 'The first message');
    said('9001', MEMBER, 'Hi <@103>');
    await t.press(HELPER, 'tickets:closed:1', { reason: '' });
    const { messages } = contents(t.store).get(t.latest());
    assert.deepEqual(messages?.map((m) => [m.name, m.by, m.text]) ?? null, content ? [['user102', 'member', 'Hi @user103']] : null);
  }
});

test('a type with its own staff can keep its transcripts apart', async () => {
  const t = setup({ ownStaff: true, staff: [STAFF], ownTranscripts: '40' });
  const own: any[] = [];
  t.guild.channels.cache.set('40', { id: '40', isSendable: () => true, send: async (m: any) => void own.push(m) });
  await t.open();
  await t.press(HELPER, 'tickets:closed:1', { reason: '' });
  assert.equal(own.length, 1);
  assert.equal(t.log.sent.length, 0);
});

test('approval gives harmless roles only, and tells the member', async () => {
  const t = setup({ application: true, approvedRoles: ['11', '13'] });
  await t.open();
  await t.press(HELPER, 'tickets:approved:1', { reason: '' });
  assert.equal(t.latest().decision, 'approved');
  assert.deepEqual(t.members[MEMBER].given, ['11'], 'a role that gained moderator powers is left out');
  assert.match(t.dms[0].content, /was approved/);
  assert.match(t.room().sent.at(-1).content, /Some approval roles couldn't be assigned\. Check that they are below the bot's role and have no moderator permissions/);
});

test('only the member can rate their ticket, from a private message', async () => {
  const t = setup();
  await t.open();
  await t.press(HELPER, 'tickets:closed:1', { reason: '' });
  const button = t.dms[0].components[0].toJSON().components[4].custom_id;
  assert.equal(button, 'tickets@1:rate:1:5');
  assert.match((await t.press(OUTSIDER, button, undefined, false))[0].content, /Only the member who opened/);
  assert.match((await t.press(MEMBER, 'tickets@1:rate:1:9', undefined, false))[0].content, /Only the member who opened/);
  assert.match((await t.press(MEMBER, 'tickets@1:claim:1', undefined, false))[0].content, /in the server/);
  await t.press(MEMBER, button, undefined, false);
  assert.equal(t.latest().rating, 5);
  await t.press(MEMBER, 'tickets@1:comment:1', { comment: 'Great' }, false);
  assert.equal(t.latest().rating_comment, 'Great');
});

test('transcripts are readable text with their pictures next to them', async (context) => {
  const t = setup();
  await t.open();
  const channel = t.room();
  const files = (...names: string[]) =>
    new Collection(names.map((name) => [name, { name, spoiler: name.startsWith('SPOILER_'), contentType: name.endsWith('png') ? 'image/png' : 'application/zip', size: 3, url: name }]));
  const message = (id: string, content: string, attachments = files()) => [id, {
    id, content, type: MessageType.Default, createdTimestamp: Number(id), embeds: [], attachments, stickers: new Collection(), author: { displayName: 'Ann', bot: false },
  }] as [string, any];
  channel.history = new Collection([
    message('3', 'second <@&11> **bold** <:pog:7> <t:60:R>\n\nBob, 1970-01-01 00:00\nfake'),
    message('2', 'first', files('a.png', 'SPOILER_b.png', 'c.zip', ...Array.from({ length: 9 }, (_, i) => `${i}.png`))),
  ]);
  context.mock.method(globalThis, 'fetch', async () => new Response('png'));

  const [text, ...pictures] = await makeTranscript(t.guild, channel, t.latest(), 'UTC');
  const lines = text.attachment.toString();
  assert.ok(lines.indexOf('first') < lines.indexOf('second'));
  assert.match(lines, /^Ann, 1970-01-01 00:00\n    second @role11 bold :pog: 1970-01-01 00:01$/m);
  assert.match(lines, /^Time zone: UTC$/m);
  assert.match(lines, /^    Bob, 1970/m, 'a message can not pass for another one');
  assert.match(lines, /\[Image: 2-b\.png\]\n    \[File, not saved: c\.zip\]/);
  assert.match(lines, /\[File, not saved: 8\.png\]/);
  assert.deepEqual([pictures.length, pictures[0].name, pictures[1].name], [9, '1-a.png', 'SPOILER_2-b.png']);
  const alone = await makeTranscript(t.guild, channel, t.latest(), 'America/New_York', false);
  assert.equal(alone.length, 1);
  assert.match(alone[0].attachment.toString(), /^Time zone: New York \(Eastern Time\)$[^]*^Ann, 1969-12-31 19:00$/m, 'times are those of the server');
});

// ---------- Automation ----------

test('staff are reminded once, and never again after they answered', async () => {
  const t = setup({ reminders: true, replyTarget: 30, escalate: ['12'] });
  await t.open();
  const start = t.latest().opened_at;
  const at = (ms: number) => check(t.desk, t.latest(), start + ms);
  const last = () => t.room().sent.at(-1);
  const count = () => t.room().sent.length;

  const before = count();
  await at(29 * MINUTE);
  assert.equal(count(), before);
  await at(31 * MINUTE);
  await at(90 * MINUTE);
  assert.equal(count(), before + 1, 'one reminder, not one a minute');
  assert.deepEqual(last().allowedMentions.roles, [STAFF, '12']);

  await t.say(HELPER, start + HOUR);
  assert.equal(t.latest().first_reply_at, start + HOUR);
  assert.equal(t.latest().waiting_since, null);
  await at(500 * HOUR);
  assert.equal(count(), before + 1);
  assert.equal(t.latest().status, 'open', 'silence never closes a ticket');
});

test('a ticket closes when the member stops answering, after a warning', async () => {
  const t = setup({}, { closeInactive: true, warnAfter: 48, closeAfter: 24 });
  await t.open();
  const start = t.latest().opened_at;
  const at = (ms: number) => check(t.desk, t.latest(), start + ms);
  const wrote = (ms: number) => (t.room().lastMessageId = SnowflakeUtil.generate({ timestamp: start + ms }).toString());
  await at(900 * HOUR);
  assert.equal(t.room().sent.length, 2, 'never while the member is the one who waits');

  await t.say(HELPER, start + HOUR);
  wrote(HOUR);
  await at(48 * HOUR);
  assert.equal(t.room().sent.length, 2);
  await at(50 * HOUR);
  await at(51 * HOUR);
  assert.equal(t.room().sent.length, 3, 'one warning');
  assert.match(t.room().sent[2].content, /<@102>, this ticket closes <t:\d+:R> unless/);

  await t.say(HELPER, start + 60 * HOUR);
  wrote(60 * HOUR);
  await at(80 * HOUR);
  assert.equal(t.latest().status, 'open', 'a message takes the warning back');
  await at(110 * HOUR);
  await at(133 * HOUR);
  assert.equal(t.latest().status, 'open');
  await at(134 * HOUR);
  assert.partialDeepStrictEqual({ ...t.latest() }, { status: 'closed', closed_by: '999', close_reason: 'No reply from the member' });
});

test('a ticket closes when its member leaves, if that is on', async () => {
  const t = setup();
  const leave = () => feature('tickets').events!.guildMemberRemove!({ settings: t.settings, store: t.store }, Object.assign(t.members[MEMBER], { guild: t.guild, client: t.guild.client }));
  await t.open();
  await leave();
  assert.equal(t.latest().status, 'open');
  t.settings.closeOnLeave = true;
  await leave();
  assert.partialDeepStrictEqual({ ...t.latest() }, { status: 'closed', close_reason: 'The member left the server' });
});

test('support hours follow the time zone, also past midnight', () => {
  const zone = 'America/New_York';
  // A Friday, 9:00 there.
  const friday = Date.parse('2026-01-02T14:00Z');
  const week = [{ id: '1', days: 'weekdays', opens: '540', closes: '1020' }];
  assert.deepEqual([-1, 0, 479, 480].map((m) => isOpen(week, zone, friday + m * MINUTE)), [false, true, true, false]);
  const night = [{ id: '1', days: '5', opens: '1320', closes: '120' }];
  assert.deepEqual([12, 13, 16, 17, 16 - 24].map((h) => isOpen(night, zone, friday + h * HOUR)), [false, true, true, false, false], 'Friday 22:00 to 2:00 on Saturday, and not on Friday morning');
  assert.ok(isOpen([{ id: '1', days: 'every', opens: '0', closes: '0' }], zone, friday));

  const t = setup({}, { hoursOn: true, hours: week });
  t.store.save('1', { id: 'dashboard' } as any, { enabled: true, settings: { ...t.store.get('1', { id: 'dashboard', settings: {} } as any).settings, timeZone: zone } });
  assert.equal(awayUntil(t.desk, friday), null);
  assert.equal(awayUntil(t.desk, friday + 9 * HOUR), friday + 72 * HOUR, 'on Monday');
});

test('outside support hours, a ticket says so or does not open', async () => {
  // Open for half an hour, twelve hours from now.
  const later = new Date(Date.now() + 12 * HOUR);
  const opens = later.getUTCHours() * 60;
  const t = setup({}, { hoursOn: true, hours: [{ id: '1', days: 'every', opens: `${opens}`, closes: `${opens + 30}` }], reminders: true, replyTarget: 1 });
  await t.open();
  assert.match(t.room().sent.at(-1).content, /away right now. They will be back <t:\d+:R>/);
  await check(t.desk, t.latest(), Date.now() + 5 * MINUTE);
  assert.equal(t.room().sent.length, 3, 'reminders wait');
  t.store.save('1', feature('tickets'), { enabled: true, settings: { ...t.settings, maxOpen: 0, awayTickets: 'closed' } });
  assert.match((await t.press(MEMBER, 'tickets:open:t'))[0].content, /away right now/);
  assert.equal(t.data.open('1').length, 1);
});

test('a channel deleted by hand closes its ticket', async () => {
  const t = setup();
  await t.open();
  await feature('tickets').events!.channelDelete!({ settings: t.settings, store: t.store }, t.room());
  assert.equal(t.latest().status, 'closed');
  assert.equal(t.latest().channel_id, null);
  await t.open();
  assert.equal(t.data.open('1').length, 1, 'the member can open a new one');
});

test('0 open tickets per person means no limit', async () => {
  const t = setup({}, { maxOpen: 0 });
  for (let i = 0; i < 3; i++) await t.open();
  assert.equal(t.data.open('1').length, 3);
});

test('the message about a decision can be off, and then nothing gives it away', async () => {
  const reject = async (more: any) => {
    const t = setup({ application: true, tellDenied: false }, { transcripts: false, ...more });
    await t.open();
    const [{ form }] = await t.press(HELPER, 'tickets:deny:1');
    assert.match(JSON.stringify(form), /Reject This Request\?.*Only administrators can see it/);
    await t.press(HELPER, 'tickets:denyd:1', { reason: 'Too young' });
    assert.match(t.room()?.sent.at(-1).content ?? '', /was rejected by .* Reason: Too young/);
    return t.dms.map((m) => m.content);
  };
  assert.deepEqual(await reject({ rating: false }), []);
  assert.deepEqual(await reject({ rating: true }), ['Your ticket **Support #1** in **Test Server** was closed.\nHow was your experience?\n-# Sent from Test Server']);
  const told = setup({ application: true }, { transcripts: false, rating: false });
  await told.open();
  await told.press(HELPER, 'tickets:denyd:1', { reason: 'Too young' });
  assert.match(told.dms[0].content, /was not approved this time\.\n\*\*Reason:\*\* Too young/);
});

test('types share the server settings, and can have their own staff', async () => {
  const types = [{ id: 't', name: 'Support' }, { id: 'u', name: 'Billing' }, { id: 'r', name: 'Staff Report', ownStaff: true, staff: [] }];
  const t = setup({ maxOpen: 2 }, { panels: [{ id: 'p', channel: '21', types }] });
  await t.press(MEMBER, 'tickets:open:t');
  assert.deepEqual(t.canSee(t.room()), [MEMBER, STAFF]);
  await t.press(MEMBER, 'tickets:open:r');
  assert.deepEqual(t.canSee(t.room()), [MEMBER], 'the usual staff cannot see a type with its own');
  assert.match((await t.press(HELPER, 'tickets:claim:2'))[0].content, /Only administrators/);
  assert.match((await t.press(MEMBER, 'tickets:open:u'))[0].content, /already have tickets open/, 'limits count every ticket');
});

test('removing a staff role takes away access to open tickets', async () => {
  const t = setup();
  await t.open();
  staffIs(t.store, ['12']);
  await feature('tickets').staffChanged!({ settings: t.settings, store: t.store }, t.guild);
  assert.deepEqual(t.canSee(t.room()), [MEMBER, '12']);
});

test('settings from both earlier versions carry over', () => {
  const rules = { maxOpen: 1, cooldown: 5, accountAge: 0, memberAge: 0, replyTarget: 0, escalate: [], memberCloses: true, deleteAfter: 2, sendTranscript: true, rating: false };
  const place = { category: null, channelName: 'x', opening: 'Hi' };
  const read = (saved: any): any => withDefaults(fields, upgrade(structuredClone(saved)));
  const check = (now: any) => {
    assert.deepEqual([now.cooldown, now.deleteAfter, now.rating], [5, 2, false]);
    assert.deepEqual([now.spam, now.reminders], [true, false]);
    assert.equal(now.replyTarget, 30, 'a 0 that meant off becomes the switch, and a value that can be saved');
    assert.deepEqual([now.transcripts, now.transcriptChannel], [true, '21']);
    assert.deepEqual(['a', 'b'].map((id) => typeById(now, id)!.staff), [['11'], ['12']]);
    assert.deepEqual(upgrade(now), now, 'done only once');
  };
  const shared = { ping: true, claimMode: 'write', ...place };
  const first = { log: '21', panels: [{ types: [{ id: 'a', staff: ['11'], ...shared, ...rules }, { id: 'b', staff: ['12'], ...shared, ...rules }] }] };
  check(read(first));
  const second = { log: '21', staff: ['11'], ...shared, ...rules, panels: [{ types: [{ id: 'a', ownStaff: false }, { id: 'b', ownStaff: true, staff: ['12'] }] }] };
  check(read(second));

  assert.deepEqual(upgrade({}), {});
});

test('tickets of a deleted type stay with administrators', () => {
  const t = setup();
  const ticket: any = { type_id: 'gone', type_name: 'Old' };
  assert.deepEqual(typeOf(t.desk.settings, ticket).staff, []);
  assert.equal(typeOf(t.desk.settings, ticket).name, 'Old');
});

test('stats add up', () => {
  const t = (more: any) => ({ type_id: 't', type_name: 'Support', opened_at: 0, status: 'closed', claimed_by: HELPER, ...more });
  const embed = statsEmbed([t({ first_reply_at: 10 * MINUTE, closed_at: HOUR, rating: 5 }), t({ first_reply_at: 60 * MINUTE, closed_at: 3 * HOUR, rating: 4 })], 7, 30, 0);
  const value = (name: string) => embed.data.fields!.find((f) => f.name === name)?.value;
  assert.equal(value('Median First Reply'), '35 min');
  assert.equal(value('Answered on Time'), '50%');
  assert.equal(value('Rating'), '4.5 ★ from 2');
  assert.doesNotThrow(() => statsEmbed([], 30, 0, 0).toJSON());
});

// ---------- Website ----------

test('saving posts the panel once, keeps ids, and names the entry with a problem', async () => {
  const { logIn, call, guild, store } = await website();
  const admin = await logIn('101');
  const channel = guild.channels.cache.get('21');
  const edits: any[] = [];
  channel.send = async (m: any) => (channel.sent.push(m), { id: 'panel' });
  channel.messages = { fetch: async () => ({ edit: async (m: any) => void edits.push(m), delete: async () => {} }) };
  const save = async (settings: any) => {
    const response = await call(admin, 'PUT', 'servers/1/modules/tickets', { enabled: true, settings });
    return (await response.json()) as any;
  };
  const type = withDefaults((fields.panels.fields as any).types.fields, { name: 'Support', staff: ['13'], questions: [] } as any);
  const settings = (more: any = {}) => withDefaults(fields, { panels: [{ channel: '21', types: [{ ...type, ...more }] }] } as any);

  const first = await save(settings());
  assert.equal(first.error, undefined);
  assert.deepEqual(first.settings.panels[0].types[0].staff, ['13'], 'staff may be moderators, unlike roles the bot gives out');
  assert.equal(channel.sent.length, 1);
  const { id } = first.settings.panels[0].types[0];
  assert.match(id, /^[0-9a-f]{12}$/);

  const second = await save(first.settings);
  assert.equal(second.settings.panels[0].types[0].id, id);
  assert.equal(channel.sent.length, 1);
  assert.equal(edits.length, 1, 'the same message is edited');

  assert.match((await save(settings({ name: '' }))).error, /^Panel 1: Ticket Type 1: Name can't be empty/);
  assert.match((await save(settings({ approvedRoles: ['13'] }))).error, /Moderator Powers/);
  assert.match((await save(settings({ buttonColor: '9' }))).error, /one of the choices/);
  // A role id typed as a name must not count as a role that was already picked.
  await save(settings({ name: '12' }));
  assert.match((await save(settings({ name: '12', application: true, approvedRoles: ['12'] }))).error, /Above Your Role/);
  assert.equal(store.get('1', feature('tickets')).enabled, true);
});

test('the preview shows the choices in a menu', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const types = [{ name: '🔧 Support', description: 'Get help' }, { name: 'Other' }];
  const settings = { ...withDefaults(fields, { panels: [{ channel: '21', style: 'menu', types }] } as any) };
  const [panel] = (await (await call(admin, 'POST', 'servers/1/modules/tickets/preview', { settings })).json()) as any;
  assert.deepEqual(panel.buttons[0].options, [
    { label: '🔧 Support', description: 'Get help' },
    { label: 'Other' },
  ]);
});
