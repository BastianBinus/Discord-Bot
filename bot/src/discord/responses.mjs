// Antworten im Format, das API Gateway an Discord zurückgibt.
const json = (payload) => ({
  statusCode: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(payload),
});

// Typ 1: Antwort auf Discords PING beim Eintragen des Endpoints
export const pong = () => json({ type: 1 });

// Typ 4: sofortige Nachricht; flags 64 = nur für den Aufrufer sichtbar
export const reply = (content, { ephemeral = false } = {}) =>
  json({ type: 4, data: ephemeral ? { content, flags: 64 } : { content } });

// Typ 5: deferred response, Discord zeigt eine Ladeanzeige, die Nachricht folgt später
export const deferred = () => json({ type: 5 });

export const unauthorized = () => ({
  statusCode: 401,
  headers: { 'content-type': 'text/plain' },
  body: 'invalid request signature',
});
