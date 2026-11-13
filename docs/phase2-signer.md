# Phase 2: isolated PQC signer

Scope: a new MV3 signer, a key-free web portal and a typed SDK, using existing v1.1.0 encoders. Keep the current web laboratory and extension connectivity laboratory intact. The local integration is limited to the pinned long-term testnet and exact origins http://127.0.0.1:8787 and http://127.0.0.1:5173. Supported intents: registration, protected self-transfer, explicit-recipient native DORA send, disable and re-enable protection. No generic blind-signing API or mainnet support.

Key boundary: generate/import, encrypt, backup validation and private-key operations occur only inside the extension; private-key operations run in its service worker. Website requests contain account public keys and operation intent, never seeds, encrypted backups or passwords. The signer independently queries the fixed chain, computes fees, renders its own approval and reconstructs allowed messages. The portal verifies the returned public PQC proofs/transaction bytes before invoking Keplr, then checks Keplr's response and broadcasts once.

Planned validation: sender origin/frame/document checks, exact request schemas and size bounds, one approval at a time, popup closure/replay/expiry/restart failure, encrypted vault isolation and account/network binding, backup verification before registration, independent state/fee checks, intent/byte/PQC signature tampering, wallet mutation/cancellation, one-shot broadcast and pending restoration. Synthetic keys only. Browser loading, real Keplr prompts and on-chain receipts are separate acceptance gates; never claim them from mocks.

## Product decision

Use the Dora Vota Explorer as the eventual public entry point, with a PQCAuth navigation tab and its existing wallet connection. `apps/portal` remains a local SDK/signer integration harness. No second public website is being deployed. A local Explorer integration is now implemented on port 5173 and allowlisted. Its source and runtime checks are recorded in [the local work log](local-integration/2026-11-10.md); it has not been pushed or deployed. See [the rollout](architecture.md#explorer-rollout).

## Initial phase-two implementation and checks (2026-11-10, before local Explorer integration)

- Added separate `apps/signer` and key-free `apps/portal`; retained the original web and bridge laboratories.
- Added typed provider and public-verification interfaces, exact intent schemas, canonical transaction reconstruction, independent pinned-state/fee checks, own-window approval, encrypted backup migration and website permissions.
- Shared the per-account Web Lock and public pending record with the original web laboratory. Unknown broadcast results stay pending; expiry recovery requires an unchanged sequence at a pinned state after timeout.
- Recovery setup drafts survive reload before either download/check. Removal requires both backup checks, matching active signing/recovery public keys and enabled protection; decrypted bytes are erased on completion/failure as a best effort, not a guarantee about all JavaScript/runtime memory copies.
- Initial new test run found a missing brace in the new portal test fixture and an outdated expected error in a chain fixture after pinned-state checks were added. Fixed the fixture and made identity rejection explicit before state queries. Focused reruns passed.
- Reviewed optional Chrome MessageSender tab/frame fields. Internal approvals additionally resolve the sender's browser document through `runtime.getContexts` and require the exact request URL and popup tab/window. This avoids relying on optional sender.tab while maintaining window binding. Reference: https://developer.chrome.com/docs/extensions/reference/api/runtime#type-MessageSender
- Read-only testnet check returned HTTP 200 for PQC params at height **15809376**, with matching `x-cosmos-block-height`, network ID and normal emergency mode. Latest-block plus pinned params took **16464 ms** in this observation. This is connectivity/state-query evidence only, not wallet or transaction acceptance.
- New portal returned HTTP 200 locally. Opened a separate Chrome tab and visually checked Chinese/English switching and the top-right Connect Keplr control. Did not reload the user's old page, read their vault, import their backups, approve Keplr or broadcast a real transaction.

## Remaining real-browser acceptance

Load the new unpacked signer, approve its installation, connect a dedicated Keplr account, import/create backups inside the plugin, then perform registration, protected self-transfer, disable/re-enable and post-inclusion activation checks. Exercise rejection, popup closure, account switching and restoration in real Chrome. Mocked Chrome/message/DOM tests do not establish those results. The extension has not been installed or published by this change.

Follow-up requirement: the Explorer must route the same existing action by effective account policy, preserving the ordinary Keplr path without requiring the PQC extension. Inspected the current default Explorer ref and its pinned widget source, identified the shared dialog and separate conversion paths, and documented the routing/rollout contract in [Explorer integration](explorer-integration.md). No Explorer or widget source/deployment was modified.

Final local checks: **136/136 tests passed** (5 core, 4 SDK, 10 original extension, 92 original playground, 6 portal, 18 signer, 1 CLI), 7 Go vectors, TypeScript interface check, all builds, language check and packaged-artifact/HTTP checks. Browser observation covers the new portal's initial screen and language controls only; installation, extension approvals, wallet signing and chain receipts remain pending real acceptance.

## Local Explorer follow-up

See [local integration results](local-integration/2026-11-10.md). New native sends bind recipient, amount and memo in both the extension review and the verified returned bytes. The SDK coordinator routes ordinary accounts without invoking the extension and refuses unsupported protected actions. The signer uses lightweight RPC status for height/time and independently checks pinned REST state. These local changes supersede the initial integration limitations above; live transaction receipts remain a separate acceptance gate.

The local signer now uses a 360 x 540 toolbar popup, key management within the same toolbar popup and a compact 420 x 680 approval window. Local version 0.1.2 retains the fix for the browser native-fetch receiver error found during actual connection testing. Reload is required; see the work log for the remaining runtime checks.
