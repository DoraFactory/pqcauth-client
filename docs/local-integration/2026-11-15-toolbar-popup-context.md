# Toolbar popup context validation (signer 0.1.29)

Status: local fix; no user storage or credentials changed, no GitHub push.

## Finding

The reported toolbar home screen displayed `Untrusted signer page`, while Explorer account connection succeeded. The worker required `sender.documentId` for every internal keyring request. Chromium populates message source frame metadata only when tab information is available (apart from its component-webview exception). A toolbar popup can therefore send its extension ID, URL and origin without tab/document metadata, unlike the separate tab-backed approval window.

Evidence: [Chromium message service](https://github.com/chromium/chromium/blob/main/extensions/browser/api/messaging/message_service.cc), `source_tab` / `source_frame` handling; [runtime MessageSender documentation](https://developer.chrome.com/docs/extensions/reference/api/runtime#type-MessageSender); [Chromium popup context test](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/extensions/api/runtime/runtime_interactive_apitest.cc).

## Change and boundaries

For missing-document-ID messages, accept only the exact extension toolbar `popup.html`, the matching browser-supplied extension ID and origin, no sender tab and no child frame. Verify a single currently live `POPUP` context with the same URL/origin, a document ID, top-level frame and no hosting tab. This fallback is not available to manager or approval pages. When a sender document ID exists, it must match the live context exactly; stale or empty IDs do not fall back. All approval request, account, tab/window and expiration checks remain in place, and a toolbar popup cannot create or approve a transaction.

The worker fixture previously modeled every extension view as a tab with a document ID and ignored getContexts filters. It now respects those filters and separately models toolbar metadata. No real user keyring was read or modified by the tests.

## Validation plan and results

- Reproduce the missing-document toolbar request against the old worker: 12 tests passed, 1 failed with the expected rejected status.
- Apply the fix: 13 worker tests passed, including toolbar status/unlock, close rejection, external origin/extension rejection, iframe/tab/side-panel rejection, stale identity rejection and refusal to use the toolbar as a transaction approval window.
- Run the complete repository check and rebuild 0.1.29, including a toolbar request with document metadata for forward compatibility.
- The user's installed extension still requires reloading; synthetic worker regression is not a claim of live Chrome acceptance or an on-chain transaction.

Final result: `npm run check` passed: language and type checks, all builds, 244 tests (83 signer tests), Go/JavaScript protocol vectors and packaged artifact checks. `git diff --check` passed. The unpacked build is at apps/signer/dist, manifest version 0.1.29. No installed Chrome extension was reloaded automatically.
