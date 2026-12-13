# New and existing account flow review

Date: 2026-11-14. Local signer version: 0.1.25. No GitHub push or deployment.

## Scope and planned checks

Review first-time setup, unfinished backups, unregistered saved keys, imported keys, registered accounts, interrupted connections and duplicate registration. Use synthetic accounts with the real keyring and ML-DSA implementation, plus UI fixtures; do not use the user's secrets or broadcast transactions.

## Flow matrix

| Account state | Required behavior | Result |
| --- | --- | --- |
| No signer password or keys | Set one signer password; create keys only after account checks | Existing gate tests pass |
| New keys, neither backup checked | Save and verify both backups before registration | Registration refuses unchecked backups |
| Signing backup checked, window closed | Resume the recovery-backup step with the same key pair | Added reopening regression passes |
| Unregistered account with two original backup files | Import signing then recovery with their original passwords; register afterward | Added real-keyring UI flow passes |
| Completed new-account backups | Prepare and approve registration proofs | Real ML-DSA verification passes; duplicate registration rejected |
| Registered account with local managed signing key | Unlock and connect; no creation or recovery-secret import | Added reconnection regression passes |
| Registered account with no local key | Import matching signing backup only | Existing import tests pass |
| Legacy account keys | Explicit encryption update; preserve key bytes | Existing migration and UI tests pass |
| Saved keys differ from chain | Stop; never connect or generate replacement keys | Added mismatch regression passes |
| Account or website changes, window closes, signer locks | Reject stale approval/signing work | Existing worker and coordinator tests pass |
| Protection change pending or transaction unresolved | Do not silently treat the account as unregistered or resend | Existing policy/coordinator tests pass |
| No on-chain account record | Explain test-DORA funding requirement; keep operation blocked | Added SDK error-classification test passes |

## Findings and fixes

1. Initial account-query failure ended the approval UI and disabled its cancel control. Refactored the query into a retryable load. Retry checks the existing request is still alive, rereads local keys, and revalidates chain registration. Private actions remain hidden until all checks complete. Expired requests cannot be retried. Cancel remains available.
2. An unfunded account produced a generic HTTP failure. A specific account-info 404 / gRPC code 5 now explains that test DORA must be received first. Other failures remain failures and never imply an unregistered account.
3. During loading, a locally complete vault could produce connection-ready explanatory text before chain verification completed. Loading and failure now have neutral check-specific headings and descriptions.

## Results and evidence boundary

- Full `npm run check`: 230 tests passed, including 70 signer tests; type checks, all workspace builds, cross-language signing vectors and artifact checks passed.
- After the final loading-copy adjustment: signer suite, language check and all workspace builds rerun.
- Rendered the built approval page with synthetic extension APIs and a failed-then-successful network fixture. Clicking Retry account check returned to the existing-account Connect account action without creation or backup prompts.
- No real extension storage was read, no real password was entered, and no transaction was signed or broadcast by the live wallet. These checks establish local behavior, not an end-to-end testnet or production audit result.
- A missing root keyring with managed ciphertext intentionally blocks setup. Recovery requires the original browser profile or matching encrypted backups in a usable signer; this review does not introduce a destructive reset wizard.

Reload the unpacked signer from `apps/signer/dist` before manual testnet validation. The local Explorer uses the rebuilt coordinator assets.
