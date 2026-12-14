# Dora PQC Signer

Experimental Chrome MV3 second-factor signer for the pinned Dora Vota long-term testnet. This is separate from `apps/extension` (Dora PQC Auth Lab).

## Public testnet Explorer

The public testnet Explorer addresses the Chrome Web Store signer only (`khkkagghdjgmoaipkdppppikhfpldipc`). The unpacked testnet and local builds use `nfnodjgmomnidinilhldbdfpkiobcoid`. Pair an unpacked build with a matching development Explorer. Use separate Chrome profiles when comparing builds. Never add an alternate signer ID as a fallback on the public site.

## Chrome Web Store draft package

The `v1.0.0-beta` tag freezes the testnet Signer. Chrome displays `1.0.0-beta` through `version_name`. Its numeric update version `0.99.0` follows `0.1.55` and leaves `1.0.0` available for stable builds. Keep numeric versions increasing for subsequent betas. This tag does not publish an extension.

For this beta, check that the store, unpacked and local manifests report the same version. Verify that the running worker advertises encrypted v7 and v9 exports, fresh authentication and cancellation during a pause. Protocol version 1 alone cannot identify these features. Check that the Explorer shows an update prompt for a build missing the required capabilities. Confirm a fresh password is required for encrypted and explicit plaintext downloads, and verify both languages before release.

Download the reviewed `pqc-signer-store-<sha>` CI artifact. Run `sha256sum --check SHA256SUMS` in the extracted directory and use the original `pqc-signer-store.zip` for submission. This build uses the public testnet origin and omits the unpacked identity key. Check the store item ID against STORE_SIGNER_ID in packages/sdk/src/public-testnet-site.js. Build and run npm run check. Update the SDK in the testnet Explorer and deploy it. Run `npm run check:store-release -- STORE_ITEM_ID EXPLORER_CHECKOUT EXPLORER_ARTIFACT` before making the item public. Use the extracted trusted Explorer CI build containing release.json as EXPLORER_ARTIFACT. The check compares the SDK in the live deployment with the candidate and checks its actual message target. Local development continues to use the unpacked ID. Public Explorer uses a single configured identity.

When migrating from an unpacked installation, keep the original profile and extension until the signing backup restores in the store installation and its address and fingerprints match. Keep the offline backup whose public key fingerprint matches the current on-chain recovery key. The Explorer host permission allows the signer to verify the requesting tab and reuse the Explorer tab without requesting access to every tab.

The SDK network configuration contains the testnet gas price and maximum gas per transaction. When network fees change, update the signer and Explorer SDK together. For a batch that exceeds the cap, submit smaller batches and review each estimated fee.

## Local development

From the repository root:

```sh
npm ci --ignore-scripts
npm run check
npm start
```

In Chrome, open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and select `apps/signer/dist-local`. The name is **Dora PQC Signer** and the unpacked ID is `nfnodjgmomnidinilhldbdfpkiobcoid`. The manifest contains only a public key to keep this developer ID stable; it is not a release-signing credential.

Open http://127.0.0.1:8787/signer/ . Connect Keplr, then select Connect PQC Signer. Key setup and backups take place in the extension's separate window. Approve the connection there before using registration or lifecycle actions. Each transaction opens a new extension review and then a Keplr confirmation. The toolbar opens a manager for private key file export and revoking website access.

The local build accepts the portal at `http://127.0.0.1:8787` and the development Explorer at `http://127.0.0.1:5173`.

## Existing web-test users

Keep the original page and its browser data. Export your encrypted signing backup from that page yourself, then choose **I have a backup** in the new extension window. Enter its password only in the extension. The extension independently checks the registered public key. A registered account can connect using its signing backup; its recovery public key is fetched from the chain, and the recovery private key is not required for normal transactions.

Every private key download requires the current signer password again. Downloads are encrypted by default. An unencrypted copy requires separate consent for that file. Keep the password used at export. New passwords must contain 15 to 128 characters and meet the on-screen requirements. If an older signer password no longer meets those requirements, change it in Settings before making an encrypted backup. Existing files still use the original password. Store signing and recovery files separately and move the recovery backup offline. The signer discards the temporary recovery key after verification or when the worker session ends. Explicit unencrypted downloads expose the key to anyone with the file.

The signer and dorad share v7 for encrypted ML and SLH seeds. The signer also reads older v2 and v4 encrypted files and plaintext v5 and v6 seeds. A native ML signing key has expanded private material and uses encrypted v9 or explicitly selected plaintext v8. These expanded backups require the registered ML public key in Signer. They cannot be treated as seed files.

On a new device, select the signing file and set or unlock the device password to save the key locally. An unregistered account also needs its matching recovery file. Previously exported v2 and v4 encrypted files still require their original passwords. Changing the signer password affects only local access. For a registered account, choose **Settings → Rotate signing key in Explorer ↗**, select the same account in Keplr and choose **Rotate signing key** in Explorer. Choose the saved replacement file, enter its export password if encrypted, and select **Verify backup**. Fee estimation sends public keys and zero-filled proof placeholders. The real proofs leave Signer only after approval. Review the fee before confirming in Keplr. A cancelled request keeps the same encrypted draft. The signer switches keys after verifying the active public key on chain. Use **Check signing key activation** in Settings to check manually. For a lost signing key use the [offline recovery guide](../../docs/offline-signing-key-recovery.md).

## Boundary

This signer queries the testnet to check state and estimate fees. It is not fully offline. Passwords are entered only in extension-owned pages. Encryption, decryption and signing run in the service worker; the trusted extension page handles a portable private seed during an explicit backup download or import. The web page receives public keys, proofs and transaction bytes, never password/seed/backup records. Request closure, navigation, rejection, expiration or worker restart prevents an outstanding approval from being reused. Manual lock cancels open approvals. The signer locks after five idle minutes. A signature request lasts at most five minutes. Connection setup can be extended in five-minute windows up to thirty minutes.

The fixed self-transfer is for testing only. Explorer supplies transfer, staking and signing-key rotation requests. Emergency recovery is available through the offline CLI. Keplr may still label custom module messages as Custom; the extension provides an independent readable review, while the same account, fee and fixed memo remain visible in Keplr.

Run tests before distribution. Real installation, Keplr interaction, on-chain execution and backup restoration are separate acceptance gates from mocked tests. See [phase-two evidence](../../docs/phase2-signer.md).

## Multi-account review snapshot (0.1.22)

Set one signer password, then explicitly convert existing saved accounts using their old passwords. Newly created/imported accounts use the shared signer password. Unlocking never approves a transaction automatically. Account selection in the manager is a viewing preference; the request owner determines signing authority. See [review guide](../../docs/review-signer-0.1.22.md) for code locations, tests and remaining acceptance gates.
