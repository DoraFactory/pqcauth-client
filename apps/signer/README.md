# Dora PQC Signer

Experimental Chrome MV3 second-factor signer for the pinned Dora Vota long-term testnet. This is separate from `apps/extension` (Dora PQC Auth Lab).

## Load and test

From the repository root:

```sh
npm ci --ignore-scripts
npm run check
npm start
```

In Chrome, open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and select `apps/signer/dist`. The name is **Dora PQC Signer** and the unpacked ID is `nfnodjgmomnidinilhldbdfpkiobcoid`. The manifest contains only a public key to keep this developer ID stable; it is not a release-signing credential.

Open http://127.0.0.1:8787/signer/ . Connect Keplr, then select Connect PQC Signer. Key setup and backups take place in the extension's separate window. Approve the connection there before using registration or lifecycle actions. Each transaction opens a new extension review and then a Keplr confirmation. The toolbar opens a manager for encrypted backup export and revoking website access.

The extension accepts only the top-level `http://127.0.0.1:8787` origin. No bridge server on 8790 is needed. Other ports, localhost aliases and the deployed Explorer are not enabled yet. The public product direction is an Explorer PQCAuth tab; this local page is a development harness.

## Existing web-test users

Keep the original page and its browser data. Export your encrypted signing backup from that page yourself, then choose **I have a backup** in the new extension window. Enter its password only in the extension. The extension independently checks the registered public key. A registered account can connect using its signing backup; its recovery public key is fetched from the chain, and the recovery private key is not required for normal transactions.

For an unregistered setup, both backups must be imported/checked before registration. New setup stores both encrypted drafts atomically, so refreshing or closing before downloading the recovery file does not discard it. A download alone does not mark a backup checked. Existing keys are never silently overwritten. Different key rotations or password changes require a separate migration workflow and are not implemented here.

## Boundary

This signer queries the testnet to check state and estimate fees. It is not fully offline. Secrets stay within extension-owned pages; the service worker relays public intents/results. The web page receives public keys, proofs and transaction bytes, never password/seed/backup records. Request closure, navigation, rejection, expiration or worker restart prevents an outstanding approval from being reused. Each request expires after five minutes.

The fixed self-transfer is for testing only. No arbitrary recipient, staking, IBC, rotation or recovery UI is included. Keplr may still label custom module messages as Custom; the extension provides an independent readable review, while the same account, fee and fixed memo remain visible in Keplr.

Run tests before distribution. Real installation, Keplr interaction, on-chain execution and backup restoration are separate acceptance gates from mocked tests. See [phase-two evidence](../../docs/phase2-signer.md).
