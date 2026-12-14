import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifySignature } from '../src/discord/verify.mjs';
import { makeKeys } from './helpers/keys.mjs';

const keys = makeKeys();
const rawBody = '{"type":1}';
const timestamp = '1765700000';
const signature = keys.sign(timestamp + rawBody);

test('gültige Signatur wird akzeptiert', () => {
  assert.equal(verifySignature({ rawBody, signature, timestamp, publicKeyHex: keys.publicKeyHex }), true);
});
test('veränderter Body wird abgelehnt', () => {
  assert.equal(verifySignature({ rawBody: '{"type":2}', signature, timestamp, publicKeyHex: keys.publicKeyHex }), false);
});
test('anderer Timestamp wird abgelehnt', () => {
  assert.equal(verifySignature({ rawBody, signature, timestamp: '1', publicKeyHex: keys.publicKeyHex }), false);
});
test('fehlende Signatur wird abgelehnt statt zu werfen', () => {
  assert.equal(verifySignature({ rawBody, signature: undefined, timestamp, publicKeyHex: keys.publicKeyHex }), false);
});
