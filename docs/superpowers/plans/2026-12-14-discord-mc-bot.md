# Discord-Minecraft-Bot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein serverloser Discord-Bot mit /start, /status und /stop, der einen Minecraft-Server auf EC2 startet, seinen Zustand meldet und das Herunterfahren anfordert.

**Architecture:** Discord schickt Slash-Commands per HTTP an eine API-Gateway-HTTP-API, die die Lambda `mc-interactions` aufruft. Sie prüft die Ed25519-Signatur, beantwortet /status und /stop direkt und gibt /start asynchron an die Lambda `mc-worker` weiter. Der Worker startet die Instanz über das Launch Template und bearbeitet die Discord-Nachricht, bis der Tag `mc-status=ready` gesetzt ist. Den Zustand führen nur EC2-Tags, es gibt keine Datenbank.

**Tech Stack:** Node.js 24 (Lambda-Runtime `nodejs24.x`), ES-Module (`.mjs`), AWS SDK for JavaScript v3 (`@aws-sdk/client-ec2`, `@aws-sdk/client-lambda`, in der Runtime enthalten), `node:test` + `node:assert`, Discord API v10.

**Spec:** Umsetzungsplan-Doc «LB3 M346 – Umsetzungsplan Discord-Bot» (https://claude.ai/artifact/XQ4DADBNvU3Pvid8AA2z7Y), Abschnitte «Schnittstellen» und «Phasen», sowie der Projektantrag `Bastian Binus - 346-3-Projektantrag.docx`.

## Global Constraints

- Runtime `nodejs24.x`, nur ES-Module (`"type": "module"`), Handler nur mit async/await (Node 24 unterstützt keine Callback-Handler).
- Keine Laufzeit-Abhängigkeiten im Zip. `@aws-sdk/*` nur als devDependencies, weil die Runtime sie mitbringt.
- Beide Lambdas laufen mit der IAM-Rolle `LabRole`. Es werden keine eigenen Rollen erstellt (Learner Lab).
- Launch Template: `mc-server-lt`, Version `$Default`. Tag-Filter: `tag:app` = `mc` **und** `instance-state-name` ∈ {`pending`, `running`}.
- Status-Tag `mc-status` ∈ {`provisioning`, `ready`, `stopping`}. Stop-Tag: `stop-requested` = `true`. Die Lambdas terminieren nie eine Instanz.
- Env-Variablen: `DISCORD_PUBLIC_KEY` (hex), `WORKER_FUNCTION_NAME` (`mc-worker`), `LAUNCH_TEMPLATE_NAME` (`mc-server-lt`).
- Discord-Basis-URL: `https://discord.com/api/v10`. Signatur-Header: `x-signature-ed25519`, `x-signature-timestamp`. Signiert wird `timestamp + rawBody`.
- Timeouts: `mc-interactions` 10 s, `mc-worker` 840 s. Warten auf `running` + IP: höchstens 120 000 ms. Warten auf `ready`: höchstens 660 000 ms, Abfrage alle 10 000 ms.
- `mc-worker` hat bei asynchronen Aufrufen 0 Wiederholungen (`MaximumRetryAttempts = 0`) und wirft nie einen Fehler aus dem Handler.
- Der Bot-Token steht nur in der lokalen Shell-Umgebung für `scripts/register-commands.mjs`. `.env` steht in `.gitignore`, der Token wird nie committed.
- Alle Texte für die Nutzer sind Deutsch und kommen ausschliesslich aus `src/messages.mjs` (genauer Wortlaut in Task 4).

## Review Focus

1. **Zwei /start kurz nacheinander:** Es darf nur eine Instanz übrig bleiben. Der Worker prüft vor `RunInstances` noch einmal, ob eine läuft, und räumt nach 15 s Puffer eine jüngere Doppel-Instanz per Stop-Tag auf (Task 6, `worker startet nicht, wenn schon ein Server läuft`).
2. **API Gateway liefert den Body base64-kodiert:** Die Signaturprüfung muss trotzdem klappen (Task 1, `getRawBody dekodiert base64`).
3. **Instanz `pending` ohne öffentliche IP:** /status zeigt «IP folgt» statt `undefined` oder `null` (Task 4, `statusText ohne IP`).
4. **`ready` kommt nie:** Der Nutzer bekommt den Timeout-Text, nicht einfach keine Antwort (Task 6, `worker meldet Timeout`).
5. **`RunInstances` scheitert** (z.B. Learner-Lab-Limit): Der Nutzer sieht den Fehler, und der Worker wirft nicht, damit Lambda nicht erneut startet (Task 6, `worker meldet Fehler und wirft nicht`).

---

## Dateistruktur

```
mc-bot/
  package.json                 type=module, scripts: test, package
  .gitignore                   node_modules, dist, .env
  src/
    discord/verify.mjs         Ed25519-Prüfung
    discord/responses.mjs      API-Gateway-Antworten (PONG, Nachricht, deferred)
    discord/followup.mjs       ursprüngliche Antwort bearbeiten
    http/raw-body.mjs          roher Body aus dem HTTP-API-Event
    instances.mjs              EC2: finden, starten, Stop-Tag setzen
    messages.mjs               alle Nutzertexte
    wait.mjs                   Polling mit Timeout
    interactions.mjs           Lambda mc-interactions
    worker.mjs                 Lambda mc-worker
  scripts/register-commands.mjs
  tests/*.test.mjs
```

Alle Module mit AWS- oder Netzwerkzugriff nehmen Client, `fetch`, `sleep` und `now` als Parameter. Die Tests übergeben dafür Fakes und brauchen weder AWS noch Discord.

---

### Task 1: Projekt-Grundgerüst und Signaturprüfung

**Files:**
- Create: `package.json`, `.gitignore`, `src/discord/verify.mjs`, `src/http/raw-body.mjs`
- Test: `tests/verify.test.mjs`, `tests/raw-body.test.mjs`, `tests/helpers/keys.mjs`

**Interfaces:**
- Produces: `verifySignature({ rawBody: string, signature: string, timestamp: string, publicKeyHex: string }): boolean`; `getRawBody(event: { body?: string, isBase64Encoded?: boolean }): string`; Test-Hilfe `makeKeys(): { publicKeyHex: string, sign(message: string): string }`

- [ ] **Step 1: `package.json` anlegen** mit `"type": "module"`, `"scripts": { "test": "node --test tests/", "package": "rm -rf dist && mkdir dist && zip -r dist/bot.zip src" }`, devDependencies `@aws-sdk/client-ec2` und `@aws-sdk/client-lambda`. Danach `npm install`. `.gitignore` enthält `node_modules/`, `dist/`, `.env`.

- [ ] **Step 2: Test-Hilfe und fehlschlagende Tests schreiben**

```js
// tests/helpers/keys.mjs
import { generateKeyPairSync, sign } from 'node:crypto';
export function makeKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const x = publicKey.export({ format: 'jwk' }).x;
  return {
    publicKeyHex: Buffer.from(x, 'base64url').toString('hex'),
    sign: (message) => sign(null, Buffer.from(message), privateKey).toString('hex'),
  };
}
```

```js
// tests/verify.test.mjs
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
```

```js
// tests/raw-body.test.mjs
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
```

- [ ] **Step 3: Tests ausführen, sie müssen scheitern**

Run: `npm test`
Expected: FAIL mit `Cannot find module '../src/discord/verify.mjs'`

- [ ] **Step 4: `verifySignature` in `src/discord/verify.mjs` und `getRawBody` in `src/http/raw-body.mjs` implementieren**

Den öffentlichen Schlüssel mit `crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: <hex→base64url> }, format: 'jwk' })` bauen und mit `crypto.verify(null, …)` prüfen. Jeder Fehler (fehlender Header, ungültiges Hex) ergibt `false`.

- [ ] **Step 5: Tests ausführen, sie müssen bestehen**

Run: `npm test`
Expected: PASS, 7 Tests

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json .gitignore src tests
git commit -m "Signaturprüfung und Raw-Body für Discord-Interactions"
```

---

### Task 2: Discord-Antworten und Nachricht bearbeiten

**Files:**
- Create: `src/discord/responses.mjs`, `src/discord/followup.mjs`
- Test: `tests/discord.test.mjs`

**Interfaces:**
- Produces: `pong(): ApiResponse`, `reply(content: string, { ephemeral?: boolean } = {}): ApiResponse`, `deferred(): ApiResponse`, `unauthorized(): ApiResponse`; `ApiResponse = { statusCode: number, headers: Record<string,string>, body: string }`; `editOriginal({ applicationId: string, token: string, content: string }, fetchFn = fetch): Promise<void>` (wirft bei `!res.ok`)

- [ ] **Step 1: Fehlschlagende Tests schreiben**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pong, reply, deferred, unauthorized } from '../src/discord/responses.mjs';
import { editOriginal } from '../src/discord/followup.mjs';

const body = (r) => JSON.parse(r.body);

test('pong ist Typ 1', () => assert.deepEqual(body(pong()), { type: 1 }));
test('reply ist Typ 4 mit Inhalt', () => assert.deepEqual(body(reply('hi')), { type: 4, data: { content: 'hi' } }));
test('reply ephemeral setzt flags 64', () => assert.equal(body(reply('x', { ephemeral: true })).data.flags, 64));
test('deferred ist Typ 5', () => assert.deepEqual(body(deferred()), { type: 5 }));
test('Antworten sind JSON mit Status 200', () => {
  assert.equal(pong().statusCode, 200);
  assert.equal(pong().headers['content-type'], 'application/json');
});
test('unauthorized ist 401', () => assert.equal(unauthorized().statusCode, 401));

test('editOriginal sendet PATCH an die Webhook-URL', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => { calls.push({ url, init }); return { ok: true }; };
  await editOriginal({ applicationId: 'APP', token: 'TOK', content: 'x' }, fakeFetch);
  assert.equal(calls[0].url, 'https://discord.com/api/v10/webhooks/APP/TOK/messages/@original');
  assert.equal(calls[0].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].init.body), { content: 'x' });
});
test('editOriginal wirft bei Fehlerstatus', async () => {
  const fakeFetch = async () => ({ ok: false, status: 404, text: async () => 'Unknown Webhook' });
  await assert.rejects(editOriginal({ applicationId: 'A', token: 'T', content: 'x' }, fakeFetch), /404/);
});
```

- [ ] **Step 2: Tests ausführen, sie müssen scheitern.** Run: `npm test` · Expected: FAIL, Modul nicht gefunden
- [ ] **Step 3: Funktionen implementieren.** `unauthorized()` gibt den Body `invalid request signature` zurück, als Text, nicht als JSON.
- [ ] **Step 4: Tests ausführen, sie müssen bestehen.** Run: `npm test` · Expected: PASS
- [ ] **Step 5: Commit** `git commit -am "Discord-Antworten und editOriginal"` (neue Dateien vorher mit `git add`)

---

### Task 3: EC2-Zugriff

**Files:**
- Create: `src/instances.mjs`
- Test: `tests/instances.test.mjs`

**Interfaces:**
- Consumes: `EC2Client`-artiges Objekt `{ send(command): Promise<any> }`
- Produces:
  - `Server = { instanceId: string, state: 'pending'|'running', publicIp: string|null, mcStatus: string|null, stopRequested: boolean }`
  - `findServer(ec2): Promise<Server|null>`
  - `launchServer(ec2, templateName: string): Promise<string>` (gibt die Instance-ID zurück)
  - `requestStop(ec2, instanceId: string): Promise<void>`

- [ ] **Step 1: Fehlschlagende Tests schreiben**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findServer, launchServer, requestStop } from '../src/instances.mjs';

const fakeEc2 = (response) => {
  const sent = [];
  return { sent, send: async (cmd) => { sent.push(cmd); return response; } };
};
const instance = {
  InstanceId: 'i-1', State: { Name: 'running' }, PublicIpAddress: '1.2.3.4',
  Tags: [{ Key: 'app', Value: 'mc' }, { Key: 'mc-status', Value: 'ready' }],
};

test('findServer filtert nach Tag und laufendem Zustand', async () => {
  const ec2 = fakeEc2({ Reservations: [] });
  await findServer(ec2);
  assert.equal(ec2.sent[0].constructor.name, 'DescribeInstancesCommand');
  assert.deepEqual(ec2.sent[0].input.Filters, [
    { Name: 'tag:app', Values: ['mc'] },
    { Name: 'instance-state-name', Values: ['pending', 'running'] },
  ]);
});
test('findServer gibt null ohne Treffer', async () => {
  assert.equal(await findServer(fakeEc2({ Reservations: [] })), null);
});
test('findServer bildet Tags und IP ab', async () => {
  const s = await findServer(fakeEc2({ Reservations: [{ Instances: [instance] }] }));
  assert.deepEqual(s, { instanceId: 'i-1', state: 'running', publicIp: '1.2.3.4', mcStatus: 'ready', stopRequested: false });
});
test('findServer ohne IP und ohne Status-Tag gibt null-Felder', async () => {
  const pending = { InstanceId: 'i-2', State: { Name: 'pending' }, Tags: [{ Key: 'app', Value: 'mc' }] };
  const s = await findServer(fakeEc2({ Reservations: [{ Instances: [pending] }] }));
  assert.equal(s.publicIp, null);
  assert.equal(s.mcStatus, null);
});
test('launchServer nutzt das Launch Template in Version $Default', async () => {
  const ec2 = fakeEc2({ Instances: [{ InstanceId: 'i-9' }] });
  assert.equal(await launchServer(ec2, 'mc-server-lt'), 'i-9');
  assert.deepEqual(ec2.sent[0].input, {
    LaunchTemplate: { LaunchTemplateName: 'mc-server-lt', Version: '$Default' }, MinCount: 1, MaxCount: 1,
  });
});
test('requestStop setzt nur den Stop-Tag', async () => {
  const ec2 = fakeEc2({});
  await requestStop(ec2, 'i-1');
  assert.equal(ec2.sent[0].constructor.name, 'CreateTagsCommand');
  assert.deepEqual(ec2.sent[0].input, { Resources: ['i-1'], Tags: [{ Key: 'stop-requested', Value: 'true' }] });
});
```

- [ ] **Step 2: Tests ausführen, sie müssen scheitern.** Run: `npm test` · Expected: FAIL
- [ ] **Step 3: Implementieren** mit `DescribeInstancesCommand`, `RunInstancesCommand`, `CreateTagsCommand` aus `@aws-sdk/client-ec2`. Gibt es mehrere Treffer, nimmt `findServer` den ersten.
- [ ] **Step 4: Tests ausführen, sie müssen bestehen.** Run: `npm test` · Expected: PASS
- [ ] **Step 5: Commit** `"EC2-Zugriff über Tags"`

---

### Task 4: Nutzertexte

**Files:**
- Create: `src/messages.mjs`
- Test: `tests/messages.test.mjs`

**Interfaces:**
- Consumes: `Server` (Task 3)
- Produces: `statusText(server: Server|null): string` sowie die Konstanten `NO_SERVER`, `STOP_REQUESTED`, `ALREADY_STOPPING`, `START_TIMEOUT`, `UNKNOWN_COMMAND` und `startFailed(message: string): string`

Genauer Wortlaut (verbindlich):

| Fall | Text |
|---|---|
| kein Server | `Server ist aus. Starte ihn mit /start.` |
| `mcStatus` = `ready` | `Server ist bereit: <IP>` |
| `mcStatus` = `stopping` oder `stopRequested` | `Server speichert die Welt und fährt herunter.` |
| sonst (pending, provisioning, kein Tag) | `Server wird eingerichtet … IP: <IP oder «folgt»>` |
| `NO_SERVER` (bei /stop) | `Es läuft kein Server.` |
| `STOP_REQUESTED` | `Stop angefordert. Die Welt wird gespeichert, der Server fährt in etwa einer Minute herunter.` |
| `ALREADY_STOPPING` | `Der Server fährt bereits herunter.` |
| `START_TIMEOUT` | `Der Start dauert länger als erwartet. Prüfe es mit /status.` |
| `startFailed(m)` | `Start fehlgeschlagen: <m>` |
| `UNKNOWN_COMMAND` | `Unbekannter Befehl.` |

- [ ] **Step 1: Fehlschlagende Tests schreiben**

```js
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
```

- [ ] **Step 2: Tests ausführen, sie müssen scheitern.** Run: `npm test` · Expected: FAIL
- [ ] **Step 3: Implementieren**, Texte genau wie in der Tabelle. Prüfreihenfolge: kein Server → herunterfahren → bereit → eingerichtet.
- [ ] **Step 4: Tests ausführen, sie müssen bestehen.** Run: `npm test` · Expected: PASS
- [ ] **Step 5: Commit** `"Nutzertexte"`

---

### Task 5: Lambda `mc-interactions`

**Files:**
- Create: `src/interactions.mjs`
- Test: `tests/interactions.test.mjs`

**Interfaces:**
- Consumes: `verifySignature`, `getRawBody` (Task 1); `pong`, `reply`, `deferred`, `unauthorized` (Task 2); `findServer`, `requestStop` (Task 3); Texte aus Task 4
- Produces: `createHandler({ ec2, lambda, env }): (event) => Promise<ApiResponse>`; `export const handler` = `createHandler` mit echten `EC2Client`/`LambdaClient` und `process.env`. Worker-Payload: `{ applicationId: string, token: string }`

Routing: ungültige Signatur → `unauthorized()`. `type` 1 → `pong()`. Bei `type` 2 entscheidet `data.name`:
- `status` → `reply(statusText(server))`
- `stop`: kein Server → `reply(NO_SERVER)`; `mcStatus` = `stopping` oder `stopRequested` → `reply(ALREADY_STOPPING)`; sonst `requestStop` → `reply(STOP_REQUESTED)`
- `start`: Server vorhanden → `reply(statusText(server))`; sonst `InvokeCommand { FunctionName: env.WORKER_FUNCTION_NAME, InvocationType: 'Event', Payload: JSON }` → `deferred()`
- alles andere → `reply(UNKNOWN_COMMAND, { ephemeral: true })`

- [ ] **Step 1: Fehlschlagende Tests schreiben**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../src/interactions.mjs';
import { makeKeys } from './helpers/keys.mjs';

const keys = makeKeys();
const env = { DISCORD_PUBLIC_KEY: keys.publicKeyHex, WORKER_FUNCTION_NAME: 'mc-worker' };
const event = (payload, { badSig = false } = {}) => {
  const raw = JSON.stringify(payload), ts = '1765700000';
  return { body: raw, isBase64Encoded: false, headers: {
    'x-signature-ed25519': badSig ? '00'.repeat(64) : keys.sign(ts + raw), 'x-signature-timestamp': ts } };
};
const cmd = (name) => ({ type: 2, token: 'TOK', application_id: 'APP', data: { name } });
const ec2With = (instances) => { const sent = []; return { sent, send: async (c) => {
  sent.push(c); return c.constructor.name === 'DescribeInstancesCommand' ? { Reservations: instances.length ? [{ Instances: instances }] : [] } : {}; } }; };
const fakeLambda = () => { const sent = []; return { sent, send: async (c) => { sent.push(c); return {}; } }; };
const running = { InstanceId: 'i-1', State: { Name: 'running' }, PublicIpAddress: '1.2.3.4', Tags: [{ Key: 'mc-status', Value: 'ready' }] };
const body = (r) => JSON.parse(r.body);

test('falsche Signatur gibt 401', async () => {
  const h = createHandler({ ec2: ec2With([]), lambda: fakeLambda(), env });
  assert.equal((await h(event({ type: 1 }, { badSig: true }))).statusCode, 401);
});
test('PING gibt PONG', async () => {
  const h = createHandler({ ec2: ec2With([]), lambda: fakeLambda(), env });
  assert.deepEqual(body(await h(event({ type: 1 }))), { type: 1 });
});
test('/status zeigt bereit', async () => {
  const h = createHandler({ ec2: ec2With([running]), lambda: fakeLambda(), env });
  assert.equal(body(await h(event(cmd('status')))).data.content, 'Server ist bereit: 1.2.3.4');
});
test('/start ohne Server ruft den Worker asynchron auf und antwortet deferred', async () => {
  const lambda = fakeLambda();
  const h = createHandler({ ec2: ec2With([]), lambda, env });
  assert.deepEqual(body(await h(event(cmd('start')))), { type: 5 });
  assert.equal(lambda.sent[0].input.FunctionName, 'mc-worker');
  assert.equal(lambda.sent[0].input.InvocationType, 'Event');
  assert.deepEqual(JSON.parse(Buffer.from(lambda.sent[0].input.Payload).toString()), { applicationId: 'APP', token: 'TOK' });
});
test('/start mit laufendem Server startet keinen Worker', async () => {
  const lambda = fakeLambda();
  const h = createHandler({ ec2: ec2With([running]), lambda, env });
  assert.equal(body(await h(event(cmd('start')))).data.content, 'Server ist bereit: 1.2.3.4');
  assert.equal(lambda.sent.length, 0);
});
test('/stop setzt den Stop-Tag', async () => {
  const ec2 = ec2With([running]);
  const h = createHandler({ ec2, lambda: fakeLambda(), env });
  assert.match(body(await h(event(cmd('stop')))).data.content, /^Stop angefordert/);
  assert.ok(ec2.sent.some((c) => c.constructor.name === 'CreateTagsCommand'));
});
test('/stop ohne Server', async () => {
  const h = createHandler({ ec2: ec2With([]), lambda: fakeLambda(), env });
  assert.equal(body(await h(event(cmd('stop')))).data.content, 'Es läuft kein Server.');
});
test('/stop zweimal setzt den Tag nicht erneut', async () => {
  const stopping = { ...running, Tags: [{ Key: 'stop-requested', Value: 'true' }] };
  const ec2 = ec2With([stopping]);
  const h = createHandler({ ec2, lambda: fakeLambda(), env });
  assert.equal(body(await h(event(cmd('stop')))).data.content, 'Der Server fährt bereits herunter.');
  assert.ok(!ec2.sent.some((c) => c.constructor.name === 'CreateTagsCommand'));
});
```

- [ ] **Step 2: Tests ausführen, sie müssen scheitern.** Run: `npm test` · Expected: FAIL
- [ ] **Step 3: `createHandler` und `handler` implementieren.** Die Header kommen bei HTTP API v2 kleingeschrieben an, also direkt `event.headers['x-signature-ed25519']` lesen. Die Payload für `InvokeCommand` mit `Buffer.from(JSON.stringify(…))` erzeugen.
- [ ] **Step 4: Tests ausführen, sie müssen bestehen.** Run: `npm test` · Expected: PASS
- [ ] **Step 5: Commit** `"Lambda mc-interactions"`

---

### Task 6: Lambda `mc-worker`

**Files:**
- Create: `src/wait.mjs`, `src/worker.mjs`
- Test: `tests/wait.test.mjs`, `tests/worker.test.mjs`

**Interfaces:**
- Consumes: `findServer`, `launchServer` (Task 3); `editOriginal` (Task 2); `statusText`, `START_TIMEOUT`, `startFailed` (Task 4)
- Produces:
  - `waitFor(check: () => Promise<T|null>, { intervalMs, timeoutMs, sleep, now }): Promise<T|null>`. Gibt den ersten Wert ungleich null zurück, oder `null` nach Ablauf der Zeit.
  - `createWorker({ ec2, fetchFn, sleep, now, env }): ({ applicationId, token }) => Promise<void>`; `export const handler`

Ablauf: Gibt `findServer` schon einen Server zurück → Nachricht auf `statusText` setzen, fertig. Sonst `launchServer`. **Puffer gegen Doppelstart (nach Review ergänzt):** 15 000 ms warten, dann `findAllServers` (älteste zuerst); ist die älteste nicht die eigene Instanz, setzt der Worker auf der eigenen den Stop-Tag (`requestStop`) und begleitet die älteste weiter. Dann auf `state === 'running' && publicIp` warten (120 000 ms) → Nachricht bearbeiten. Danach auf `mcStatus === 'ready'` warten (660 000 ms, alle 10 000 ms) → Nachricht bearbeiten. Läuft eine Wartezeit ab → `START_TIMEOUT`. Jeder Fehler → `startFailed(err.message)`, wird mit `console.error` geloggt und **nicht** weitergeworfen.

- [ ] **Step 1: Fehlschlagende Tests schreiben**

```js
// tests/wait.test.mjs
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
```

```js
// tests/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../src/worker.mjs';

const env = { LAUNCH_TEMPLATE_NAME: 'mc-server-lt' };
const clock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };
const inst = (state, ip, status) => ({ InstanceId: 'i-1', State: { Name: state }, PublicIpAddress: ip,
  Tags: status ? [{ Key: 'mc-status', Value: status }] : [] });
// Jede DescribeInstances-Antwort kommt aus der Liste, die letzte wiederholt sich
const ec2Seq = (describes, { runError } = {}) => { const sent = []; let i = 0; return { sent, send: async (c) => {
  sent.push(c);
  if (c.constructor.name === 'RunInstancesCommand') { if (runError) throw new Error(runError); return { Instances: [{ InstanceId: 'i-1' }] }; }
  const d = describes[Math.min(i++, describes.length - 1)];
  return { Reservations: d ? [{ Instances: [d] }] : [] }; } }; };
const recorder = () => { const msgs = []; return { msgs, fetchFn: async (_u, init) => { msgs.push(JSON.parse(init.body).content); return { ok: true }; } }; };
const payload = { applicationId: 'APP', token: 'TOK' };

test('worker startet und meldet IP, dann bereit', async () => {
  const r = recorder();
  const ec2 = ec2Seq([null, inst('pending', undefined, 'provisioning'), inst('running', '1.2.3.4', 'provisioning'), inst('running', '1.2.3.4', 'ready')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  assert.deepEqual(r.msgs, ['Server wird eingerichtet … IP: 1.2.3.4', 'Server ist bereit: 1.2.3.4']);
});
test('worker startet nicht, wenn schon ein Server läuft', async () => {
  const r = recorder(); const ec2 = ec2Seq([inst('running', '1.2.3.4', 'ready')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  assert.ok(!ec2.sent.some((c) => c.constructor.name === 'RunInstancesCommand'));
  assert.deepEqual(r.msgs, ['Server ist bereit: 1.2.3.4']);
});
test('worker meldet Timeout', async () => {
  const r = recorder(); const ec2 = ec2Seq([null, inst('running', '1.2.3.4', 'provisioning')]);
  await createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload);
  assert.equal(r.msgs.at(-1), 'Der Start dauert länger als erwartet. Prüfe es mit /status.');
});
test('worker meldet Fehler und wirft nicht', async () => {
  const r = recorder(); const ec2 = ec2Seq([null], { runError: 'InstanceLimitExceeded' });
  await assert.doesNotReject(createWorker({ ec2, fetchFn: r.fetchFn, ...clock(), env })(payload));
  assert.deepEqual(r.msgs, ['Start fehlgeschlagen: InstanceLimitExceeded']);
});
```

- [ ] **Step 2: Tests ausführen, sie müssen scheitern.** Run: `npm test` · Expected: FAIL
- [ ] **Step 3: `waitFor` und `createWorker` implementieren.** `handler` benutzt den echten `EC2Client`, das globale `fetch`, `setTimeout` als Promise für `sleep` und `Date.now` für `now`.
- [ ] **Step 4: Tests ausführen, sie müssen bestehen.** Run: `npm test` · Expected: PASS, alle Tests
- [ ] **Step 5: Commit** `"Lambda mc-worker mit Polling"`

---

### Task 7: Slash-Commands registrieren

**Files:**
- Create: `scripts/register-commands.mjs`
- Test: `tests/register-commands.test.mjs`

**Interfaces:**
- Produces: `commandDefinitions: Array<{ name: string, description: string, type: 1 }>` (exportiert); beim Aufruf als Skript `PUT https://discord.com/api/v10/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands` mit Header `Authorization: Bot ${DISCORD_BOT_TOKEN}`

Beschreibungen: `start` → `Minecraft-Server starten`, `status` → `Zustand des Servers anzeigen`, `stop` → `Server speichern und herunterfahren`. Es sind Guild-Commands, weil sie sofort erscheinen.

- [ ] **Step 1: Fehlschlagenden Test schreiben**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandDefinitions } from '../scripts/register-commands.mjs';

test('genau start, status, stop als Slash-Commands', () => {
  assert.deepEqual(commandDefinitions.map((c) => c.name).sort(), ['start', 'status', 'stop']);
  assert.ok(commandDefinitions.every((c) => c.type === 1 && c.description.length > 0));
});
```

- [ ] **Step 2: Test ausführen, er muss scheitern.** Run: `npm test` · Expected: FAIL
- [ ] **Step 3: Implementieren.** Der PUT läuft nur, wenn die Datei direkt ausgeführt wird (`import.meta.url === pathToFileURL(process.argv[1]).href`). Ohne die drei Env-Variablen bricht das Skript mit einer klaren Meldung ab.
- [ ] **Step 4: Test ausführen, er muss bestehen.** Run: `npm test` · Expected: PASS
- [ ] **Step 5: Gegen Discord ausführen** (Bastian, Token nur in der Shell): `DISCORD_APP_ID=… DISCORD_GUILD_ID=… DISCORD_BOT_TOKEN=… node scripts/register-commands.mjs`
  Expected: Status 200, die drei Commands erscheinen im Test-Server
- [ ] **Step 6: Commit** `"Slash-Commands registrieren"`

---

### Task 8: Packen, Deploy, End-to-End-Test

**Files:** keine neuen. `dist/bot.zip` entsteht und wird nicht committed.

Bastian meldet sich an. Die Konsolenschritte kann Claude per Computer Use übernehmen.

- [ ] **Step 1: Packen.** Run: `npm test && npm run package` · Expected: alle Tests PASS, `dist/bot.zip` enthält `src/`. Fehlt `zip` in WSL, zuerst `sudo apt install zip`.
- [ ] **Step 2: `mc-worker` anlegen:** Runtime `nodejs24.x`, Rolle `LabRole`, Handler `src/worker.handler`, Timeout 840 s, 256 MB, Env `LAUNCH_TEMPLATE_NAME=mc-server-lt`, Zip hochladen. Unter *Asynchronous invocation* Retry attempts auf **0** setzen.
- [ ] **Step 3: `mc-interactions` anlegen:** gleiche Runtime und Rolle, Handler `src/interactions.handler`, Timeout 10 s, 512 MB (Kaltstart unter Discords 3-s-Grenze halten), Env `DISCORD_PUBLIC_KEY`, `WORKER_FUNCTION_NAME=mc-worker`, gleiches Zip.
- [ ] **Step 4: HTTP API anlegen:** Route `POST /interactions` → `mc-interactions`, Stage `$default`. Die Invoke-URL notieren.
- [ ] **Step 5: Endpoint in Discord eintragen:** Developer Portal → *Interactions Endpoint URL* = `<Invoke-URL>/interactions` → Speichern.
  Expected: Discord speichert ohne Fehler (PING/PONG erfolgreich). Bei Fehler im CloudWatch-Log von `mc-interactions` nach 401 suchen.
- [ ] **Step 6: /status ohne Server.** Expected: `Server ist aus. Starte ihn mit /start.`
- [ ] **Step 7: /start.** Erst wenn Denis' `mc-server-lt` fertig ist. Expected: zuerst Ladeanzeige, dann `Server wird eingerichtet … IP: x.x.x.x`, später `Server ist bereit: x.x.x.x`. Die Zeit bis «bereit» messen und im Umsetzungsplan-Doc notieren.
- [ ] **Step 8: /start ein zweites Mal.** Expected: sofort `Server ist bereit: …`, in EC2 läuft nur eine Instanz mit `app=mc`.
- [ ] **Step 9: /stop.** Expected: `Stop angefordert …`. Nach etwa einer Minute ist die Instanz `terminated`, und /status meldet `Server ist aus …`. Dafür muss Lions Cronjob laufen.
- [ ] **Step 10: Neustart mit derselben Welt.** /start, ins Spiel joinen, prüfen, ob ein vorher gebautes Objekt noch da ist.
- [ ] **Step 11: Commit** eventueller Anpassungen, Tag `v1.0`.
