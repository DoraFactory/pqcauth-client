# Source and migration record

Date: 2026-11-06.

Source repository: [DoraFactory/doravota](https://github.com/DoraFactory/doravota). The checkout HEAD at migration was `a291420502485931e5e4662e65e4d4fda9892b01`. The source clients were local untracked directories, `tools/pqcauth-web-signer` and `tools/pqcauth-extension`; **these files must not be claimed to exist in that commit**. SHA-256 hashes below identify the input snapshot.

The target protocol is Dora Vota v1.1.0. Application configuration pins node commit `7cd976b85de27f43fc06cc434299567f30ef23ca`. Protocol encoding follows that version's `x/pqcauth/types/signing.go`, `canonical_tx.go`, and ML-DSA verification convention. Both source and destination repositories use Apache-2.0.

## Migration map

| Original content | Current location |
| --- | --- |
| Web `pqc.js`, extension `src/protocol.js` | `packages/core/src/protocol.js`; preserves the extension's timeout-height parameter, whose zero default encodes identically to the original web implementation |
| Web `client-core.js` | Split into core byte/backup modules and keyless SDK transaction utilities; the page retains a thin re-export |
| Duplicated extension PBKDF2/AES-GCM decryption | Shared core backup module; independent role and on-chain public-key checks remain |
| Web UI, restricted server, and flow tests | `apps/playground`, built into dist before serving; source files are no longer served |
| Extension source, temporary bridge, and tests | `apps/extension`, independently built into dist |
| Two copies of public Go vectors | Consolidated in `fixtures/go-v1.1.0` |
| Backup CLI and tests | `tools/backup-cli` |

Not migrated: old `index.html`, Python helper, setup and gas-comparison tools, node_modules, built bundles, real backups, browser profiles, personal diagnostics, chain data, or CLI binaries. The old IMPLEMENTATION-PLAN was not copied as a current plan; architecture.md and README define the current scope.

Only copies were organized in the new repository. Prototypes in the chain repository, running services, user changes, and installed extensions were left untouched. Loading from a new path may change the extension ID; the same web origin reuses storage, while another port isolates it. Migrate keys only through user-initiated encrypted backup export/import.

## Source fingerprints

Paths are relative to `tools/` in the source repository.

| File | SHA-256 |
| --- | --- |
| `pqcauth-web-signer/pqc.js` | `5d74c5ebe63723c9d9d93b849b9b68cf5ca72490aa10cc04236d979af8355b9f` |
| `pqcauth-web-signer/client-core.js` | `377efe4bdf12b8c31e960b5474a8e1b09ec1b7801c07af8ad71f5aaa24698894` |
| `pqcauth-web-signer/browser-app.js` | `78b3f802126e66fcbed2eedae21da1cc67e89917f9cc16ec38fdbd80aedc49f2` |
| `pqcauth-web-signer/testnet-server.mjs` | `bbcf2d74bd46e3a7df3a0ad7cd9f6b581458250fe7ac91c54044c51234b72665` |
| `pqcauth-extension/src/protocol.js` | `608dc40743bb755959b68bdf271c0ebd356ad537cc19e1e3b9c151431c29aa0d` |
| `pqcauth-extension/src/core.js` | `f9033e0280169a57143f6cba7bd5310521579954e31dd667e8e73eba0aa7082a` |
| `pqcauth-extension/src/app.js` | `69c70fc9ca52675af49928f648e260e22063bb23e11ff92c3d0215ef7603b87a` |
| `pqcauth-extension/manifest.json` | `4b0284392efafd45b33e2df7d4fff2b2f0186d95ab6af97e95f62b4b1c5e375a` |
