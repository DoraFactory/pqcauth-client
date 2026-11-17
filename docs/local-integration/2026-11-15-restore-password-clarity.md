# Restore password clarity and compact approval actions

Status: local changes and rebuilt signer 0.1.26. Not pushed; no live wallet or user keyring modified.

## Finding and scope

The registered-account screen was asking for a new local signer password, but its restore heading made it look like the original backup password was rejected. Existing-key unlock, legacy conversion and backup decryption already bypass new-password strength validation. Keep the 15-character policy for newly created passwords only.

## Changes

- Registered accounts without a local key now start with backup selection and verification of its original password. No device password form is shown at this stage.
- After verification, create or unlock the local signer password, then save the verified original key encrypted on this device. Newly created passwords retain the 15-character policy; existing passwords and backup passwords do not use this policy.
- Verification keeps the restored seed only in worker memory, bound to the approval request, account and deadline. Cancellation, lock, request expiry and completion clear the staged seed. Saving rechecks the registered keys and refuses replacement of an existing local account.
- Keep backup selection before its original password field and retain registered-key matching.
- Move Cancel to the fixed header; use the compact action-footer styles and hide an empty footer.
- Preserve original key material and all encryption policies.

## Checks and results

Planned checks: short-password unlock UI, real encrypted legacy-backup import and conversion, existing signer regressions, language check, build, and 360 x 600 visual inspection.

- Initial copy-only fix: 73 signer tests passed, but user feedback showed the device-password-first sequence remained confusing. Superseded by the backup-first flow above.
- First backup-first run: two existing UI tests failed because their fixtures expected one-step import. Updated the fixtures to verify and save separately; 78 signer tests then passed. Added an actual-worker regression for verification before setup: 79 signer tests passed.
- A synthetic 12-character historical password imports through the approval controls and converts both key seeds without changing them. Wrong-password conversion leaves old data intact.
- Existing signer unlock does not apply setup strength validation; new-password validation remains in place.
- Full `npm run check` passed: language, types, builds, 239 tests, Go/JavaScript protocol vectors and artifact checks. The signer subset contains 79 tests.
- Regression coverage includes short original passwords before any keyring exists, incorrect passwords, wrong account/key, cancellation during verification, lock, expiry, key changes and repeat-save rejection.
- Browser preview at 360 x 600 in Chinese: the first restore screen shows backup selection, no new-password form or strength requirement, and Cancel in the header. Preview used the actual UI bundle with synthetic extension and chain responses, not real storage or network signing.

Reload the unpacked extension from apps/signer/dist to use the local build. The browser automation security policy blocked access to the extension-management page; reloading the user's installed extension and real account restoration remain user-operated acceptance steps. This is not evidence of a live restored account or a submitted transaction.

## Follow-up: explain the separate predictability gate (0.1.27)

User feedback showed that a sufficiently long new device password was rejected as predictable, while the requirements only disclosed length and character classes. The existing offline estimator requires score 4 and guessesLog10 >= 14; this is a heuristic, not measured entropy or a quantum-security guarantee. No password policy was changed.

The setup form now discloses the additional predictability check in advance, explicitly marks sufficient length when another check fails, and avoids a duplicate generic submission error. Planned and completed checks: core password policy and signer password-form regressions (15 passed), language validation, signer rebuild and diff whitespace check. Exactly 15 suitably random characters still pass; a 15-character predictable fixture fails with the separate reason, and existing short-password unlock remains accepted. This follow-up was not verified in the user's installed extension and is not pushed.

## User-directed policy change: remove score gating (0.1.28)

The user explicitly requested retaining length, English letter, digit and punctuation requirements while removing the strength-score rejection. Removed the estimator and dictionaries from the shared policy and dependencies, and removed the obsolete predictability messaging. UI and encryption/keyring operations now use the same deterministic checks. Leading/trailing whitespace, controls, unpaired surrogates and invalid lengths remain rejected. Existing-password unlock and backup decryption are unchanged; no stored keys or passwords were rewritten.

Validation plan: test a compliant but previously low-scoring password through UI setup, keyring setup/password change and encrypted backup round-trip; test the reproduced 15-to-16-character repeated-pattern transition; retain missing-character-class, short-password and original-password compatibility checks; run the complete repository check and rebuild 0.1.28. This intentionally permits predictable passwords that meet composition requirements; passing the policy is not a strength guarantee. Earlier 0.1.27 notes above describe historical behavior superseded by this request.

Result: `npm run check` passed: language, types, all builds, 242 tests (81 signer tests), Go/JavaScript vectors and artifact checks. Diff whitespace check passed. Version 0.1.28 is built in apps/signer/dist. No installed user extension was reloaded, no live account password was changed, and no GitHub push was performed.
