# Recover a lost signing key on Dora Vota testnet (dorad v1.1.1)

If you have the signing backup, import it directly. For a lost signing key, you need its registered recovery backup and access to the original Keplr account for classical signing. Keep the recovery private key on the offline device.

1. Online, query the account and parameters at one height. Replace OWNER and RPC with the account address and testnet RPC. Record next_key_id (NEXT_ID), policy.recovery_key_id (RECOVERY_ID), policy.policy_version (VERSION), params.network_id (NETWORK_ID) and params.recovery_delay_blocks. Wait for any pending change to finish.

       curl -fsS "RPC/status" | jq -er '.result.sync_info.latest_block_height'
       dorad query pqcauth account OWNER --node RPC --height HEIGHT -o json
       dorad query pqcauth params --node RPC --height HEIGHT -o json

Use the height printed by the first command for both HEIGHT placeholders.

2. Offline, from the client repository, generate a new signing backup and write down its full SHA-256 public key fingerprint. Use the original backup password only if the recovery file is encrypted. Transfer only the public proof JSON to the online machine.

       node tools/backup-cli/backup-cli.mjs create-signing-backup OWNER new-signing.json
       node tools/backup-cli/backup-cli.mjs new-signing.json new-signing.key
       node tools/backup-cli/backup-cli.mjs recovery.json recovery.key
       dorad tx pqcauth create-key-proof new-signing.key OWNER NEXT_ID signing recover-signing --legacy-key-file --chain-id vota-testnet --network-id-base64 NETWORK_ID --policy-version VERSION > new-key-proof.json

3. Online, replace OWNER_KEY with the classic account key name and GAS_PRICE with the testnet gas price including the peaka denomination. Prepare the bundle and take it to the offline device.

       dorad tx pqcauth recover-key RECOVERY_ID NEXT_ID "$(jq -er .public_key_base64 new-key-proof.json)" "$(jq -er .proof_base64 new-key-proof.json)" --recovery-sign-bundle-output prepared.json --from OWNER_KEY --chain-id vota-testnet --node RPC --keyring-backend file --gas auto --gas-adjustment 1.5 --gas-prices GAS_PRICE

Use the keyring backend that holds OWNER_KEY. When dorad cannot check key independence locally, verify that the new PQC key was generated independently and add --acknowledge-independent-factors to recover-key. Broadcasting requires a classical signer with DIRECT support. A watch-only entry by itself cannot sign.

4. Offline, enter the trusted 64-character fingerprint recorded in step 2. Check the owner, replacement key and fee before signing. Return only signed.json to the online device.

       dorad tx pqcauth sign-recovery-bundle prepared.json recovery.key signed.json --legacy-key-file --expect-new-signing-key-sha256 TRUSTED_SHA256

5. Online, authorize with the classic account. Confirm inclusion and a successful transaction result. Query the account for pending_effective_height. The old signing key stays active during the recovery delay.

       dorad tx pqcauth broadcast-recovery-bundle signed.json --from OWNER_KEY --chain-id vota-testnet --node RPC --keyring-backend file
       dorad query tx TX_HASH --node RPC -o json
       dorad query pqcauth account OWNER --node RPC -o json

6. At or after the effective height, query again. When the pending height is zero and active_signing_key.public_key matches the public key from step 2, connect the same Keplr account in Explorer and import new-signing.json. Confirm the fingerprint in PQC Signer.
