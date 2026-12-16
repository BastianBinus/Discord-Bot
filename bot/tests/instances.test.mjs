import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findServer, findAllServers, launchServer, requestStop } from '../src/instances.mjs';

const fakeEc2 = (response) => {
  const sent = [];
  return { sent, send: async (cmd) => { sent.push(cmd); return response; } };
};
const instance = {
  InstanceId: 'i-1', State: { Name: 'running' }, PublicIpAddress: '1.2.3.4',
  Tags: [{ Key: 'app', Value: 'mc' }, { Key: 'mc-status', Value: 'ready' }],
};

test('findServer filtert nach Tag und laufendem Zustand', async () => {
  const ec2 = fakeEc2({ Reservations: [] });
  await findServer(ec2);
  assert.equal(ec2.sent[0].constructor.name, 'DescribeInstancesCommand');
  assert.deepEqual(ec2.sent[0].input.Filters, [
    { Name: 'tag:app', Values: ['mc'] },
    { Name: 'instance-state-name', Values: ['pending', 'running'] },
  ]);
});
test('findServer gibt null ohne Treffer', async () => {
  assert.equal(await findServer(fakeEc2({ Reservations: [] })), null);
});
test('findServer bildet Tags und IP ab', async () => {
  const s = await findServer(fakeEc2({ Reservations: [{ Instances: [instance] }] }));
  assert.deepEqual(s, { instanceId: 'i-1', state: 'running', publicIp: '1.2.3.4', mcStatus: 'ready', stopRequested: false });
});
test('findServer ohne IP und ohne Status-Tag gibt null-Felder', async () => {
  const pending = { InstanceId: 'i-2', State: { Name: 'pending' }, Tags: [{ Key: 'app', Value: 'mc' }] };
  const s = await findServer(fakeEc2({ Reservations: [{ Instances: [pending] }] }));
  assert.equal(s.publicIp, null);
  assert.equal(s.mcStatus, null);
});
test('launchServer nutzt das Launch Template in Version $Default', async () => {
  const ec2 = fakeEc2({ Instances: [{ InstanceId: 'i-9' }] });
  assert.equal(await launchServer(ec2, 'minecraft-server'), 'i-9');
  assert.deepEqual(ec2.sent[0].input, {
    LaunchTemplate: { LaunchTemplateName: 'minecraft-server', Version: '$Default' }, MinCount: 1, MaxCount: 1,
  });
});
test('requestStop setzt nur den Stop-Tag', async () => {
  const ec2 = fakeEc2({});
  await requestStop(ec2, 'i-1');
  assert.equal(ec2.sent[0].constructor.name, 'CreateTagsCommand');
  assert.deepEqual(ec2.sent[0].input, { Resources: ['i-1'], Tags: [{ Key: 'stop-requested', Value: 'true' }] });
});
test('findAllServers gibt alle Treffer, älteste zuerst', async () => {
  const young = { ...instance, InstanceId: 'i-young', LaunchTime: new Date('2026-12-14T10:00:05Z') };
  const old = { ...instance, InstanceId: 'i-old', LaunchTime: new Date('2026-12-14T10:00:00Z') };
  const all = await findAllServers(fakeEc2({ Reservations: [{ Instances: [young] }, { Instances: [old] }] }));
  assert.deepEqual(all.map((s) => s.instanceId), ['i-old', 'i-young']);
});
test('findServer nimmt bei mehreren Treffern die älteste', async () => {
  const young = { ...instance, InstanceId: 'i-young', LaunchTime: new Date('2026-12-14T10:00:05Z') };
  const old = { ...instance, InstanceId: 'i-old', LaunchTime: new Date('2026-12-14T10:00:00Z') };
  const s = await findServer(fakeEc2({ Reservations: [{ Instances: [young, old] }] }));
  assert.equal(s.instanceId, 'i-old');
});
