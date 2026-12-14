# PQCAuth Client

PQCAuth client SDK and browser signer extension for Dora Vota, enabling post-quantum co-signing with existing Cosmos wallets.

**Experimental testnet client; not audited for production use.** This implementation comes from the Dora Vota v1.1.0 web prototype and standalone Chrome extension integration experiment. Software-wallet testing is limited to Keplr; compatibility with all Cosmos wallets is not claimed.

The intended product entry point is a **PQCAuth tab in the Dora Vota Explorer**, backed by an independent PQC signer extension. The local portal is a development harness, not another public website.

Source code is ESM JavaScript with a typed intent-provider and verification interface. This is not a complete CosmJS OfflineSigner adapter or a published TypeScript SDK release. All workspaces are `private` and are not published to npm.

## PQC Signer v1.0.0-beta

The beta covers the [Chrome Signer](apps/signer/README.md) for the Dora Vota testnet. Its protocol stays at version 1. The SDK and other private packages retain their own versions. SLH-DSA depends on activation on the connected chain. Keep the recovery key offline.

## Current capabilities

| Component | Implemented | Boundaries |
| --- | --- | --- |
| `packages/core` | v1.1.0 protocol encoding, PQC signing documents, registration proofs, encrypted backup utilities | No network or browser storage access; cryptography comes from injected implementations or pinned dependencies; not a complete transaction decoder |
| `packages/sdk` | Typed extension intents, public PQC verification, pinned chain-state checks, session/Direct guards, single-broadcast and inclusion handling | No vault or complete CosmJS signer adapter |
| `apps/signer` | Independent MV3 vault, backup setup/import, origin permissions, readable approval, restricted registration/transfer/protection intents | Testnet; online state checks; real-wallet acceptance pending |
| `apps/portal` | Key-free webpage using the signer and Keplr directly, with public pending metadata | Local integration harness for the future Explorer route |
| `apps/playground` | PQC key generation and backup, registration, on-chain checks, hybrid self-transfers, classical-only rejection tests, enabling/disabling self-protection, bounded pending-transaction reconciliation | **Holds keys in the web page and broadcasts testnet transactions**; transfers only to the connected account |
| `apps/extension` | Encrypted signing-backup import, account matching, locking, Keplr direct-connect probes and web bridge, signing and verification | **No broadcasting**; still queries the testnet and is not an offline extension; no general dApp provider |
| `tools/backup-cli` | Create encrypted signing backups or convert legacy files offline | Use `dorad tx pqcauth pqc-key restore` for v5, v6 and v7. Only the legacy ML raw export writes an unencrypted private key. |

User-provided screenshots from local Keplr 0.13.53 testing show a failed direct cross-extension probe and a classical signature obtained through the web bridge and verified locally. This is not acceptance evidence for an included PQC hybrid transaction. See [verification records](docs/verification.md).

## Quick start

Requires Node.js **22.12+** (Node 24.14.0 in `.nvmrc` is recommended), npm workspaces, and Chrome with Keplr installed.

```sh
git clone https://github.com/DoraFactory/pqcauth-client.git
cd pqcauth-client
npm ci --ignore-scripts
npm run check
```

`check` builds all applications and runs offline tests, Go signature-vector checks, and artifact checks. It does not connect to a wallet or broadcast transactions.

### New signer integration

1. Start the local service with `npm start`.
2. Load `apps/signer/dist-local/` as an unpacked extension for local testing. The public testnet Explorer requires the Chrome Web Store ID. See [installation](apps/signer/README.md).
3. Open **http://127.0.0.1:8787/signer/**. Connect Keplr, then connect PQC Signer.
4. Complete key setup/import in the extension window. Review an operation in the extension, then confirm it in Keplr.

The old bridge is not used. See [signer installation and migration](apps/signer/README.md), [architecture](docs/architecture.md) and [phase-two evidence](docs/phase2-signer.md). Existing web keys are not copied automatically; users import their own encrypted backup inside the extension.

### Original web laboratory

```sh
npm start
```

Open **http://127.0.0.1:8787/**. If an older prototype occupies port 8787, stop that service first or use `PQC_TEST_PORT=8788 npm start`. Browser storage is isolated by port; migrate through encrypted backups rather than deleting the old vault. Do not use the `localhost` alias.

The playground uses the Dora Factory visual style and offers persistent English / Simplified Chinese switching. Account and local-key detection reveal the appropriate next step; downloading a backup never replaces re-import verification. The original extension laboratory remains unchanged.

See the [playground instructions](apps/playground/README.md). Never enter a Keplr mnemonic or use mainnet keys.

### Original Chrome connectivity laboratory

Enable Developer mode at `chrome://extensions`, select **Load unpacked**, and load **`apps/extension/dist/`**. Click **Dora PQC Auth Lab** to open its interface.

For the bridge experiment, run this in a separate terminal:

```sh
npm run bridge
```

The bridge uses `http://127.0.0.1:8790/pqc-keplr-bridge` and does not depend on the playground at port 8787. Keep the bridge tab open and return to the extension. See the [extension instructions](apps/extension/README.md).

Loading from a different directory may create a new extension ID and separate storage. Do not uninstall the old extension or clear its data before verifying backups. Do not copy internal browser key storage.

## Layout

```text
packages/core/        Network-free protocol and backup utilities
packages/sdk/         Keyless transaction safety utilities
apps/playground/      Long-term testnet web prototype with broadcasting
apps/extension/       Non-broadcasting Chrome signing lab and temporary bridge
apps/signer/          Independent MV3 key vault and intent-based approval
apps/portal/          Key-free development harness for Explorer integration
fixtures/go-v1.1.0/   Existing public Go-generated signature vectors
scripts/             Artifact and local-service checks
tools/backup-cli/     Offline emergency backup export
docs/                Architecture, migration, and verification records
```

## Product direction

The target is **Explorer / dApp → TypeScript SDK → independent PQC signer extension → Keplr → broadcast**. The SDK coordinates transactions, the extension holds PQC keys, and Keplr holds classical keys.

Still to implement: stable TypeScript types and APIs, CosmJS integration, site authorization and independent signing confirmation, a general provider, an offline extension boundary, registration/rotation/recovery product flows, and full end-to-end acceptance. **These are plans, not delivered capabilities.** Native ML-DSA accounts and consensus signing are out of scope.

- [Architecture and next steps](docs/architecture.md)
- [Security boundaries](SECURITY.md)
- [Source and migration notes](docs/migration.md)
- [Verification records](docs/verification.md)
- [Contribution guidelines](CONTRIBUTING.md)

## License

Apache-2.0, retaining this repository's [LICENSE](LICENSE). Third-party dependencies retain their own licenses; bundles preserve license comments.
