import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandDefinitions, cleanToken, isPlausibleToken } from '../scripts/register-commands.mjs';

test('genau start, status, stop als Slash-Commands', () => {
  assert.deepEqual(commandDefinitions.map((c) => c.name).sort(), ['start', 'status', 'stop']);
  assert.ok(commandDefinitions.every((c) => c.type === 1 && c.description.length > 0));
});

// Erfundener Token im Discord-Format (drei Base64url-Teile), kein echter.
// Zur Laufzeit zusammengesetzt, damit GitHubs Secret-Scanning ihn nicht für echt hält.
const FAKE = ['x'.repeat(26), 'y'.repeat(6), 'z'.repeat(38)].join('.');

test('cleanToken entfernt Leer- und Steuerzeichen', () => {
  assert.equal(cleanToken(` ${FAKE}\r\n`), FAKE);
  assert.equal(cleanToken(`${FAKE.slice(0, 10)}\t\u200b${FAKE.slice(10)}\u0000`), FAKE);
});

test('isPlausibleToken akzeptiert das Discord-Format', () => {
  assert.equal(isPlausibleToken(FAKE), true);
});

test('isPlausibleToken lehnt falsche Länge oder falsches Format ab', () => {
  assert.equal(isPlausibleToken('a.b.c'), false); // zu kurz
  assert.equal(isPlausibleToken(`${FAKE}${'x'.repeat(60)}`), false); // zu lang
  assert.equal(isPlausibleToken(FAKE.replaceAll('.', '')), false); // keine drei Teile
  assert.equal(isPlausibleToken(`${FAKE.slice(0, 30)}+${FAKE.slice(31)}`), false); // fremdes Zeichen
  assert.equal(isPlausibleToken(`${FAKE}.extra`), false); // vier Teile
});
