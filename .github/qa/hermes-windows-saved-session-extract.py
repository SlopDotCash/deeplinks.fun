import hashlib
import re
import json
from pathlib import Path, PurePosixPath
import shutil
import sys
import zipfile


archive = Path(sys.argv[1])
scratch = Path(sys.argv[2]).resolve()
payload = "app/resources/agent-payload/"
sections = {
    "hermes-agent/": "source",
    "venv/Lib/site-packages/": "site-packages",
}
proof = {"files": 0, "bytes": 0}
with zipfile.ZipFile(archive) as package:
    interpreters = [entry for entry in package.namelist() if re.fullmatch(
        re.escape(payload) + r"tools/python-[^/]+(?:win32|windows)-arm64/python[.]exe", entry)]
    if len(interpreters) != 1:
        raise ValueError("Expected one bundled Windows ARM64 interpreter")
    sections[interpreters[0][len(payload):].removesuffix("python.exe")] = "python"
    for entry in package.infolist():
        if not entry.filename.startswith(payload) or entry.is_dir():
            continue
        name = entry.filename[len(payload):]
        for prefix, folder in sections.items():
            if not name.startswith(prefix):
                continue
            paths = PurePosixPath(name[len(prefix):]).parts
            if not paths or any(part in (".", "..") or "\\" in part or ":" in part for part in paths):
                raise ValueError("Unsafe path in publisher archive")
            destination = scratch.joinpath(folder, *paths)
            if not destination.is_relative_to(scratch):
                raise ValueError("Unsafe prefix in publisher archive")
            extended_path = Path("\\\\?\\" + str(destination))
            extended_path.parent.mkdir(parents=True, exist_ok=True)
            with package.open(entry) as source, extended_path.open("xb") as target:
                shutil.copyfileobj(source, target)
            proof["files"] += 1
            proof["bytes"] += entry.file_size
            break

for key, name in {
    "pythonExecutableSha256": "python/python.exe",
    "sessionDbModuleSha256": "source/hermes_state.py",
}.items():
    proof[key] = hashlib.sha256((scratch / name).read_bytes()).hexdigest()
print(json.dumps(proof), flush=True)
