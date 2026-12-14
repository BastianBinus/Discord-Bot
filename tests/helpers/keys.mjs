import { generateKeyPairSync, sign } from 'node:crypto';
export function makeKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const x = publicKey.export({ format: 'jwk' }).x;
  return {
    publicKeyHex: Buffer.from(x, 'base64url').toString('hex'),
    sign: (message) => sign(null, Buffer.from(message), privateKey).toString('hex'),
  };
}
