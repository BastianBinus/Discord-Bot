import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instanceState } from '../src/instances.mjs';
import { createWorker } from '../src/worker.mjs';
import { createHandler } from '../src/interactions.mjs';
import { makeKeys } from './helpers/keys.mjs';

const clock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };
const recorder = () => { const msgs = []; return { msgs, fetchFn: async (_u, init) => { msgs.push(JSON.parse(init.body).content); return { ok: true }; } }; };
// Jede DescribeInstances-Antwort liefert den naechsten Zustand, der letzte wiederholt sich
const ec2States = (states, { error } = {}) => { const sent = []; let i = 0; return { sent, send: async (c) => {
  sent.push(c);
  if (error) throw error;
  const s = states[Math.min(i++, states.length - 1)];
  return { Reservations: [{ Instances: [{ InstanceId: 'i-1', State: { Name: s } }] }] }; } }; };
const stopPayload = (wasReady) => ({ action: 'stop', applicationId: 'APP', token: 'TOK', instanceId: 'i-1', wasReady });

test('instanceState fragt genau diese Instanz ab', async () => {
  const ec2 = ec2States(['running']);
  assert.equal(await instanceState(ec2, 'i-1'), 'running');
  assert.deepEqual(ec2.sent[0].input, { InstanceIds: ['i-1'] });
});
test('instanceState: unbekannte Instanz gilt als terminated', async () => {
  const err = Object.assign(new Error('nope'), { name: 'InvalidInstanceID.NotFound' });
  assert.equal(await instanceState(ec2States([], { error: err }), 'i-1'), 'terminated');
});

test('worker bestaetigt Stop mit Backup, sobald die Instanz herunterfaehrt', async () => {
  const r = recorder();
  await createWorker({ ec2: ec2States(['running', 'running', 'shutting-down']), fetchFn: r.fetchFn, ...clock(), env: {} })(stopPayload(true));
  assert.deepEqual(r.msgs, ['Server gestoppt, Welt gesichert.']);
});
test('worker bestaetigt Stop ohne Backup, wenn der Server nie bereit war', async () => {
  const r = recorder();
  await createWorker({ ec2: ec2States(['terminated']), fetchFn: r.fetchFn, ...clock(), env: {} })(stopPayload(false));
  assert.deepEqual(r.msgs, ['Server gestoppt. Er war noch nicht bereit, deshalb wurde nichts gesichert.']);
});
test('worker meldet, wenn der Stop zu lange dauert', async () => {
  const r = recorder();
  await createWorker({ ec2: ec2States(['running']), fetchFn: r.fetchFn, ...clock(), env: {} })(stopPayload(true));
  assert.deepEqual(r.msgs, ['Der Stop dauert länger als erwartet. Prüfe es mit /status.']);
});
test('worker startet beim Stop nie eine Instanz und wirft nicht', async () => {
  const r = recorder();
  const ec2 = ec2States([], { error: new Error('Throttling') });
  await assert.doesNotReject(createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env: {} })(stopPayload(true)));
  assert.ok(!ec2.sent.some((c) => c.constructor.name === 'RunInstancesCommand'));
  assert.deepEqual(r.msgs, ['Stop angefordert, aber die Bestätigung ist fehlgeschlagen: Throttling']);
});

test('/stop ruft den Worker zur Bestaetigung auf', async () => {
  const keys = makeKeys();
  const raw = JSON.stringify({ type: 2, token: 'TOK', application_id: 'APP', data: { name: 'stop' } });
  const ts = '1765700000';
  const event = { body: raw, isBase64Encoded: false, headers: { 'x-signature-ed25519': keys.sign(ts + raw), 'x-signature-timestamp': ts } };
  const ec2 = { send: async (c) => (c.constructor.name === 'DescribeInstancesCommand'
    ? { Reservations: [{ Instances: [{ InstanceId: 'i-1', State: { Name: 'running' }, PublicIpAddress: '1.2.3.4', Tags: [{ Key: 'mc-status', Value: 'ready' }] }] }] }
    : {}) };
  const sent = [];
  const lambda = { send: async (c) => { sent.push(c); return {}; } };
  const h = createHandler({ ec2, lambda, env: { DISCORD_PUBLIC_KEY: keys.publicKeyHex, WORKER_FUNCTION_NAME: 'mc-worker' } });
  const res = JSON.parse((await h(event)).body);
  assert.match(res.data.content, /^Stop angefordert/);
  assert.equal(sent[0].input.InvocationType, 'Event');
  assert.deepEqual(JSON.parse(Buffer.from(sent[0].input.Payload).toString()), stopPayload(true));
});
