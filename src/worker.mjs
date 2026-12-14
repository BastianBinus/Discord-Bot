import { EC2Client } from '@aws-sdk/client-ec2';
import { findServer, launchServer } from './instances.mjs';
import { editOriginal } from './discord/followup.mjs';
import { waitFor } from './wait.mjs';
import { statusText, START_TIMEOUT, startFailed } from './messages.mjs';

const RUNNING_TIMEOUT_MS = 120_000;
const RUNNING_INTERVAL_MS = 5_000;
const READY_TIMEOUT_MS = 660_000;
const READY_INTERVAL_MS = 10_000;

export function createWorker({ ec2, fetchFn, sleep, now, env }) {
  return async ({ applicationId, token }) => {
    const edit = (content) => editOriginal({ applicationId, token, content }, fetchFn);
    try {
      // Zweite Prüfung: Zwei /start kurz nacheinander dürfen nur eine Instanz starten.
      const existing = await findServer(ec2);
      if (existing) return await edit(statusText(existing));

      await launchServer(ec2, env.LAUNCH_TEMPLATE_NAME);

      const running = await waitFor(
        async () => { const s = await findServer(ec2); return s?.state === 'running' && s.publicIp ? s : null; },
        { intervalMs: RUNNING_INTERVAL_MS, timeoutMs: RUNNING_TIMEOUT_MS, sleep, now },
      );
      if (!running) return await edit(START_TIMEOUT);
      await edit(statusText(running));

      const ready = await waitFor(
        async () => { const s = await findServer(ec2); return s?.mcStatus === 'ready' ? s : null; },
        { intervalMs: READY_INTERVAL_MS, timeoutMs: READY_TIMEOUT_MS, sleep, now },
      );
      await edit(ready ? statusText(ready) : START_TIMEOUT);
    } catch (err) {
      // Nie weiterwerfen: Lambda soll den Start nicht wiederholen.
      console.error(err);
      try { await edit(startFailed(err.message)); } catch (e) { console.error(e); }
    }
  };
}

export const handler = createWorker({
  ec2: new EC2Client(),
  fetchFn: fetch,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
  env: process.env,
});
