import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandDefinitions } from '../scripts/register-commands.mjs';

test('genau start, status, stop als Slash-Commands', () => {
  assert.deepEqual(commandDefinitions.map((c) => c.name).sort(), ['start', 'status', 'stop']);
  assert.ok(commandDefinitions.every((c) => c.type === 1 && c.description.length > 0));
});
