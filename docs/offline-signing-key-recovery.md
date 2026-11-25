# Replace a lost signing key on Dora Vota testnet

If you still have the signing JSON, restore it directly in PQC Signer. Use the steps below when the signing key is lost, the registered recovery key is available, and you can still authorize transactions for the original classic account.

1. On an offline device with the client dependencies installed, create the replacement signing backup for your own dora address. Run from the pqcauth-client repository. The first command prints the replacement public key. Both output files contain private material.

       node tools/backup-cli/backup-cli.mjs create-signing-backup OWNER new-signing.json
       node tools/backup-cli/backup-cli.mjs new-signing.json new-signing.key

2. Keep the JSON for the browser. Use the binary signing key with dorad to create the new signing-key proof for the recover-signing purpose. Convert the registered recovery backup on the offline device if it is in signer JSON format.

       node tools/backup-cli/backup-cli.mjs recovery.json recovery.key
       dorad tx pqcauth create-key-proof new-signing.key OWNER NEXT_ID signing recover-signing --chain-id vota-testnet --network-id-base64 NETWORK_ID --policy-version VERSION

   These examples use the raw-file CLI of the signer-pinned chain revision. For named-key versions of dorad, consult the subcommand help for key import or legacy-file flags.

3. On the online device, use the matching chain version and the owner's classic account to prepare a transaction-bound recovery bundle. Use the current recovery key ID, next signing key ID, new public key and proof. Check the network, owner, sequence and expected policy version.

       dorad tx pqcauth recover-key --help

   Select --recovery-sign-bundle-output prepared.json. Transfer the public bundle to the offline device. Verify its account, replacement key, fee and validity before signing.

       dorad tx pqcauth sign-recovery-bundle prepared.json recovery.key signed.json

4. Return the signed bundle to the online device. Use the original classic account to authorize and submit it with broadcast-recovery-bundle. Check the receipt and the effective on-chain signing public key.

5. In Explorer, connect the same Keplr account and choose Connect PQC Signer. Select new-signing.json. Compare the registered and local fingerprints and confirm replacement inside the signer. The signer accepts its portable JSON backup format. A standalone 4032-byte dorad private key cannot be converted back to the original 32-byte seed by this tool.
