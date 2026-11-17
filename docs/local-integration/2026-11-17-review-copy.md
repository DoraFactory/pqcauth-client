# Password and activation review wording

Local signer build 0.1.35; no GitHub push or chain transaction.

Requested checks: password boundary/legacy compatibility, signer password UI, operation review, shared Chinese catalog, build and artifact validation.

- Password success text now states minimum format requirements and recommends generated/password-manager passwords. Length and character rules are unchanged; no heuristic score block was added.
- Registration, enable and disable confirmation screens explain that successful inclusion in block H takes effect in H+1, and ask users to wait for on-chain state confirmation. Both English and Chinese are updated. Transfer/delegation review does not get this policy-change notice.
- Verified the rule against local chain implementation `x/pqcauth/keeper/msg_server.go` (registration and SetProtection) and policy normalization. No claim about the running network build is made.
- Focused existing regression suite: 49/49 passed. All workspace builds, language check, packaged-artifact check and git diff whitespace check passed.
- Evidence: `evidence/2026-11-17-review-copy/pqc-review-copy-tests.log` and `pqc-review-copy-build.log`.
- Built extension: `apps/signer/dist`. Installed Chrome reload and real Keplr/chain acceptance were not performed in this copy-only change.
