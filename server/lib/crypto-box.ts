import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const SALT = Buffer.from('allov-hkdf-salt-v1', 'utf8');
const LABEL_DATA = 'allov-data-encryption-v1';
const PREFIX = 'v1:';

/** Encrypts and decrypts stored secrets. Each value is bound to the place it is stored. */
export interface CryptoBox {
  seal(plaintext: string, aad: string): string;
  open(token: string, aad: string): string;
}

/**
 * AES-256-GCM. The key is derived from ENCRYPTION_KEY with HKDF, never used as is.
 * Stored form: "v1:" + base64(iv 12 bytes | tag 16 bytes | ciphertext).
 * The associated data ties a value to its row, so a value copied to another row fails to open.
 */
export function createCryptoBox(encryptionKey: string): CryptoBox {
  const key = Buffer.from(
    hkdfSync('sha256', Buffer.from(encryptionKey, 'utf8'), SALT, LABEL_DATA, 32),
  );
  return {
    seal(plaintext, aad) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
      cipher.setAAD(Buffer.from(aad, 'utf8'));
      const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    open(token, aad) {
      if (!token.startsWith(PREFIX)) throw new Error('Unrecognized encrypted value format.');
      const buffer = Buffer.from(token.slice(PREFIX.length), 'base64');
      if (buffer.length < 29) throw new Error('Encrypted value is truncated.');
      const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(0, 12), {
        authTagLength: 16,
      });
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(buffer.subarray(12, 28));
      return Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]).toString(
        'utf8',
      );
    },
  };
}

export const aadCredential = (sessionId: string, key: string): string =>
  `allov|credential|${sessionId}|${key}`;
export const aadChallenge = (sessionId: string): string => `allov|challenge|${sessionId}`;
export const aadWebhookSecret = (endpointId: string): string =>
  `allov|webhook-secret|${endpointId}`;
