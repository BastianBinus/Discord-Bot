import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getRawBody } from '../src/http/raw-body.mjs';

test('getRawBody gibt Klartext unverändert zurück', () => {
  assert.equal(getRawBody({ body: '{"a":1}', isBase64Encoded: false }), '{"a":1}');
});
test('getRawBody dekodiert base64', () => {
  assert.equal(getRawBody({ body: Buffer.from('{"a":1}').toString('base64'), isBase64Encoded: true }), '{"a":1}');
});
test('getRawBody ohne Body gibt leeren String', () => {
  assert.equal(getRawBody({}), '');
});
