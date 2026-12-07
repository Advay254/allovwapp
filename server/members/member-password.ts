import { randomInt } from 'node:crypto';

/** No look-alike characters (0, O, 1, l, I), so a password read aloud or typed by hand is not misread. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const LENGTH = 16;

/** A random one time password, from the system's secure random source. */
export function generateTemporaryPassword(): string {
  let out = '';
  for (let i = 0; i < LENGTH; i += 1) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}
