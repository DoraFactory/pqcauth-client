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
  if (typeof password !== 'string' || password.length > 256) return { ok: false, reason: 'Use between 20 and 128 characters for a new password.' };
  const length = Array.from(password).length;
  if (length < 20 || length > 128) return { ok: false, reason: 'Use between 20 and 128 characters for a new password.' };
  if (password !== password.trim() || /[\p{Cc}\p{Cs}]/u.test(password)) return { ok: false, reason: 'Avoid leading or trailing spaces and control characters.' };
  const { score, guessesLog10 } = estimator.check(password, ['dora', 'dorafactory', 'doravota', 'pqcauth', 'keplr', owner]);
  if (score < 4 || guessesLog10 < 18) return { ok: false, reason: 'This password is too predictable. Generate a password or use a longer random passphrase.' };
  return { ok: true, reason: 'Password meets the new-key requirements.' };
}
export function assertStrongPassword(password, owner = '') {
  const result = assessPassword(password, owner);
  if (!result.ok) throw Error(result.reason);
}
export function generateStrongPassword() {
  // 32 independent random bytes: 256 bits of source entropy, encoded without loss.
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  try { return b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  finally { bytes.fill(0); }
}
