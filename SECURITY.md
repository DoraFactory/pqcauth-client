# Security boundaries

This is an experimental testnet client without an independent security audit. Do not store mainnet or long-term high-value account keys in it. Passing functional tests is not a security audit.

## Current boundaries

- The playground decrypts and uses PQC private keys inside the web page. Encryption at rest does not protect against compromised page code or a compromised release pipeline when keys are unlocked.
- Initialization generates signing and recovery keys in the same page and uses the same backup password. Two distinct random keys do not create two independent security environments.
- The extension is isolated from ordinary web pages, but depends on its own code, updates, browser configuration, and device security. It currently has network permissions and is not a cold wallet or physically isolated signer.
- Clearing plaintext keys from JavaScript memory is best effort. Password strings and runtime copies cannot be guaranteed to be fully erased.
- In the legacy playground, while setup is unfinished, browser storage holds both encrypted key envelopes and public local-only check receipts. Locking clears plaintext but retains this encrypted draft. It is removed only after verified backups and matching active on-chain registration; pending, failed or abandoned setup retains it. This increases encrypted recovery-material exposure on the device until completion.
- Browser storage is not a backup. Uninstalling, clearing a profile, or losing a device can destroy keys. Verify encrypted backups before migration.
- PQC Signer stores new temporary recovery keys only in worker memory. It encrypts seed backups (v7) and expanded native ML signing backups (v9) by default with PBKDF2-SHA256-600000 and AES-GCM. Downloads require fresh authentication. Explicit plaintext downloads (v5, v6 or v8) grant access to the private key and require one additional confirmation per file.
- Older v2 and v4 encrypted files require their original passwords. Version 4 authenticates the paired public-key fingerprint. Two unregistered v2 files require manual fingerprint confirmation. Never enter a classical-wallet mnemonic into PQC Signer.
- Keplr holds classical private keys. PQC protection does not automatically revoke existing Authz/Feegrant grants and does not replace recovery of a lost classical account.
- The extension bridge is an integration-testing channel, not a general dApp provider. It has no product-level site authorization flow and must not be expanded to arbitrary sites or networks.
- Remote state comes from fixed HTTPS endpoints with version and network consistency checks, not cryptographic light-client proofs.

## Contributions and reporting

Never commit user keys, mnemonics, wallet backups (even encrypted), passwords, browser storage, real diagnostic exports, or local environment configuration. Tests must use synthetic keys; fixtures contain only public keys, signatures, and transaction data.

Report key exposure or exploit details through existing private DoraFactory maintainer channels. Do not disclose real credentials publicly. This repository has not designated a dedicated reporting email or promised a response time.
