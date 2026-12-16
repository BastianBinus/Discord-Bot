// API Gateway (HTTP API) liefert den Body je nach Content-Type base64-kodiert.
// Die Signatur gilt für den originalen Text, deshalb hier zurückdekodieren.
export function getRawBody(event) {
  if (!event.body) return '';
  return event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
}
