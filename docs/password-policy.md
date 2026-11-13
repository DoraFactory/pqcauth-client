# Password protection for PQC key backups

Status: implemented locally; testnet configuration retained. This change is not a mainnet release or a security audit.

## New keys

- Recommend the extension's Generate strong password action or a password manager. The generator uses 32 bytes from Web Crypto getRandomValues, encoded losslessly as 43 base64url characters. This gives 256 bits of source entropy under the browser CSPRNG assumption; it is not a certification of the entire application.
- Manually entered passwords must have 20 to 128 Unicode code points, no leading/trailing whitespace or control/unpaired-surrogate characters, zxcvbn score 4 and an estimated guessesLog10 of at least 18. The stricter estimate is a project policy for offline key protection, not a NIST requirement or a proof of entropy. Dictionary coverage is limited, especially outside English. Prefer randomly generated passwords for production accounts.
- The estimator and dictionaries are bundled and run locally. No password, prefix, hash or score is sent to a password-check service. The shared encryption function enforces the policy, including the legacy playground. No character-class mixture rule, silent trimming, truncation or normalization is applied.
- The signer asks for confirmation before creating keys. A generated password is shown only in the user's extension UI for saving; confirmation is not auto-filled. Generation/visibility controls are only available when setting up new keys. Confirmations are cleared afterwards; signing/import/unlock retain their existing behavior.

## Cryptography and compatibility

AES-256-GCM, random 128-bit salt, random 96-bit nonce and PBKDF2-HMAC-SHA256 with 600,000 iterations remain unchanged. Backup format stays v2. Account, network, key role, public-key fingerprint and KDF identifier remain authenticated. Password and decrypted material are not persisted.

Opening/importing an existing backup does not apply new-password rules: rejecting an old password would strand its owner. This also means existing weak-password vaults are NOT strengthened by updating the extension. No automatic re-encryption or key migration is included. Before mainnet onboarding of legacy vaults, provide a reviewed password-change/re-encryption flow with new-backup verification. Previously copied old ciphertext remains attackable even after a password change; compromised backups can require key rotation.

Recovery material retains its current lifecycle: encrypted temporary setup draft, independently saved backup, removal from local storage only after verified active registration and matching on-chain keys. No protocol or chain enforcement changes.

## Release limits

- A password meter is heuristic, not a quantum-resistance measurement. A generated random password offers a much clearer entropy basis than a human-chosen phrase.
- Strengthening the password does not fix browser compromise, malicious extension updates, dependency compromise or transaction-review mistakes. JavaScript secret clearing is best effort.
- Argon2id evaluation, backup re-encryption, dependency/supply-chain review and independent security audit are still needed in the production review; none is implied by these tests.
- Using NIST password-UX guidance does not imply compliance with NIST authentication assurance levels or FIPS validation. Offline key encryption has a different threat model from server login.

References: [zxcvbn-ts usage](https://zxcvbn-ts.github.io/zxcvbn/guide/getting-started/), [NIST digital identity guidance](https://pages.nist.gov/800-63-4/sp800-63b.html), [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
