import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitFor } from '../src/wait.mjs';

const clock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };

test('waitFor gibt den ersten Treffer zurück', async () => {
  let n = 0; const c = clock();
  assert.equal(await waitFor(async () => (++n === 3 ? 'ok' : null), { intervalMs: 10, timeoutMs: 100, ...c }), 'ok');
});
test('waitFor gibt null nach Timeout', async () => {
  const c = clock();
  assert.equal(await waitFor(async () => null, { intervalMs: 10, timeoutMs: 50, ...c }), null);
  assert.ok(c.now() >= 50);
});
