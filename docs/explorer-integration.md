# Explorer account-aware signing integration

## Product requirement

The same existing transfer, staking or voting button should work for both account classes. Users do not choose a separate "PQC transfer" button or manually select a signature mode.

| Effective state at signing time | Product behavior |
| --- | --- |
| Ordinary classic account; chain does not require PQC | Existing wallet flow; no PQC extension installation, connection or prompt |
| Account requires PQC; all transaction messages supported | PQC extension review/signature, then Keplr Direct signature, exact-byte verification and one broadcast |
| Account requires PQC; extension unavailable or key missing/mismatched | Setup/import/unlock guidance; no classical fallback |
| Account requires PQC; any message is unsupported | Explain unsupported operation before requesting either signature; never silently downgrade |
| Unknown/stale policy, network error or account change | Retry/recheck/cancel; do not classify as an ordinary account |
| Pending registration/protection/key transition | Wait for effective state, then rebuild the transaction |

The PQCAuth tab manages registration, protection state, setup guidance and lifecycle actions. The extension owns password entry, backup handling and private signing. Explorer keeps its existing connected wallet and is the user-facing entry point; the local portal remains a development harness.

All transaction-producing entry points must pass through the routing boundary. Supporting PQC message types can be incremental; ordinary accounts must remain usable while coverage grows. Read-only/navigation buttons do not need this routing.

"Registered" and "requires PQC" are not equivalent. Resolve the effective account policy, active key, global enforcement and emergency state at a known height, and classify the complete message list. v1.1.0 registration has key-possession proofs; protection changes/other lifecycle actions have their own requirements even when ordinary transfers may use the classic path. Do not generalize a bank-transfer decision to lifecycle, Authz, Feegrant, multisigner or native ML-DSA transactions. Do not infer authorization from successful gas simulation.

## Verified source inventory (2026-11-10)

GitHub connector returned 404 for the repository. Refreshed the existing Git remote instead. Latest default `origin/master` inspected: **70fc834**. Also inspected `origin/codex/vercel-testnet` **6135ad1**; no assertion that either is currently deployed. Local checkout is on a different historical branch and was not modified.

- [Wallet store](https://github.com/DoraFactory/vota-explorer/blob/70fc834/src/stores/useWalletStore.ts): connected wallet/account context.
- [Transaction store](https://github.com/DoraFactory/vota-explorer/blob/70fc834/src/stores/useTxDialog.ts): common operation-dialog state.
- [Dialog wrapper](https://github.com/DoraFactory/vota-explorer/blob/70fc834/src/components/TxDialog.vue): delegates to `ping-tx-dialog`; adding a PQCAuth menu alone does not change signing.
- [Widget manifest](https://github.com/DoraFactory/vota-explorer/blob/70fc834/widget-manifest.json): pins `DoraFactory/ping-widget` at **66bca0dfdd0f92442e1b20e391e15170d1cc65cc**, with per-file hashes.
- [Widget transaction submission](https://github.com/DoraFactory/ping-widget/blob/66bca0dfdd0f92442e1b20e391e15170d1cc65cc/lib/components/TxDialog/index.vue): builds messages, estimates fees, calls `UniClient.sign`, broadcasts and observes outcomes.
- [Keplr adapter](https://github.com/DoraFactory/ping-widget/blob/66bca0dfdd0f92442e1b20e391e15170d1cc65cc/lib/wallet/wallets/KeplerWallet.ts): reconstructs TxBody from messages and memo. A prepared PQC extension cannot be passed through this unchanged; the hybrid adapter must preserve the authorized final body/auth bytes and enforce unchanged wallet output.
- [Token conversion](https://github.com/DoraFactory/ping-widget/blob/66bca0dfdd0f92442e1b20e391e15170d1cc65cc/lib/components/TokenConvert/index.vue): contains separate `signAndBroadcast` paths and a `broadcastTx` path. Inventory and route these explicitly; modifying only `useTxDialog` does not cover them.
- [v1.1.0 enforcement](https://github.com/DoraFactory/doravota/blob/v1.1.0/x/pqcauth/ante/verify.go): `pqcRequiredForClassicAccount`, lifecycle requirements, effective policy and Direct-mode checks define the protocol boundary. Client routing is guidance and orchestration, not a replacement for chain enforcement.

## Implementation boundary

Introduce one transaction coordinator in the widget/signing layer with the complete message list, chain identity and selected signer. Query effective state before simulation/signing, choose a route, and bind that decision to chain/account/policy version. Recheck after approvals before broadcast. UI caches are for display only. Do not globally monkey-patch `window.keplr`, and do not retry the classic path after a PQC failure.

The classic branch calls the current wallet adapter unchanged where protocol policy permits it. The hybrid branch uses a dedicated adapter that finalizes messages, fees, memo and timeout before PQC authorization; verifies PQC signatures; passes those exact bytes to Keplr Direct; verifies wallet-returned bytes/signature; and broadcasts once. Fee/memo changes require rebuilding and both approvals again.

Each supported hybrid message must have independent extension decoding, signer/recipient/amount validation and readable review. A transaction with multiple messages is supported only if every message is reviewed and permitted. The local signer accepts lifecycle operations plus all nine message types currently exposed by active Explorer sending buttons. See the local coverage table below. It remains an explicit intent adapter, not a generic adapter for arbitrary Explorer messages.

## Rollout and acceptance

1. Add shared routing and PQCAuth management route; ordinary-account regression across every current transaction entry point.
2. Add arbitrary-recipient bank transfer as the first product transaction, with exact recipient/18-decimal amount display and negative cases. The present fixed self-transfer is only a protocol test.
3. Add delegation, undelegation, redelegation and rewards; review batch reward withdrawals explicitly.
4. Add governance vote/deposit. Inventory actual IBC and conversion execution paths separately before enabling PQC there.
5. Rebuild the widget from reviewed source, update the pinned widget manifest/hashes, and build the Explorer. Do not patch a downloaded bundle or bypass hash gates.

For each message family, test ordinary account without the plugin, protected account, disabled protection, pending activation, RPC error, missing/mismatched keys, unsupported Direct wallet, user cancellation, account switch, fee/memo mutation and ambiguous broadcast. Record real Keplr receipts and state assertions separately from mocks. No Explorer/widget source or deployment was changed in the phase-two signer commit.

## Local implementation (not pushed)

The local Explorer and widget branches route all 21 transaction-dialog launch sites through `UniClient.execute`. Widget requests use the existing dialog for progress and results; management operations use the PQCAuth progress dialog. The extension retains independent approval. Checksum-pinned builds and the 0.1.12 extension are local only.

| Explorer action | Reviewed message | Approval contents |
| --- | --- | --- |
| Send | MsgSend | Recipient, every coin, exact DORA or base-unit amount |
| Delegate / undelegate | MsgDelegate / MsgUndelegate | Validator, amount, unbonding notice when applicable |
| Redelegate | MsgBeginRedelegate | Source and destination validators, amount |
| Claim rewards / commission | MsgWithdrawDelegatorReward / MsgWithdrawValidatorCommission | Every validator and operation; payout is chain-calculated |
| Vote | gov.v1.MsgVote | Exact proposal ID, option, metadata |
| Deposit | gov.v1.MsgDeposit | Exact proposal ID and each deposited coin |
| IBC transfer | transfer.v1.MsgTransfer | Channel, port, receiver, token, timeout height/timestamp, packet memo |

All reviews also show the transaction memo, network fee and validity height. Each typed message is independently validated and encoded inside the extension. Batch size is bounded to 64 messages/24 KB of decoded review data, and the existing 2 million gas safety limit still applies; exceeding limits stops the operation without silently dropping messages. Non-native assets show exact base units and full denomination, without trusting webpage token symbols or decimals.

Dora-side token-conversion deposits use the same routing (although their current dashboard launcher is hidden). Osmosis swaps and transfers originate on Osmosis, which does not enforce Dora PQCAuth. Retired Wasm execution remains unavailable. Unknown messages, fee grants/payers, multi-signer requests and native ML-DSA wallets are not enabled by this change. Adding a future message type requires a validator, encoder, readable review and tests; this is not blind signing of arbitrary protobuf.

See [the work log](local-integration/2026-11-11.md) for automated results and the remaining manual Keplr/testnet acceptance. No claim of completed live transactions for every operation.
