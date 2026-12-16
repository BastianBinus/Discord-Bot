import { DescribeInstancesCommand, RunInstancesCommand, CreateTagsCommand } from '@aws-sdk/client-ec2';

// Den Zustand des Servers führen nur die EC2-Tags, es gibt keine Datenbank.
const tag = (tags = [], key) => tags.find((t) => t.Key === key)?.Value ?? null;

// Alle laufenden Minecraft-Instanzen, älteste zuerst (LaunchTime, bei Gleichstand Instance-ID).
// Die feste Reihenfolge sorgt dafür, dass alle Lambdas dieselbe Instanz als "die eine" ansehen.
export async function findAllServers(ec2) {
  const res = await ec2.send(new DescribeInstancesCommand({
    Filters: [
      { Name: 'tag:app', Values: ['mc'] },
      { Name: 'instance-state-name', Values: ['pending', 'running'] },
    ],
  }));
  const time = (i) => (i.LaunchTime ? new Date(i.LaunchTime).getTime() : 0);
  return (res.Reservations ?? [])
    .flatMap((r) => r.Instances ?? [])
    .sort((a, b) => time(a) - time(b) || a.InstanceId.localeCompare(b.InstanceId))
    .map((inst) => ({
      instanceId: inst.InstanceId,
      state: inst.State.Name,
      publicIp: inst.PublicIpAddress ?? null,
      mcStatus: tag(inst.Tags, 'mc-status'),
      stopRequested: tag(inst.Tags, 'stop-requested') === 'true',
    }));
}

export async function findServer(ec2) {
  return (await findAllServers(ec2))[0] ?? null;
}

// Zustand einer bestimmten Instanz (pending, running, shutting-down, terminated, ...).
// Gibt es sie nicht mehr, gilt sie als terminated.
export async function instanceState(ec2, instanceId) {
  try {
    const res = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [instanceId] }));
    return res.Reservations?.[0]?.Instances?.[0]?.State?.Name ?? 'terminated';
  } catch (err) {
    if (err.name === 'InvalidInstanceID.NotFound') return 'terminated';
    throw err;
  }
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
