# Architecture and integration direction

## Product entry point

The Dora Vota Explorer is the intended user-facing entry point. Add a **PQCAuth** navigation item and reuse its connected wallet account. A separate public PQC website is not planned. The local portal in this repository is an integration harness for the SDK and signer, retained for development and regression checks.

The Explorer can display registration/protection state, guide setup, request lifecycle actions, display progress and transaction receipts. It must not accept PQC passwords, seeds or encrypted backups. Account-switch events invalidate outstanding operations and public signer-account bindings.

## Phase 2 implementation

```mermaid
sequenceDiagram
  actor User
  participant UI as Explorer (local portal during development)
  participant SDK as Typed PQC client
  participant Signer as PQC extension
  participant Keplr
  participant Chain as Dora Vota
  User->>UI: Choose operation with connected account
  UI->>SDK: Restricted operation intent
  SDK->>Signer: Request approval for account and intent
  Signer->>Chain: Independently check pinned network and account state
  Signer->>User: Unlock in extension, review action and fee
  User->>Signer: Approve
  Signer->>Chain: Recheck current policy and sequence
  Signer-->>SDK: Public proofs and canonical transaction bytes
  SDK->>SDK: Verify intent, PQC signatures and exact bytes
  SDK->>Keplr: Request Direct signature
  Keplr->>User: Confirm same account, fee and memo
  Keplr-->>SDK: Classical signature
  SDK->>SDK: Verify returned bytes and classical signature
  SDK->>Chain: Recheck, submit once, query receipt
  SDK-->>UI: Receipt; protection activation is checked separately
```

The signer constructs allowed transactions from operation intent; it has no arbitrary-byte signing endpoint. It uses its own pinned REST endpoint and public chain identity. This is an **online signer**, not an air-gapped device or a light client. Fee simulation sends the public keys and equal-length zero placeholders for registration and rotation proofs. The signer keeps the real proofs local until approval. Public proofs/transaction signatures reach the requesting website only after the extension approval.

`packages/core` owns v1.1.0 encoding and encrypted-backup primitives. `packages/sdk` owns the typed intent-provider contract, public signature verification, pinned-state queries and transaction safety helpers. `apps/signer` owns encrypted key storage and approval. `apps/portal` holds only public account/session/transaction state and connects directly to Keplr. It does not use the old localhost bridge.

The current production-facing API is not yet published. ESM implementations have TypeScript declarations for the provider and verification contract; a complete CosmJS OfflineSigner adapter is not claimed.

## Key storage

| Data | Location | Lifetime |
| --- | --- | --- |
| Keplr mnemonic/private key | Keplr | Never imported into this project |
| Encrypted PQC signing seed | Extension local storage | Persists across restart; password required to use |
| Encrypted recovery setup draft | Extension local storage | Retained until both backups are checked and active matching registration is independently observed in an approval window |
| Decrypted signing/recovery key | Extension service-worker memory | Cleared after operation, failure, lock or cancellation; never returned to the approval page |
| Unlocked root/export CryptoKeys | Extension service-worker memory | Shared account session, five-minute idle deadline; worker suspension/restart locks earlier |
| Signer password / original backup password | Extension input and transient worker messages | Never persisted; cleared after completion/failure |
| Backup files | User-selected download location | User-managed, separate from the password |
| Public key metadata and site grants | Extension storage | Grants can be revoked in the manager |
| Pending transaction metadata | Website local storage | Reconciled by hash and pinned state; never automatically rebroadcast |

See [the signer-wide keyring](signer-keyring.md) for v3 local storage, v2 portable backups, explicit legacy conversion and password changes.

Browser isolation reduces exposure to website code. It does not eliminate compromised-extension updates, compromised operating systems or phishing. Unpacked developer installation is not a signed production distribution channel.

## Account-aware transaction routing

The same Explorer action selects the classic wallet path or PQC + Keplr path from the effective account and transaction policy. Ordinary accounts do not need the PQC extension. All transaction entry points need the shared check; support for individual PQC message types can ship incrementally. See [verified Explorer/widget sources and routing requirements](explorer-integration.md).

## Explorer rollout

1. Confirm the Explorer repository, wallet adapter, account-switch events and exact testnet HTTPS origin. Add that exact origin to the provider and manifest allowlists; do not enable arbitrary websites.
2. Add the PQCAuth navigation route using the Explorer's existing account. Query state and display distinct unknown/unregistered/pending/active/off states.
3. Reuse the SDK and signer for registration and enabling/disabling protection. Keep key setup and all password/file handling inside the extension.
4. Validate real extension loading, origins, Keplr prompts, signature byte preservation, inclusion, H+1 activation and backup restoration with a dedicated account.
5. Integrate other Explorer transaction actions individually. Adding the PQCAuth route does **not** automatically make existing transfer, staking, governance or IBC actions dual-signature capable. Each needs a decoded, supported signing intent and negative tests. Until supported, protected accounts should receive a clear explanation before an unsupported signing attempt.

The current intent set is registration, a fixed 0.001 DORA self-transfer, disable and re-enable. Native ML-DSA Cosmos accounts, consensus keys, mobile clients, mainnet, generic dApp signing and a full wallet replacement are outside this stage.

## Preserved laboratories

`apps/playground` still holds keys in a webpage and broadcasts testnet transactions. `apps/extension` remains the old non-broadcasting bridge/connectivity experiment. They are retained as regression references, not the intended final custody architecture. The new portal shares the old playground's per-account operation lock and pending-transaction key to avoid concurrent submissions from the two test interfaces.
