import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, Collection, MessageType, PermissionFlagsBits as P } from 'discord.js';
import { handleInteraction } from '../../core/interactions.ts';
import { modules } from '../../core/modules.ts';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, website } from '../../../test/fake.ts';
import { check } from './automation.ts';
import { syncAccess, typeOf } from './channel.ts';
import { tickets } from './data.ts';
import { answerMessages, nextQuestions } from './open.ts';
import { isOpen, settings as fields, typeById, upgrade } from './settings.ts';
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
    log: '21',
    staff: [STAFF],
    // Given to both: the type ignores shared settings unless it is told to use its own.
    ...type,
    panels: [{ id: 'p', channel: '21', types: [{ id: 't', name: 'Support', ...type }] }],
    ...more,
  } as any);
  store.save('1', feature('tickets'), { enabled: true, settings });

  const base = members[MEMBER];
  for (const id of [HELPER, OUTSIDER]) members[id] = { ...base, id, user: { ...base.user, id, displayName: `user${id}` }, roles: { ...base.roles, cache: new Map() } };
  members[HELPER].roles.cache.set(STAFF, {});
  const dms: any[] = [];
  for (const m of Object.values<any>(members)) {
    Object.assign(m.user, { username: m.user.displayName, createdTimestamp: 0, send: async (x: any) => void dms.push({ to: m.id, ...x }) });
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
      send: async (m: any) => (channel.sent.push(typeof m === 'string' ? { content: m } : m), { id: `m${channel.sent.length}` }),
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
    const say = async (m: any) => void said.push(typeof m === 'string' ? { content: m } : m);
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
  const desk: any = { settings, store, guild };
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

test('claiming can leave other staff with reading, or with nothing', async () => {
  for (const [claimMode, seen] of [['write', [MEMBER, HELPER, STAFF]], ['read', [MEMBER, HELPER, STAFF]], ['hide', [MEMBER, HELPER]]] as const) {
    const t = setup({ claimMode });
    await t.open();
    await t.press(HELPER, 'tickets:claim:1');
    assert.equal(t.latest().claimed_by, HELPER);
    assert.deepEqual(t.canSee(t.room()), [...seen].sort());
    const staff = t.room().access.find((o: any) => o.id === STAFF);
    if (claimMode === 'read') assert.ok(staff.deny.includes(P.SendMessages));
    assert.match((await t.press(OWNER, 'tickets:claim:1'))[0].content, /already claimed/);
  }
});

test('buttons only work for the people they are meant for', async () => {
  const t = setup({ memberCloses: false, application: true });
  await t.open();
  for (const who of [MEMBER, OUTSIDER]) {
    for (const action of ['claim', 'unclaim', 'approve', 'deny', 'reopen', 'delete']) {
      const [answer] = await t.press(who, `tickets:${action}:1`);
      assert.match(answer.content, /Only staff/, `${who} ${action}`);
    }
    // Sent by hand, without ever seeing the form.
    for (const action of ['closed', 'approved', 'denyd']) assert.match((await t.press(who, `tickets:${action}:1`, { reason: '' }))[0].content, /Only staff/);
    assert.match((await t.press(who, 'tickets:close:1'))[0].content, /Only staff/);
  }
  assert.equal(t.latest().status, 'open');
  assert.equal(t.latest().claimed_by, null);
  assert.match((await t.press(HELPER, 'tickets:delete:1'))[0].content, /Close this ticket first/);
  assert.match((await t.press(HELPER, 'tickets:claim:99'))[0].content, /no longer exists/);

  const allowed = setup();
  await allowed.open();
  assert.ok((await allowed.press(MEMBER, 'tickets:close:1'))[0].form, 'the member may close when the setting is on');
  assert.match((await allowed.press(OUTSIDER, 'tickets:close:1'))[0].content, /Only staff/);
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
  assert.match(await refused({}, {}, (s) => s.data.block('1', MEMBER)), /can't open tickets/);
  assert.match(await refused({ allowed: ['12'] }), /don't have a role/);
  assert.match(await refused({ accountAge: 7 }, {}, (s) => (s.members[MEMBER].user.createdTimestamp = Date.now())), /too new/);
  assert.match(await refused({ memberAge: 7 }, {}, (s) => (s.members[MEMBER].joinedTimestamp = Date.now())), /too recently/);
  const never = [{ id: 'h', days: `${(new Date().getUTCDay() + 3) % 7}`, from: '09:00', to: '10:00' }];
  assert.match(await refused({ hoursMode: 'closed' }, { hours: never }), /away right now/);

  const cooled = setup({ cooldown: 10 });
  await cooled.open();
  await cooled.press(HELPER, 'tickets:closed:1', { reason: '' });
  assert.match((await cooled.press(MEMBER, 'tickets:open:t'))[0].content, /opened one recently/);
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
  assert.match(answer.content, /went wrong/);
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
  assert.match((await t.press(OUTSIDER, draft, { aa: 'mine now' }))[0].content, /expired/);
  const [more] = await t.press(MEMBER, draft, { aa: 'Crash' });
  assert.equal(more.content, 'A few more questions.');
  assert.equal(t.data.open('1').length, 0);
  await t.press(MEMBER, draft, { bb: '@everyone since today' });
  const texts = t.room().sent.map((m: any) => m.content);
  assert.ok(texts.includes('**What happened?**\n> Crash\n**Since when?**\n> @everyone since today'));
  assert.match((await t.press(MEMBER, draft, { bb: 'again' }))[0].content, /expired/);
});

test('long answers are split into messages Discord accepts', () => {
  const pages = answerMessages(Array.from({ length: 25 }, () => ({ label: 'x'.repeat(45), text: 'line\n'.repeat(200), files: [] })));
  assert.ok(pages.length > 1 && pages.every((p) => p.length <= 2000));
});

test('support hours follow the time zone, also past midnight', () => {
  const at = (iso: string, hours: any[], timezone = 'America/New_York') => isOpen({ hours, timezone }, new Date(iso));
  const weekdays = [{ days: '12345', from: '09:00', to: '17:00' }];
  assert.ok(at('2026-12-28T14:00:00Z', weekdays), 'Monday 9:00 in New York');
  assert.ok(!at('2026-12-28T13:59:00Z', weekdays));
  assert.ok(!at('2026-12-28T22:00:00Z', weekdays), 'closing time is closed');
  assert.ok(!at('2026-12-27T15:00:00Z', weekdays), 'Sunday');
  const night = [{ days: '5', from: '20:00', to: '02:00' }];
  assert.ok(at('2026-12-26T06:30:00Z', night), 'Saturday 1:30 belongs to Friday night');
  assert.ok(!at('2026-12-25T06:30:00Z', night));
  assert.ok(at('2026-12-27T15:00:00Z', []), 'without hours, always open');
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
  assert.equal(entry.files[0].name, 'ticket-1.html');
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

test('approval gives harmless roles only, and tells the member', async () => {
  const t = setup({ application: true, approvedRoles: ['11', '13'] });
  await t.open();
  await t.press(HELPER, 'tickets:approved:1', { reason: '' });
  assert.equal(t.latest().decision, 'approved');
  assert.deepEqual(t.members[MEMBER].given, ['11'], 'a role that gained moderator powers is left out');
  assert.match(t.dms[0].content, /was approved/);
  assert.match(t.room().sent.at(-1).content, /couldn't be given/);
});

test('only the member can rate their ticket, from a private message', async () => {
  const t = setup();
  await t.open();
  await t.press(HELPER, 'tickets:closed:1', { reason: '' });
  const button = t.dms[0].components[0].toJSON().components[4].custom_id;
  assert.equal(button, 'tickets@1:rate:1:5');
  assert.match((await t.press(OUTSIDER, button, undefined, false))[0].content, /can't rate/);
  assert.match((await t.press(MEMBER, 'tickets@1:rate:1:9', undefined, false))[0].content, /can't rate/);
  assert.match((await t.press(MEMBER, 'tickets@1:claim:1', undefined, false))[0].content, /in the server/);
  await t.press(MEMBER, button, undefined, false);
  assert.equal(t.latest().rating, 5);
  await t.press(MEMBER, 'tickets@1:comment:1', { comment: 'Great' }, false);
  assert.equal(t.latest().rating_comment, 'Great');
});

test('transcripts keep names and can not run anything', async () => {
  const t = setup();
  await t.open();
  const channel = t.room();
  const message = (id: string, content: string, more: any = {}) => [id, {
    id, content, type: MessageType.Default, createdTimestamp: Number(id), embeds: [], attachments: new Collection(), stickers: new Collection(),
    author: { displayName: '<img src=x onerror=alert(1)>', bot: false }, ...more,
  }] as [string, any];
  channel.history = new Collection([
    message('3', 'second <@&11> <script>alert(1)</script>'),
    message('2', 'first', { attachments: new Collection([['f', { name: '"><b>x.exe', contentType: 'application/x-msdownload', size: 5, url: 'http://127.0.0.1:1/' }]]) }),
  ]);
  const { attachment } = await makeTranscript(t.guild, channel, t.latest());
  const html = attachment.toString();
  assert.ok(html.indexOf('first') < html.indexOf('second'));
  assert.match(html, /<b>@role11<\/b>/);
  assert.doesNotMatch(html, /<script|<img src=x|"><b>x/);
  assert.match(html, /default-src 'none'/);
});

// ---------- Automation ----------

test('staff are reminded once, and silence closes a ticket after a fair warning', async () => {
  const t = setup({ replyTarget: 30, closeAfter: 24, closeWarning: 6, escalate: ['12'] });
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
  await at(500 * HOUR);
  assert.equal(t.latest().status, 'open', 'never closed while the member is the one waiting');

  await t.say(HELPER, start + HOUR);
  assert.equal(t.latest().first_reply_at, start + HOUR);
  assert.equal(t.latest().waiting_since, null);
  await at(18 * HOUR);
  assert.equal(count(), before + 1);
  await at(20 * HOUR);
  assert.match(last().content, /still need help/);
  await t.say(MEMBER, start + 21 * HOUR);
  await t.say(HELPER, start + 22 * HOUR);
  await at(30 * HOUR);
  assert.equal(t.latest().warned_at, null, 'an answer starts the clock again');

  // As if the bot was off for days: the warning still gives the full six hours.
  await at(200 * HOUR);
  await at(205 * HOUR);
  assert.equal(t.latest().status, 'open');
  await at(207 * HOUR);
  assert.equal(t.latest().status, 'closed');
  assert.equal(t.latest().close_reason, 'No reply');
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

test('types share the server settings, and can use their own instead', async () => {
  const types = [
    { id: 't', name: 'Support' },
    { id: 'u', name: 'Billing' },
    { id: 'r', name: 'Staff Report', ownStaff: true, staff: [], ownRules: true, maxOpen: 2 },
  ];
  const t = setup({}, { panels: [{ id: 'p', channel: '21', types }] });
  await t.press(MEMBER, 'tickets:open:t');
  assert.deepEqual(t.canSee(t.room()), [MEMBER, STAFF]);
  assert.match((await t.press(MEMBER, 'tickets:open:u'))[0].content, /already have a ticket open/, 'shared limits count together');
  await t.press(MEMBER, 'tickets:open:r');
  assert.deepEqual(t.canSee(t.room()), [MEMBER], 'usual staff cannot see a type with its own');
  assert.match((await t.press(HELPER, 'tickets:claim:2'))[0].content, /Only staff/);
  await t.press(MEMBER, 'tickets:open:r');
  assert.equal(t.data.open('1').length, 3, 'its own limit counts only its own tickets');
  assert.match((await t.press(MEMBER, 'tickets:open:r'))[0].content, /already have tickets open/);
});

test('removing a staff role takes away access to open tickets', async () => {
  const t = setup();
  await t.open();
  t.settings.staff = ['12'];
  await syncAccess(t.desk);
  assert.deepEqual(t.canSee(t.room()), [MEMBER, '12']);
});

test('settings saved when every type had its own keep working the same', () => {
  const full = (more: any) => {
    const { ownStaff, ownChannel, ownRules, ...type } = withDefaults((fields.panels.fields as any).types.fields, more) as any;
    return type;
  };
  const saved: any = {
    log: '21',
    panels: [
      { types: [full({ id: 'a', staff: ['11'], cooldown: 5 }), full({ id: 'b', staff: ['11'], cooldown: 60 })] },
      { types: [full({ id: 'c', staff: ['12'], cooldown: 5 })] },
    ],
  };
  const settings: any = withDefaults(fields, upgrade(saved));
  assert.deepEqual([settings.staff, settings.cooldown], [['11'], 5]);
  const effective = ['a', 'b', 'c'].map((id) => typeById(settings, id)!);
  assert.deepEqual(effective.map((x) => [x.staff[0], x.cooldown]), [['11', 5], ['11', 60], ['12', 5]]);
  assert.deepEqual(effective.map((x) => [x.ownStaff, x.ownChannel, x.ownRules]), [[false, false, false], [false, false, true], [true, false, false]]);
  assert.deepEqual(upgrade(settings), settings, 'done only once');
  assert.deepEqual(upgrade({}), {});
});

test('tickets of a deleted type stay with administrators', () => {
  const t = setup();
  const ticket: any = { type_id: 'gone', type_name: 'Old' };
  assert.deepEqual(typeOf(t.settings, ticket).staff, []);
  assert.equal(typeOf(t.settings, ticket).name, 'Old');
});

test('stats add up', () => {
  const t = (more: any) => ({ type_id: 't', type_name: 'Support', opened_at: 0, status: 'closed', claimed_by: HELPER, ...more });
  const embed = statsEmbed([t({ first_reply_at: 10 * MINUTE, closed_at: HOUR, rating: 5 }), t({ first_reply_at: 60 * MINUTE, closed_at: 3 * HOUR, rating: 4 })], 7, 'UTC', new Map([['t', 30]]));
  const value = (name: string) => embed.data.fields!.find((f) => f.name === name)?.value;
  assert.equal(value('Usual First Reply'), '35 min');
  assert.equal(value('Answered In Time'), '50%');
  assert.equal(value('Rating'), '4.5 ★ from 2');
  assert.doesNotThrow(() => statsEmbed([], 30, 'UTC', new Map()).toJSON());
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
  assert.match((await save(settings({ emoji: 'x"><b>' }))).error, /must be one emoji/);
  assert.match((await save(settings({ approvedRoles: ['13'] }))).error, /Moderator Powers/);
  assert.match((await save(settings({ claimMode: 'nope' }))).error, /one of the choices/);
  // A role id typed as a name must not count as a role that was already picked.
  await save(settings({ name: '12' }));
  assert.match((await save(settings({ name: '12', application: true, approvedRoles: ['12'] }))).error, /Above Your Role/);
  assert.equal(store.get('1', feature('tickets')).enabled, true);
});
