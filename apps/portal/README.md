# Key-free integration portal

Development harness for the future Explorer PQCAuth route. Not a separate public product or another vault.

Build all workspaces from the repository root, start the existing local service with `npm start`, and open http://127.0.0.1:8787/signer/ . Install `apps/signer/dist-local` in Chrome first. Existing root `/` remains the old web-custody laboratory.

The portal uses the typed provider interface to request restricted intents. It verifies PQC proofs, reconstructed transaction bytes, Keplr's exact SignDoc and classical signature. It checks state again before the single broadcast and persists pending metadata before sending. Closing a result dialog does not cancel an already submitted transaction. Refresh queries a pending hash; it never automatically resubmits.

The account button remains in the header. Preparing, plugin review, Keplr confirmation, submission and result use a central dialog. English and Simplified Chinese share the repository locale catalog.

Only public metadata is stored here. All key creation, import, backup download, password entry and private signing occur inside the extension. The portal code does not import backup encryption/decryption.

Explorer adoption should reuse its wallet connection and account-change events rather than maintain another wallet connection. See [the integration sequence](../../docs/architecture.md#explorer-rollout).
