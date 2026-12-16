import { EC2Client } from '@aws-sdk/client-ec2';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { verifySignature } from './discord/verify.mjs';
import { getRawBody } from './http/raw-body.mjs';
import { pong, reply, deferred, unauthorized } from './discord/responses.mjs';
import { findServer, requestStop } from './instances.mjs';
import { statusText, NO_SERVER, STOP_REQUESTED, ALREADY_STOPPING, UNKNOWN_COMMAND } from './messages.mjs';

// Dependency Injection: ec2, lambda und env kommen von aussen,
// damit die Tests Fakes übergeben können.
export function createHandler({ ec2, lambda, env }) {
  return async (event) => {
    const rawBody = getRawBody(event);
    const ok = verifySignature({
      rawBody,
      signature: event.headers?.['x-signature-ed25519'],
      timestamp: event.headers?.['x-signature-timestamp'],
      publicKeyHex: env.DISCORD_PUBLIC_KEY,
    });
    if (!ok) return unauthorized();

    const interaction = JSON.parse(rawBody);
    if (interaction.type === 1) return pong();
    if (interaction.type !== 2) return reply(UNKNOWN_COMMAND, { ephemeral: true });

    switch (interaction.data?.name) {
      case 'status':
        return reply(statusText(await findServer(ec2)));

      case 'stop': {
        const server = await findServer(ec2);
        if (!server) return reply(NO_SERVER);
        if (server.mcStatus === 'stopping' || server.stopRequested) return reply(ALREADY_STOPPING);
        await requestStop(ec2, server.instanceId);
        // Asynchron: Der Worker wartet, bis die Instanz herunterfährt, und
        // ersetzt dann "Stop angefordert …" durch die Bestätigung.
        await lambda.send(new InvokeCommand({
          FunctionName: env.WORKER_FUNCTION_NAME,
          InvocationType: 'Event',
          Payload: Buffer.from(JSON.stringify({
            action: 'stop',
            applicationId: interaction.application_id,
            token: interaction.token,
            instanceId: server.instanceId,
            wasReady: server.mcStatus === 'ready',
          })),
        }));
        return reply(STOP_REQUESTED);
      }

      case 'start': {
        const server = await findServer(ec2);
        if (server) return reply(statusText(server));
        // Asynchron (InvocationType 'Event'): Discord braucht innerhalb von 3 s eine Antwort,
        // der Start dauert Minuten. Der Worker bearbeitet die Nachricht später.
        await lambda.send(new InvokeCommand({
          FunctionName: env.WORKER_FUNCTION_NAME,
          InvocationType: 'Event',
          Payload: Buffer.from(JSON.stringify({ applicationId: interaction.application_id, token: interaction.token })),
        }));
        return deferred();
      }

      default:
        return reply(UNKNOWN_COMMAND, { ephemeral: true });
    }
  };
}

export const handler = createHandler({ ec2: new EC2Client(), lambda: new LambdaClient(), env: process.env });
