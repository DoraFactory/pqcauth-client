"""Package the checked Chrome Web Store build without changing its contents."""
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
source = root / "apps/signer/dist-store"
output = root / "artifacts/store"
manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
if "key" in manifest or manifest["background"]["service_worker"] != "worker.js":
    raise ValueError("Expected the Chrome Web Store manifest")
if not (source / "worker.js").is_file():
    raise ValueError("Missing signer worker")

output.mkdir(parents=True, exist_ok=True)
candidate = output / "pqc-signer-store.zip"
with ZipFile(candidate, "w") as archive:
    for path in sorted(source.rglob("*")):
        if path.is_symlink() or path.name.startswith("."):
            raise ValueError(f"Unexpected store asset: {path}")
        if path.is_file():
            # Use a fixed timestamp and permissions so repeated builds compare directly.
            entry = ZipInfo(path.relative_to(source).as_posix())
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)

digest = sha256(candidate.read_bytes()).hexdigest()
(output / "SHA256SUMS").write_text(f"{digest}  {candidate.name}\n", encoding="ascii")
print(f"Store candidate {manifest['version']}  SHA-256 {digest}")
