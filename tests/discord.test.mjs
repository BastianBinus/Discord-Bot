import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pong, reply, deferred, unauthorized } from '../src/discord/responses.mjs';
import { editOriginal } from '../src/discord/followup.mjs';

const body = (r) => JSON.parse(r.body);

test('pong ist Typ 1', () => assert.deepEqual(body(pong()), { type: 1 }));
test('reply ist Typ 4 mit Inhalt', () => assert.deepEqual(body(reply('hi')), { type: 4, data: { content: 'hi' } }));
test('reply ephemeral setzt flags 64', () => assert.equal(body(reply('x', { ephemeral: true })).data.flags, 64));
test('deferred ist Typ 5', () => assert.deepEqual(body(deferred()), { type: 5 }));
test('Antworten sind JSON mit Status 200', () => {
  assert.equal(pong().statusCode, 200);
  assert.equal(pong().headers['content-type'], 'application/json');
});
test('unauthorized ist 401', () => assert.equal(unauthorized().statusCode, 401));

test('editOriginal sendet PATCH an die Webhook-URL', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => { calls.push({ url, init }); return { ok: true }; };
  await editOriginal({ applicationId: 'APP', token: 'TOK', content: 'x' }, fakeFetch);
  assert.equal(calls[0].url, 'https://discord.com/api/v10/webhooks/APP/TOK/messages/@original');
  assert.equal(calls[0].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].init.body), { content: 'x' });
});
test('editOriginal wirft bei Fehlerstatus', async () => {
  const fakeFetch = async () => ({ ok: false, status: 404, text: async () => 'Unknown Webhook' });
  await assert.rejects(editOriginal({ applicationId: 'A', token: 'T', content: 'x' }, fakeFetch), /404/);
});
