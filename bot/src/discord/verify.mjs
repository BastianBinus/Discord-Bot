import { createPublicKey, verify } from 'node:crypto';

// Prüft die Ed25519-Signatur, mit der Discord jede Interaction signiert.
// Signiert ist timestamp + rawBody. Jeder Fehler ergibt false.
export function verifySignature({ rawBody, signature, timestamp, publicKeyHex }) {
  try {
    if (!signature || !timestamp || !publicKeyHex) return false;
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(publicKeyHex, 'hex').toString('base64url') },
      format: 'jwk',
    });
    return verify(null, Buffer.from(timestamp + rawBody), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}
