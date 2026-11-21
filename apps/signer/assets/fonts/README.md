# Keplr-aligned offline typography

Verified on 2026-11-11 against the official Keplr Firefox release 0.13.49, linked from https://www.keplr.app/get to https://addons.mozilla.org/en-US/firefox/addon/keplr/.

The public release's `138.bundle.js` registers Inter and NotoSansSC in weights 400, 500, 600 and 700. `325.bundle.js` specifies `Inter, sans-serif` for the default UI and `Inter, NotoSansSC, sans-serif` for Simplified Chinese. These replace the older Nunito Sans reference entirely. Some specialized Keplr screens also reference Haffer; that font is not copied or used here. This does not establish the font in a newer Chrome release.

The eight included font files are byte-for-byte extracted from that public package, checked against the archive entry sizes and CRCs. Downloaded byte ranges are used only to inspect the package, never to install or execute it. `provenance.json` records their archive paths and SHA-256 hashes. The archive misspells the Chinese filenames as NatoSansSC; local filenames correct the spelling. Font family remains NotoSansSC.

Inter and Noto Sans SC are redistributed under SIL Open Font License 1.1; see Inter-OFL.txt and NotoSansSC-OFL.txt. License sources:
- https://github.com/rsms/inter/blob/master/LICENSE.txt
- https://github.com/google/fonts/blob/main/ofl/notosanssc/OFL.txt

All fonts load locally under the extension's existing self-only content policy. No remote fonts, permissions, wallet data or network requests are added. The UI uses this font stack for titles, body copy, buttons, fields, addresses and review text. The Dora Factory wordmark remains a brand image.

The account backup and connected-websites screens use two additional local faces.
The Latin face is the Nunito variable Latin WOFF2 from `@fontsource-variable/nunito@5.3.0` (Nunito-Latin-OFL.txt).
The Chinese face is a renamed subset of 975Maru SC Bold from `cn-fontsource-975-maru-sc-bold@1.0.1` (SignerRoundedSC-OFL.txt).
It contains the non-Latin glyphs in the localized labels and messages for these views. Other characters fall back to the signer’s normal fonts.
