import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DiscordAPIError } from 'discord.js';
import { explain, fail, names } from '../src/core/output.ts';

test('failures are one line, then why and where, and names cannot fake a line', (t) => {
  names.set('levels', 'Levels');
  const print = t.mock.method(console, 'error', () => {});
  fail('levels', "Couldn't give XP in Evil\n🟢 Discord\u001b[2J", new TypeError('no member'));
  const [first, why] = String(print.mock.calls[0].arguments[0]).split('\n');
  assert.equal(first, "🔴 Levels              Couldn't give XP in Evil 🟢 Discord [2J");
  assert.equal(why, '      no member (TypeError)');
});

test('failures at Discord leave out the address, which can hold a token', () => {
  const error = new DiscordAPIError({ code: 50013, message: 'Missing Permissions' }, 50013, 403, 'POST', 'https://discord.com/api/webhooks/1/secret', {});
  assert.equal(explain(error)[0], 'Missing Permissions (Discord error 50013)');
  assert.doesNotMatch(explain(error).join('\n'), /secret/);
});

test('a failure says where in the bot it happened', () => {
  const error = new Error('boom', { cause: 'the network' });
  error.stack = 'Error: boom\n    at x (/data/app/node_modules/discord.js/src/a.js:1:2)\n    at y (file:///data/app/src/modules/levels/earn.ts:86:7)';
  assert.deepEqual(explain(error), ['boom', 'at src/modules/levels/earn.ts:86', 'because: the network']);
});
