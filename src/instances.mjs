import { DescribeInstancesCommand, RunInstancesCommand, CreateTagsCommand } from '@aws-sdk/client-ec2';

// Den Zustand des Servers führen nur die EC2-Tags, es gibt keine Datenbank.
const tag = (tags = [], key) => tags.find((t) => t.Key === key)?.Value ?? null;

export async function findServer(ec2) {
  const res = await ec2.send(new DescribeInstancesCommand({
    Filters: [
      { Name: 'tag:app', Values: ['mc'] },
      { Name: 'instance-state-name', Values: ['pending', 'running'] },
    ],
  }));
  const inst = (res.Reservations ?? []).flatMap((r) => r.Instances ?? [])[0];
  if (!inst) return null;
  return {
    instanceId: inst.InstanceId,
    state: inst.State.Name,
    publicIp: inst.PublicIpAddress ?? null,
    mcStatus: tag(inst.Tags, 'mc-status'),
    stopRequested: tag(inst.Tags, 'stop-requested') === 'true',
  };
}

export async function launchServer(ec2, templateName) {
  const res = await ec2.send(new RunInstancesCommand({
    LaunchTemplate: { LaunchTemplateName: templateName, Version: '$Default' },
    MinCount: 1,
    MaxCount: 1,
  }));
  return res.Instances[0].InstanceId;
}

// Setzt nur den Stop-Tag. Das Herunterfahren übernimmt der Server selbst.
export async function requestStop(ec2, instanceId) {
  await ec2.send(new CreateTagsCommand({
    Resources: [instanceId],
    Tags: [{ Key: 'stop-requested', Value: 'true' }],
  }));
}
