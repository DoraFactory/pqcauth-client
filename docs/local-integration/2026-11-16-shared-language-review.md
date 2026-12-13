# Shared signer language and flow follow-up

Scope: all current signer pages and their existing states, following the 21-item flow review. Local only; preserve account keys, password policy and transaction approval boundaries. Build target: 0.1.33.

## Validation plan

- Use one header language switch in popup, manager and approval pages, including locked/error/setup states.
- Store only `ui:language` in extension local storage; synchronize already-open windows and new windows. Preserve the old UI preference as a fallback, not a separate authority.
- Test late reads, concurrent updates, invalid values, read/write failures, closing windows and listener cleanup.
- Confirm language changes retain the account, current step, selected backup, unsaved account name, expanded panels and prepared transaction bytes. Clear transient password inputs without modifying stored keys.
- Check all static signer labels, direct dynamic UI messages and owned worker/keyring errors for catalog coverage. Preserve protocol values and unknown node errors verbatim.
- Recheck the full flow suite, packaged artifacts, Explorer handoff regressions, and current UI in a browser. Separate synthetic browser evidence from installed Chrome/Keplr/chain evidence.

## Findings and fixes

1. Page-local initialization did not subscribe to preference changes in other open pages. Added an extension-wide preference adapter and change listener, with protection against stale initial reads.
2. The language control moved from the header to Settings after unlock. Every entry now retains a single header switch; Settings explains its global scope.
3. Account language rerender discarded status/drafts and closed the backup panel. It now preserves navigation, name draft, selected account and panel state while clearing transient passwords.
4. Keyring errors and review fingerprints were rendered once. They now retranslate when language changes; transaction data and hashes stay unchanged.
5. Coverage checks found missing labels and owned error translations. Added those translations and a regression check to prevent recurrence.

## Execution record

- First focused run: 21 passed, 1 failed. Coverage found two missing translations (`Close` and the transaction review instruction). Fixed the catalog.
- Expanded coverage then found three additional backup/account errors. Fixed the catalog. Worker/keyring error coverage is now included.
- Focused state suite after fixes: **53/53 passed**. [Log](evidence/2026-11-16-shared-language/focused.log).
- Full `npm run check`: **263/263 passed**, including all workspace builds, type/language checks, Go/JS byte/signature vectors and packaged-artifact boundaries. [Log](evidence/2026-11-16-shared-language/check-full.log).
- Final accessible-label and storage-error copy changes: language/presentation tests **12/12 passed**, language source check passed (149 files), signer build succeeded, packaged-artifact check passed.
- Explorer detection/connection/progress regressions: **12/12 passed**; no Explorer code edits. [Log](evidence/2026-11-16-shared-language/explorer.log).
- `git diff --check`: passed. Build manifest **0.1.33**; local build directory `/Users/bun/DoraFactory/pqcauth-client/apps/signer/dist`.

## Page and state coverage

The [21-item flow review](2026-11-16-signer-flow-review.md) records each existing page, defects fixed, tests and evidence. This follow-up rechecks the entire suite and adds the following language coverage:

| Surface | Browser result and regression coverage |
| --- | --- |
| Home, accounts/search, details, manager entry | One header switch; three open pages synchronize in both directions. Unsaved alias and expanded export panel survive a change. User-authored account names remain unchanged. |
| Add account, connections, settings | Chinese instructions/buttons; header remains available; changing language leaves the settings password panel open. |
| Setup, locked, empty, saved-key read failure, account-list failure, missing keyring | Chinese headings, errors and retry controls. Exactly two visible header language choices; no horizontal overflow at 360px. |
| New account, registered restore, legacy conversion, loading, network failure, expired request | Locale persists across navigation; translated actions and owned errors; 360px layout checked. Expired request has Close and no approval. |
| Signing and recovery backup steps 1–4 | Download leads to verification. Selected filename and step remain after another window changes language. Synthetic files and a disposable fixture password completed both verification steps and reached connection confirmation. |
| Connection confirmation | Localized public-information permission summary, fixed primary action and header switch at 360px. No connection approved in browser. |
| Transaction review | Validator, amount, fee, memo and fingerprints displayed in both languages. Hashes stayed identical in browser; automated test checks prepared plan bytes and that no approval RPC occurs. |
| Preference failures and races | Late initial read cannot override a newer event; unrelated/invalid changes ignored; failed read/write has retryable localized feedback; closed-window listener removed. |

Language changes clear transient password fields. They do not modify encrypted keys, account selection, backup progress, draft aliases, transaction data, protocol identifiers or memos. English/Chinese is an extension-wide preference; the Explorer website keeps its own website language setting. Unknown upstream node messages are retained verbatim rather than mistranslated.

## Evidence boundaries

Browser evidence renders the actual UI source with a synthetic Chrome-storage/worker/chain adapter. Three simultaneously open pages share the same synthetic storage preference, allowing real UI event synchronization to be observed. This is not proof of an installed Chrome extension's storage transport.

The backup walkthrough uses files marked `synthetic-no-key` and a disposable fixture password. It verifies UI transitions through both backup checks, not real decryption or download-to-disk completion. Automated keyring/backup tests separately exercise actual encrypted fixtures. Browser setup, unlock, password change, connection approval and signing remain disabled in the adapter.

Actual Chrome extension reload was previously blocked by automatic browser review of the extension-management surface; this review did not bypass it. The installed Chrome/Keplr authorization path and final chain receipt remain **unverified integration gates**. No real keys, user passwords, website permissions or chain state were changed. No GitHub push.

## Selected visual evidence

![Shared header language on wallet home](evidence/2026-11-16-shared-language/language-home-zh.jpg)

![Connection review in the same language](evidence/2026-11-16-shared-language/language-connect-zh.jpg)

![Backup wizard reaches recovery download](evidence/2026-11-16-shared-language/language-backup-step3.jpg)

![Both synthetic backup checks completed](evidence/2026-11-16-shared-language/language-backup-complete-zh.jpg)

![Settings retains one shared language entry](evidence/2026-11-16-shared-language/language-settings-zh.jpg)
