import { b64 } from './bytes.js';

// Match dorad's new-password policy. Never apply this to an existing password.
const commonWords = new Set([
  'password', 'passwordpassword', 'qwerty', 'qwertyuiop', 'letmein', 'welcome', 'admin', 'administrator',
  'iloveyou', 'changeme', 'abc', 'abcdef', 'abcdefgh', 'dorafactory', 'pqcsigner',
]);
export function assessPassword(password) {
  if (typeof password !== 'string' || password.length > 256) return { ok: false, reason: 'Use between 15 and 128 characters for a new password.' };
  const length = Array.from(password).length;
  if (length < 15 || length > 128) return { ok: false, reason: 'Use between 15 and 128 characters for a new password.' };
  if (password !== password.trim() || /[\p{Cc}\p{Cs}]/u.test(password)) return { ok: false, reason: 'Avoid leading or trailing spaces and control characters.' };
  if (!/[A-Za-z]/.test(password)) return { ok: false, reason: 'Include at least one English letter.' };
  if (!/[0-9]/.test(password)) return { ok: false, reason: 'Include at least one number.' };
  if (!/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password)) return { ok: false, reason: 'Include at least one symbol, such as !, @, # or -.' };
  // Compare the entire word after removing only ASCII digits and punctuation at either end.
  const word = password.replace(/^[\x20-\x40\x5b-\x60\x7b-\x7e]+|[\x20-\x40\x5b-\x60\x7b-\x7e]+$/g, '');
  if (commonWords.has(word.toLowerCase())) return { ok: false, reason: 'This password is too common. Choose a different one or generate a password.' };
  return { ok: true, reason: 'Password meets the minimum format requirements. Use a generated password or a strong password from your password manager.' };
}
export function assertStrongPassword(password, owner = '') {
  const result = assessPassword(password, owner);
  if (!result.ok) throw Error(result.reason);
}
export function generateStrongPassword() {
  // Preserve 32 random bytes losslessly; the fixed suffix guarantees all three
  // character classes even when the random encoding lacks a digit or symbol.
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  try { return b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + 'A1!'; }
  finally { bytes.fill(0); }
}
