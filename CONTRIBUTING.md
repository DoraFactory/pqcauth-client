# Contributing

## Repository language

Use English for repository-authored source content: documentation, UI labels, error messages, comments, test descriptions, commit messages, pull requests, and release notes. Keep command names, paths, and terminology consistent across the application and its documentation.

The playground also supports Simplified Chinese. Put translations only in `apps/playground/locales/zh-CN.json`, using the original English UI text as keys. This catalog is the sole language-check exception. Translate presentation only; wallet/node diagnostics may remain verbatim.

Run `npm run check` before submitting changes. Its language check scans tracked and non-ignored untracked UTF-8 text files for Han characters and CJK punctuation. This catches accidental Chinese text, but is not a general language detector; English wording still requires review. Generated bundles and dependencies are excluded by Git ignore rules.

Do not translate signed protocol data or historical test vectors merely to satisfy a language check. Preserve their bytes and discuss any necessary fixture exception explicitly. Never change signing domains, protobuf fields, storage keys, or backup formats as part of a wording update.

## Validation and safety

```sh
npm ci --ignore-scripts
npm run check
```

Checks use synthetic keys and public fixtures. They do not connect to real wallets or broadcast transactions. Record real-browser and on-chain acceptance separately; simulated wallet tests are not substitutes.

Follow [SECURITY.md](SECURITY.md). Do not commit secrets, encrypted user backups, personal diagnostics, browser profiles, or build outputs.
