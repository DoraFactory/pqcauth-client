# Recover a signing key on Dora Vota testnet

If you still have the signing backup, import it directly. Otherwise use a trusted offline machine for both PQC keys and an online machine with the original classical account. Never send a private key or password to a website. Use a dorad build with pqc-key and SLH support.

1. Online, replace RPC and OWNER. Use one committed HEIGHT for both queries. Check the chain and owner. Wait for any pending change to finish. Record NEXT_ID (next_key_id), VERSION (policy_version), RECOVERY_ID (recovery_key_id), NETWORK_ID (network_id), the recovery algorithm, trusted public key fingerprint and delay.

    curl -fsS "RPC/status" | jq -er '.result.sync_info.latest_block_height'
    dorad query pqcauth account OWNER --node RPC --height HEIGHT -o json
    dorad query pqcauth params --node RPC --height HEIGHT -o json
    dorad query pqcauth key OWNER RECOVERY_ID --node RPC --height HEIGHT -o json

2. Offline, use the registered recovery backup. For v7 use recovery.json directly. For a v5 or v6 plaintext backup, first run this conversion with the full SHA-256 fingerprint from your trusted recovery record. The original file stays readable.

    dorad tx pqcauth pqc-key restore old.json recovery.json OWNER recovery --expect-key-sha256 RECOVERY_SHA256 --chain-id vota-testnet --network-id-base64 NETWORK_ID

For legacy encrypted v2 or v4 files only, use the client backup tool offline instead. This legacy conversion loses any paired key fingerprint. Verify both public keys separately.

    node tools/backup-cli/backup-cli.mjs export-factor old.json recovery.json

3. Offline, verify the recovery key against the trusted record. Either ML-DSA-65 or SLH-DSA-SHA2-128s recovery can authorize either new signing algorithm. Use the same NEW_ALG for key generation and the online recover-key command. SLH requires chain activation. Generate an independent new key. Record its full public_key_sha256 as NEW_SHA256. Transfer only proof.json to the online machine.

    dorad tx pqcauth pqc-key show recovery.json
    dorad tx pqcauth pqc-key generate new.json OWNER signing --algorithm NEW_ALG --chain-id vota-testnet --network-id-base64 NETWORK_ID
    dorad tx pqcauth create-key-proof new.json OWNER NEXT_ID signing recover-signing --pqc-key-file --chain-id vota-testnet --network-id-base64 NETWORK_ID --policy-version VERSION > proof.json

4. Online, use the original DIRECT-capable classic key OWNER_KEY and its keyring backend. Set GAS_PRICE including peaka. Only add --acknowledge-independent-factors if prompted and you have verified independent key generation. Take prepared.json offline.

    dorad tx pqcauth recover-key RECOVERY_ID NEXT_ID "$(jq -er .public_key_base64 proof.json)" "$(jq -er .proof_base64 proof.json)" --new-algorithm NEW_ALG --recovery-sign-bundle-output prepared.json --from OWNER_KEY --chain-id vota-testnet --node RPC --keyring-backend file --gas auto --gas-adjustment 1.5 --gas-prices GAS_PRICE

5. Offline, use the independently recorded NEW_SHA256, never a value taken from the incoming bundle. Review the network, account, key IDs, algorithm, delay and fees before approving. Return only signed.json.

    dorad tx pqcauth sign-recovery-bundle prepared.json recovery.json signed.json --pqc-key-file --expect-new-signing-key-sha256 NEW_SHA256

6. Online, review and sign with the classical key. Confirm inclusion and code 0. If the result is unknown, check the hash before retrying. The old signing key remains active until pending_effective_height. A cancellation must be included before that height.

    dorad tx pqcauth broadcast-recovery-bundle signed.json --from OWNER_KEY --chain-id vota-testnet --node RPC --keyring-backend file
    dorad query tx TX_HASH --node RPC -o json
    dorad query pqcauth account OWNER --node RPC -o json

After activation, verify that there is no pending change and the active signing public key matches proof.json. Connect the same Keplr account and import new.json in PQC Signer using its export password. Keep recovery.json offline.
