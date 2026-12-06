"""Persistent metadata-only registry for validated CLB code blocks.

The registry stores block IDs, SHA-256 fingerprints and timestamps only.
It never stores source code. Access is serialized across processes with flock.
"""
from __future__ import annotations

import fcntl
import hashlib
import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_ID_PATTERN = re.compile(r"^CLB-[A-Za-z0-9][A-Za-z0-9._:-]{0,59}$")


class CodeBlockRegistry:
    """Fail-closed, cross-process persistent block identity registry."""

    def __init__(self, path: str | os.PathLike[str]):
        self.path = Path(path).expanduser()
        self.lock_path = self.path.with_name(self.path.name + ".lock")

    @staticmethod
    def fingerprint(content: str) -> str:
        if not isinstance(content, str):
            raise TypeError("Block content must be text")
        return hashlib.sha256(content.encode("utf-8")).hexdigest()

    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")

    def register(self, block_id: str, content: str) -> dict[str, str]:
        """Return NEW, ALREADY_SEEN, or CONFLICT; malformed state raises."""
        if not isinstance(block_id, str) or not _ID_PATTERN.fullmatch(block_id):
            raise ValueError("Invalid block ID")
        digest = self.fingerprint(content)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        flags = os.O_CREAT | os.O_RDWR
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        lock_fd = os.open(self.lock_path, flags, 0o600)
        try:
            os.fchmod(lock_fd, 0o600)
            fcntl.flock(lock_fd, fcntl.LOCK_EX)
            records: dict[str, Any] = {}
            if self.path.exists():
                if self.path.is_symlink():
                    raise OSError("Registry file must not be a symlink")
                raw = self.path.read_text(encoding="utf-8")
                loaded = json.loads(raw)
                if not isinstance(loaded, dict) or loaded.get("version") != 1 or not isinstance(loaded.get("blocks"), dict):
                    raise ValueError("Registry format is invalid")
                records = loaded["blocks"]

            now = self._now()
            previous = records.get(block_id)
            if previous is not None:
                if not isinstance(previous, dict) or not isinstance(previous.get("sha256"), str):
                    raise ValueError("Registry entry is invalid")
                previous["last_seen"] = now
                if previous["sha256"] == digest:
                    outcome = "ALREADY_SEEN"
                else:
                    outcome = "CONFLICT"
                self._write({"version": 1, "blocks": records})
                return {"status": outcome, "sha256": digest}

            records[block_id] = {
                "sha256": digest,
                "first_seen": now,
                "last_seen": now,
                "state": "VALIDATED",
            }
            self._write({"version": 1, "blocks": records})
            return {"status": "NEW", "sha256": digest}
        finally:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
            os.close(lock_fd)

    def _write(self, data: dict[str, Any]) -> None:
        fd, temp_name = tempfile.mkstemp(prefix=self.path.name + ".", dir=self.path.parent)
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                json.dump(data, stream, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
                stream.write("\n")
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp_name, self.path)
            os.chmod(self.path, 0o600)
        except Exception:
            try:
                os.unlink(temp_name)
            except OSError:
                pass
            raise
