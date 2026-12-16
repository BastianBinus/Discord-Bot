import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../src/interactions.mjs';
import { makeKeys } from './helpers/keys.mjs';

const keys = makeKeys();
const env = { DISCORD_PUBLIC_KEY: keys.publicKeyHex, WORKER_FUNCTION_NAME: 'mc-worker' };
const event = (payload, { badSig = false } = {}) => {
  const raw = JSON.stringify(payload), ts = '1765700000';
  return { body: raw, isBase64Encoded: false, headers: {
    'x-signature-ed25519': badSig ? '00'.repeat(64) : keys.sign(ts + raw), 'x-signature-timestamp': ts } };
};
const cmd = (name) => ({ type: 2, token: 'TOK', application_id: 'APP', data: { name } });
const ec2With = (instances) => { const sent = []; return { sent, send: async (c) => {
  sent.push(c); return c.constructor.name === 'DescribeInstancesCommand' ? { Reservations: instances.length ? [{ Instances: instances }] : [] } : {}; } }; };
const fakeLambda = () => { const sent = []; return { sent, send: async (c) => { sent.push(c); return {}; } }; };
const running = { InstanceId: 'i-1', State: { Name: 'running' }, PublicIpAddress: '1.2.3.4', Tags: [{ Key: 'mc-status', Value: 'ready' }] };
const body = (r) => JSON.parse(r.body);

test('falsche Signatur gibt 401', async () => {
  const h = createHandler({ ec2: ec2With([]), lambda: fakeLambda(), env });
  assert.equal((await h(event({ type: 1 }, { badSig: true }))).statusCode, 401);
});
test('PING gibt PONG', async () => {
  const h = createHandler({ ec2: ec2With([]), lambda: fakeLambda(), env });
  assert.deepEqual(body(await h(event({ type: 1 }))), { type: 1 });
});
test('/status zeigt bereit', async () => {
  const h = createHandler({ ec2: ec2With([running]), lambda: fakeLambda(), env });
  assert.equal(body(await h(event(cmd('status')))).data.content, 'Server ist bereit: 1.2.3.4');
});
test('/start ohne Server ruft den Worker asynchron auf und antwortet deferred', async () => {
  const lambda = fakeLambda();
  const h = createHandler({ ec2: ec2With([]), lambda, env });
  assert.deepEqual(body(await h(event(cmd('start')))), { type: 5 });
  assert.equal(lambda.sent[0].input.FunctionName, 'mc-worker');
  assert.equal(lambda.sent[0].input.InvocationType, 'Event');
  assert.deepEqual(JSON.parse(Buffer.from(lambda.sent[0].input.Payload).toString()), { applicationId: 'APP', token: 'TOK' });
});
test('/start mit laufendem Server startet keinen Worker', async () => {
  const lambda = fakeLambda();
  const h = createHandler({ ec2: ec2With([running]), lambda, env });
  assert.equal(body(await h(event(cmd('start')))).data.content, 'Server ist bereit: 1.2.3.4');
  assert.equal(lambda.sent.length, 0);
});
test('/stop setzt den Stop-Tag', async () => {
  const ec2 = ec2With([running]);
  const h = createHandler({ ec2, lambda: fakeLambda(), env });
  assert.match(body(await h(event(cmd('stop')))).data.content, /^Stop angefordert/);
  assert.ok(ec2.sent.some((c) => c.constructor.name === 'CreateTagsCommand'));
});
test('/stop ohne Server', async () => {
  const h = createHandler({ ec2: ec2With([]), lambda: fakeLambda(), env });
  assert.equal(body(await h(event(cmd('stop')))).data.content, 'Es läuft kein Server.');
});
test('/stop zweimal setzt den Tag nicht erneut', async () => {
  const stopping = { ...running, Tags: [{ Key: 'stop-requested', Value: 'true' }] };
  const ec2 = ec2With([stopping]);
  const h = createHandler({ ec2, lambda: fakeLambda(), env });
  assert.equal(body(await h(event(cmd('stop')))).data.content, 'Der Server fährt bereits herunter.');
  assert.ok(!ec2.sent.some((c) => c.constructor.name === 'CreateTagsCommand'));
});
