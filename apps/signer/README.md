# Dora PQC Signer

Experimental Chrome MV3 second-factor signer for the pinned Dora Vota long-term testnet. This is separate from `apps/extension` (Dora PQC Auth Lab).

## Public testnet Explorer

From the repository root run `npm run build:testnet -w @dorafactory/pqcauth-signer`. In Chrome, load `apps/signer/dist` (also built at `apps/signer/dist-testnet` for existing installations) as an unpacked extension. Open <https://vota-testnet-explorer.dorafactory.org/doravotatestnet/pqcauth>. The public build accepts requests only from this HTTPS origin. Explorer must serve its PQCAuth integration with the matching signer ID. Both unpacked builds use the same ID; use separate Chrome profiles when comparing them.

## Chrome Web Store draft package

Run `npm run build:store -w @dorafactory/pqcauth-signer` and zip the contents of `apps/signer/dist-store` with manifest.json at the archive root. This build uses the public testnet origin and omits the unpacked identity key. Create a store draft to obtain its ID, then set STORE_SIGNER_ID in packages/sdk/src/public-testnet-site.js. Build and run npm run check. Update the SDK in the testnet Explorer and deploy it. Run npm run check:store-release -- STORE_ITEM_ID EXPLORER_CHECKOUT before making the item public. The check compares the SDK in the live deployment with the candidate and checks its actual message target. Local development continues to use the unpacked ID. Public Explorer uses a single configured identity.

When migrating from an unpacked installation, keep the original profile and extension until the signing backup restores in the store installation and its address and fingerprints match. Keep the recovery backup from setup. The Explorer host permission allows the signer to verify the requesting tab and reuse the Explorer tab without requesting access to every tab.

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

New accounts download two plaintext JSON files, one signing key and one recovery key. Each file contains a Base64-encoded 32-byte ML-DSA-65 private seed. Anyone holding the file can use that key. Select each downloaded file to verify it before registration. The extension encrypts the signing seed in local storage. The temporary recovery seed is discarded after verification or when its worker session ends, so save the recovery file before locking or closing the signer.

On a new device, select the signing file and set or unlock the device password to save the key locally. An unregistered account also needs its matching recovery file. Previously exported v2 and v4 encrypted files still require their original passwords. Changing the signer password affects only local access. For a registered account, choose **Settings → Rotate signing key in Explorer ↗**, select the same account in Keplr and choose **Rotate signing key** in Explorer. Save and verify the replacement signing file before sharing its proof, reviewing the fee and approving in both wallets. A cancelled request keeps the same encrypted draft. The signer switches keys after verifying the active public key on chain. Use **Check signing key activation** in Settings to check manually. For a lost signing key use the [offline recovery guide](../../docs/offline-signing-key-recovery.md).

## Boundary

This signer queries the testnet to check state and estimate fees. It is not fully offline. Passwords are entered only in extension-owned pages. Encryption, decryption and signing run in the service worker; the trusted extension page handles a portable private seed during an explicit backup download or import. The web page receives public keys, proofs and transaction bytes, never password/seed/backup records. Request closure, navigation, rejection, expiration or worker restart prevents an outstanding approval from being reused. Each request expires after five minutes.

The fixed self-transfer is for testing only. Explorer supplies transfer, staking and signing-key rotation requests. Emergency recovery is available through the offline CLI. Keplr may still label custom module messages as Custom; the extension provides an independent readable review, while the same account, fee and fixed memo remain visible in Keplr.

Run tests before distribution. Real installation, Keplr interaction, on-chain execution and backup restoration are separate acceptance gates from mocked tests. See [phase-two evidence](../../docs/phase2-signer.md).

## Multi-account review snapshot (0.1.22)

Set one signer password, then explicitly convert existing saved accounts using their old passwords. Newly created/imported accounts use the shared signer password. Unlocking never approves a transaction automatically. Account selection in the manager is a viewing preference; the request owner determines signing authority. See [review guide](../../docs/review-signer-0.1.22.md) for code locations, tests and remaining acceptance gates.
