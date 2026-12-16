import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../src/worker.mjs';

const env = { LAUNCH_TEMPLATE_NAME: 'minecraft-server' };
const clock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };
const inst = (state, ip, status) => ({ InstanceId: 'i-1', State: { Name: state }, PublicIpAddress: ip,
  Tags: status ? [{ Key: 'mc-status', Value: status }] : [] });
// Jede DescribeInstances-Antwort kommt aus der Liste, die letzte wiederholt sich
const ec2Seq = (describes, { runError } = {}) => { const sent = []; let i = 0; return { sent, send: async (c) => {
  sent.push(c);
  if (c.constructor.name === 'RunInstancesCommand') { if (runError) throw new Error(runError); return { Instances: [{ InstanceId: 'i-1' }] }; }
  const d = describes[Math.min(i++, describes.length - 1)];
  return { Reservations: d ? [{ Instances: [d] }] : [] }; } }; };
const recorder = () => { const msgs = []; return { msgs, fetchFn: async (_u, init) => { msgs.push(JSON.parse(init.body).content); return { ok: true }; } }; };
const payload = { applicationId: 'APP', token: 'TOK' };

test('worker startet und meldet IP, dann bereit', async () => {
  const r = recorder();
  const ec2 = ec2Seq([null, inst('pending', undefined, 'provisioning'), inst('running', '1.2.3.4', 'provisioning'), inst('running', '1.2.3.4', 'ready')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  assert.deepEqual(r.msgs, ['Server wird eingerichtet … IP: 1.2.3.4', 'Server ist bereit: 1.2.3.4']);
});
test('worker startet nicht, wenn schon ein Server läuft', async () => {
  const r = recorder(); const ec2 = ec2Seq([inst('running', '1.2.3.4', 'ready')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  assert.ok(!ec2.sent.some((c) => c.constructor.name === 'RunInstancesCommand'));
  assert.deepEqual(r.msgs, ['Server ist bereit: 1.2.3.4']);
});
test('worker meldet Timeout', async () => {
  const r = recorder(); const ec2 = ec2Seq([null, inst('running', '1.2.3.4', 'provisioning')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  assert.equal(r.msgs.at(-1), 'Der Start dauert länger als erwartet. Prüfe es mit /status.');
});
test('worker meldet Fehler und wirft nicht', async () => {
  const r = recorder(); const ec2 = ec2Seq([null], { runError: 'InstanceLimitExceeded' });
  await assert.doesNotReject(createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload));
  assert.deepEqual(r.msgs, ['Start fehlgeschlagen: InstanceLimitExceeded']);
});

// Doppelstart: Nach dem Puffer sieht der Worker zwei Instanzen
const at = (id, sec, status) => ({ ...inst('running', '1.2.3.4', status), InstanceId: id, LaunchTime: new Date(Date.UTC(2026, 11, 14, 10, 0, sec)) });
const ec2Dup = (ownId, instances) => { const sent = []; let first = true; return { sent, send: async (c) => {
  sent.push(c);
  if (c.constructor.name === 'RunInstancesCommand') return { Instances: [{ InstanceId: ownId }] };
  if (c.constructor.name === 'CreateTagsCommand') return {};
  if (first) { first = false; return { Reservations: [] }; }
  return { Reservations: [{ Instances: instances }] }; } }; };

test('worker stoppt die eigene Instanz, wenn eine ältere existiert', async () => {
  const r = recorder();
  const ec2 = ec2Dup('i-young', [at('i-young', 5, 'ready'), at('i-old', 0, 'ready')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  const tags = ec2.sent.filter((c) => c.constructor.name === 'CreateTagsCommand');
  assert.equal(tags.length, 1);
  assert.deepEqual(tags[0].input.Resources, ['i-young']);
  assert.equal(r.msgs.at(-1), 'Server ist bereit: 1.2.3.4');
});
test('worker behält seine Instanz, wenn sie die älteste ist', async () => {
  const r = recorder();
  const ec2 = ec2Dup('i-old', [at('i-young', 5, 'ready'), at('i-old', 0, 'ready')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  assert.ok(!ec2.sent.some((c) => c.constructor.name === 'CreateTagsCommand'));
});
test('worker wartet nach dem Start den Puffer ab, bevor er Duplikate sucht', async () => {
  const r = recorder(); const c = clock(); const seen = [];
  const ec2 = ec2Dup('i-old', [at('i-old', 0, 'ready')]);
  const send = ec2.send; ec2.send = async (cmd) => { seen.push([cmd.constructor.name, c.now()]); return send(cmd); };
  await createWorker({ ec2, fetchFn: r.fetchFn, ...c, env })(payload);
  const afterRun = seen.findIndex(([n]) => n === 'RunInstancesCommand');
  assert.equal(seen[afterRun + 1][1], 15000);
});
