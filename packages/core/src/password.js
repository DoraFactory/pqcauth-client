import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import { dictionary as common, adjacencyGraphs } from '@zxcvbn-ts/language-common';
import { dictionary as english, translations } from '@zxcvbn-ts/language-en';
import { b64 } from './bytes.js';

// This is an offline heuristic gate, not a measurement of entropy or quantum security.
// Do not retain the estimator result: it includes the supplied password and matched text.
const estimator = new ZxcvbnFactory({
  translations, graphs: adjacencyGraphs, maxLength: 256,
  dictionary: { ...common, ...english },
});
export function assessPassword(password, owner = '') {
  if (typeof password !== 'string' || password.length > 256) return { ok: false, reason: 'Use between 15 and 128 characters for a new password.' };
  const length = Array.from(password).length;
  if (length < 15 || length > 128) return { ok: false, reason: 'Use between 15 and 128 characters for a new password.' };
  if (password !== password.trim() || /[\p{Cc}\p{Cs}]/u.test(password)) return { ok: false, reason: 'Avoid leading or trailing spaces and control characters.' };
  if (!/[A-Za-z]/.test(password)) return { ok: false, reason: 'Include at least one English letter.' };
  if (!/[0-9]/.test(password)) return { ok: false, reason: 'Include at least one number.' };
  if (!/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password)) return { ok: false, reason: 'Include at least one symbol, such as !, @, # or -.' };
  const { score, guessesLog10 } = estimator.check(password, ['dora', 'dorafactory', 'doravota', 'pqcauth', 'keplr', owner]);
  if (score < 4 || guessesLog10 < 14) return { ok: false, reason: 'This password is too predictable. Generate a password or use a longer random passphrase.' };
  return { ok: true, reason: 'Password meets the new-key requirements.' };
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
