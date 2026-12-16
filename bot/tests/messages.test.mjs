import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusText, startFailed } from '../src/messages.mjs';

const s = (over) => ({ instanceId: 'i-1', state: 'running', publicIp: '1.2.3.4', mcStatus: null, stopRequested: false, ...over });

test('statusText ohne Server', () => assert.equal(statusText(null), 'Server ist aus. Starte ihn mit /start.'));
test('statusText bereit', () => assert.equal(statusText(s({ mcStatus: 'ready' })), 'Server ist bereit: 1.2.3.4'));
test('statusText wird eingerichtet', () => assert.equal(statusText(s({ mcStatus: 'provisioning' })), 'Server wird eingerichtet … IP: 1.2.3.4'));
test('statusText ohne IP', () => assert.equal(statusText(s({ state: 'pending', publicIp: null })), 'Server wird eingerichtet … IP: folgt'));
test('statusText fährt herunter bei stopping', () => assert.equal(statusText(s({ mcStatus: 'stopping' })), 'Server speichert die Welt und fährt herunter.'));
test('statusText fährt herunter bei Stop-Tag', () => assert.equal(statusText(s({ mcStatus: 'ready', stopRequested: true })), 'Server speichert die Welt und fährt herunter.'));
test('startFailed hängt die Meldung an', () => assert.equal(startFailed('Limit'), 'Start fehlgeschlagen: Limit'));
