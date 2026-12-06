"""Persistent metadata-only registry for validated CLB code blocks.

The registry stores block IDs, SHA-256 fingerprints, timestamps and sequence
numbers only. It never stores source code. Access is serialized across
processes with flock.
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

    @staticmethod
    def _load(path: Path) -> tuple[dict[str, Any], int]:
        """Load v2 state or migrate the existing v1 registry in memory."""
        if not path.exists():
            return {}, 1
        if path.is_symlink():
            raise OSError("Registry file must not be a symlink")

        loaded = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(loaded, dict) or not isinstance(loaded.get("blocks"), dict):
            raise ValueError("Registry format is invalid")

        version = loaded.get("version")
        records = loaded["blocks"]
        if version == 1:
            # v1 had no sequence numbers. Reconstruct the best available
            # historical order from first_seen; use block_id as a stable
            # tie-breaker for timestamps with identical millisecond precision.
            for block_id, entry in records.items():
                if (
                    not isinstance(block_id, str)
                    or not _ID_PATTERN.fullmatch(block_id)
                    or not isinstance(entry, dict)
                    or not isinstance(entry.get("sha256"), str)
                    or not re.fullmatch(r"[0-9a-f]{64}", entry["sha256"])
                    or not isinstance(entry.get("first_seen"), str)
                ):
                    raise ValueError("Registry entry is invalid")
            ordered_ids = sorted(
                records,
                key=lambda block_id: (records[block_id]["first_seen"], block_id),
            )
            migrated: dict[str, Any] = {}
            for sequence, block_id in enumerate(ordered_ids, start=1):
                migrated[block_id] = dict(records[block_id], sequence=sequence)
            return migrated, len(migrated) + 1

        if version != 2 or not isinstance(loaded.get("next_sequence"), int):
            raise ValueError("Registry format is invalid")
        next_sequence = loaded["next_sequence"]
        if isinstance(next_sequence, bool) or next_sequence < 1:
            raise ValueError("Registry sequence counter is invalid")

        sequences: set[int] = set()
        for block_id, entry in records.items():
            if (
                not isinstance(block_id, str)
                or not _ID_PATTERN.fullmatch(block_id)
                or not isinstance(entry, dict)
                or not isinstance(entry.get("sha256"), str)
                or not re.fullmatch(r"[0-9a-f]{64}", entry["sha256"])
            ):
                raise ValueError("Registry entry is invalid")
            sequence = entry.get("sequence")
            if not isinstance(sequence, int) or isinstance(sequence, bool) or sequence < 1 or sequence in sequences:
                raise ValueError("Registry sequence is invalid")
            sequences.add(sequence)
        if sequences and next_sequence <= max(sequences):
            raise ValueError("Registry sequence counter is inconsistent")
        return records, next_sequence

    def register(self, block_id: str, content: str) -> dict[str, str | int]:
        """Return NEW, ALREADY_SEEN, or CONFLICT with a stable sequence number."""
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
            records, next_sequence = self._load(self.path)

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
                self._write(records, next_sequence)
                return {
                    "status": outcome,
                    "sha256": digest,
                    "sequence": previous["sequence"],
                }

            sequence = next_sequence
            records[block_id] = {
                "sha256": digest,
                "first_seen": now,
                "last_seen": now,
                "state": "VALIDATED",
                "sequence": sequence,
            }
            self._write(records, sequence + 1)
            return {"status": "NEW", "sha256": digest, "sequence": sequence}
        finally:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
            os.close(lock_fd)

    def _write(self, records: dict[str, Any], next_sequence: int) -> None:
        data = {"version": 2, "next_sequence": next_sequence, "blocks": records}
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
