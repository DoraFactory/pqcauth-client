# Architecture and implementation order

## Actual dependencies after migration

```mermaid
flowchart TD
  Web[Playground web prototype] --> SDK[SDK transaction safety utilities]
  Web --> Backup[Core backup utilities]
  Web --> Protocol[Core protocol encoding]
  Ext[Chrome integration lab] --> Backup
  Ext --> Protocol
  SDK --> Bytes[Core byte utilities]
  Ext --> Bridge[Temporary localhost bridge]
  Bridge --> Keplr[Keplr]
  Web --> Keplr
```

The web prototype still holds keys and broadcasts. The extension still queries the network, uses a temporary bridge, and only tests signing of expired transactions. Sharing code does not change either flow's permission boundaries.

## Target architecture (not complete)

```mermaid
sequenceDiagram
  actor User
  participant UI as Explorer or standalone PQC web page
  participant SDK as PQCAuth TypeScript SDK
  participant Signer as PQC extension
  participant Keplr
  participant Chain as Dora Vota
  User->>UI: Initiate transaction
  UI->>SDK: Construct request
  SDK->>Chain: Query and simulate
  SDK->>Signer: Request signing of a fixed transaction
  Signer->>User: Independently parse and display; unlock and confirm
  User->>Signer: Approve
  Signer-->>SDK: PQC signature
  SDK->>Keplr: Direct transaction with PQC authorization
  Keplr->>User: Confirm classical signature
  Keplr-->>SDK: Classical signature
  SDK->>SDK: Check returned document and verify signatures
  SDK->>Chain: Broadcast and query execution result
  SDK-->>UI: Status and hash
```

The extension owns keys and transaction confirmation; the SDK coordinates only public data and signatures. Other authorized dApps may replace the Explorer. The extension must not trust page-supplied summaries: it must parse and check the actual signing bytes, requiring renewed confirmation after changes. Registration, recovery, and other management operations need dedicated approval semantics.

## Next stage

1. Define TypeScript APIs, data models, and CosmJS integration boundaries. Add interoperability tests before publishing a release.
2. Implement a web-to-extension provider with per-site authorization, request IDs and lifecycle, account-switch invalidation, duplicate/concurrency controls, payload limits, and a method allowlist.
3. Independently parse and confirm transactions inside the extension. Reject unsupported messages; do not merely expose arbitrary-byte signing.
4. Keep network queries and broadcasting in the SDK/web page. An offline extension checks inputs against local account bindings but cannot independently establish current chain state. Define trusted inputs or proofs without claiming light-client verification.
5. Use dedicated test accounts to validate registration, hybrid signing, rejection, backup restoration, and rotation on-chain before Explorer integration.
6. Review security, distribution, and updates. Consider generating and using recovery keys on a genuinely disconnected device.

Native ML-DSA Cosmos accounts, consensus keys, mobile clients, and a complete wallet replacement are outside this stage.
