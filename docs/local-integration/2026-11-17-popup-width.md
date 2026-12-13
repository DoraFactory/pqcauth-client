# Toolbar popup sizing regression

Local version 0.1.36. No key storage, password policy or transaction behavior changed. No GitHub push.

User reported a narrow toolbar popup, wrapped brand/language controls and a clipped setup action after loading 0.1.35.

Cause: the previous `.signer-wallet { max-width:100vw }` limited the intended 360px body to a narrow initial viewport. The toolbar document did not establish an intrinsic minimum width. A simulated 240px viewport reproduced the wrapped heading and Chinese language control.

Fix: popup.html marks its root as a toolbar document; explicit 360px width/min-width and 600px height establish popup dimensions independently of the initial viewport. Remove the viewport cap, keep header/brand/language controls from shrinking, and retain the scrollable main region. Approval-window sizing is unchanged.

Validation: in the same narrow simulated viewport, root/body now remain 360px. At 360×600, the English setup submit button is fully visible at y=505–549, header height is 62, and main scrollWidth is 360 (no horizontal overflow). Chinese setup, saved-key unlock and saved-account home were visually inspected; screenshots are in the evidence folder. Existing keyring UI/account UI/language tests: 29/29 passed. Build, language, artifact and whitespace checks passed.

Evidence: `evidence/2026-11-17-popup-width/` contains setup-en.jpg, setup-zh.jpg, locked-zh.jpg, home-zh.jpg and check logs. Browser checks use the real source UI with synthetic storage/Chrome adapters, not the installed Chrome popup. The installed popup was not reloaded or verified in this run.

Separate status issue: the screenshot shows first-time setup. Code inspection and existing tests confirm read failure uses an error view and existing keyring state uses unlock. The actual user's Chrome extension storage/profile was not inspected, so no claim of storage loss or wrong profile is made. No storage was deleted or replaced.
