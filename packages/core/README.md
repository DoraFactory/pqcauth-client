# @dorafactory/pqcauth-core

Experimental, unpublished ESM JavaScript workspace.

- `/protocol`: v1.1.0 fixed-message and signing-document encoders; signing helpers take an explicit ML-DSA implementation. Not a general protobuf decoder; do not use it for arbitrary unparsed messages.
- `/bytes`: encoding, hashing, and compatibility with existing v2 storage keys.
- `/backup`: v2 PBKDF2/AES-GCM key backups and session-guarded storage helpers. Only signers or prototype key-holding interfaces should use this module; the transaction SDK does not depend on it.

No network or global browser-storage access. `saveNewSeed` uses explicitly supplied storage and session objects. Use integer decimal strings or bigint for protocol amounts and sequences to avoid Number precision loss.

Run `npm run check:vectors` from the repository root to check the existing public Go v1.1.0 signature vectors. Compatibility with every Cosmos message, wallet, PQC algorithm, or chain version is not claimed.
