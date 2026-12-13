# Signer flow follow-up - source version 0.1.39

Date: 2026-11-17. Repository: DoraFactory/pqcauth-client. Branch: feat/local-pqcauth-integration.

## Scope and verification boundary

The user requested completing the flow fixes and pushing the accumulated local update. This update includes the earlier local UI, password-policy, backup, language, toolbar-context and recovery-isolation changes, plus the follow-up below. Earlier reports and screenshots describe their own revisions and synthetic environments; they do not establish acceptance of 0.1.39.

Per the user's explicit instruction, no tests, builds, preview servers, browser simulations, wallet operations or transactions were run for this follow-up. Review was source inspection and Git diff review only. The installed extension distribution and any Explorer bundle that embeds the SDK have NOT been rebuilt. Publishing source is not a deployed or audited release.

## Flow changes

1. New accounts choose create or import before being asked for a device password. Creating requires device setup/unlock and a deliberate creation action. Importing an existing signing backup verifies its original password first, then saves the same signing key under the device keyring. Registered accounts must match the chain; unregistered accounts still require the recovery backup before connection/registration. A change in registration state between verification and saving requires verification again.
2. Connection onboarding uses a five-minute inactivity deadline with a thirty-minute absolute ceiling. Trusted user interaction in the approval window can renew the connection deadline; background polling and website messages cannot. Signing requests keep a fixed five-minute deadline. The SDK connection wait ceiling matches the new onboarding limit. Existing bundled SDK consumers must be rebuilt together with the signer before exercising the longer flow.
3. Approval UI shows remaining time, an explicit keep-working action for connection setup, and expanded explanation near expiry. Manual cancellation/locking warns before discarding unfinished backup/restore data. Closing the native window, browser shutdown or service-worker termination can still discard temporary material; recovery private keys are intentionally not persisted.
4. Password changes are rejected while an approval is open, including the race where a new request arrives during a password change. Settings show a return-to-request action. Session epoch changes invalidate the pending restore UI as well as worker memory.
5. Incomplete accounts have a continue-setup action. It focuses the matching open request, or shows account-specific instructions to resume through Explorer and Keplr. The extension does not impersonate a website connection or choose a Keplr account silently.
6. Background metadata changes preserve unrelated password/name edits and backup-panel state. Changing the selected account, changing its key material, navigating between screens or locking still invalidates sensitive local UI state.
7. Password-change settings link to per-account signing-backup export. Export now offers file selection and original-password verification without importing or persisting recovery material. Existing downloaded files never change automatically; separately stored recovery backups continue to need their original passwords.
8. Unlock/missing-keyring pages include recovery guidance without deleting or replacing current storage. Forgotten-password recovery requires a usable encrypted backup and its password; the suggested separate browser profile preserves the original profile.
9. Explorer navigation uses one allowlisted release configuration and navigates an existing tab to the exact PQCAuth route. This remains a local-testnet release: the configured URL is still 127.0.0.1:5173. A public release must deliberately configure the public URL and align origin/manifest permissions; arbitrary stored URLs are not trusted.
10. New controls and messages have English and Chinese text using the shared language setting.

## Source review coverage

| Scenario | Intended branch |
|---|---|
| No local key, no registration | Choose create/import; no automatic generation |
| Existing signer, new account | Reuse device password; preserve other accounts |
| Registered with local key | Reuse matching key; reject mismatched local/chain keys |
| Registered without local key | Verify signing backup, protect locally, connect |
| Unregistered with existing backup | Verify signing backup, protect locally, import recovery backup, connect |
| Legacy account | Migrate encryption with old password; verify/remove legacy recovery record |
| New backups | Signing download/check, recovery download/check; no completion from download alone |
| Interrupted recovery | Resume with saved recovery file; guarded explicit restart only for eligible unfinished accounts |
| Password change | No active request; root rewrap; old portable files retain old password |
| Post-change backup | Export signing backup, select saved file, verify password/key binding |
| Missing keyring/forgotten password | Preserve storage; show recovery guidance; no replacement keys |
| Multiple windows | Shared language; scoped metadata refresh; active-request navigation |
| Expiry/cancel/lock | Clear ephemeral secrets, reject pending work, explain next steps |
| Sign review | Fixed deadline; explicit approval; chain/fee/account checks remain in engine |

## Remaining acceptance work (not executed)

- Update/review regression fixtures for the new create/import choice, renewal protocol, export verification and cross-window guards, then run the suite when authorized.
- Rebuild signer and every consumer embedding signer-client.js; reload the extension and Explorer together. Old distributions still implement the previous timeout and UI.
- Validate actual installed Chrome/Keplr flows, including a file dialog left open, service-worker suspension, timeout boundaries, account changes and concurrent windows.
- Confirm public deployment URL/origin permissions before any public-release claim. This commit does not configure mainnet or publish a browser-store release.
