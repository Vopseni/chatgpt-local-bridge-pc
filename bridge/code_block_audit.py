"""Append-only JSONL journal for CLB code-block lifecycle events.

This journal is deliberately separate from the operational audit log. It stores
metadata only; code bodies, page text, file contents, and command output are
never accepted by this API.
"""

from __future__ import annotations

import json
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_ALLOWED_EVENTS = frozenset({
    "BLOCK_DETECTED",
    "BLOCK_ALREADY_SEEN",
    "BLOCK_CONFLICT",
    "BLOCK_VALIDATED",
    "BLOCK_REJECTED",
    "BLOCK_SUBMITTED",
    "BLOCK_COMPLETED",
    "BLOCK_FAILED",
})
_ALLOWED_INTEGRITY = frozenset({"VALID", "INVALID", "NOT_CHECKED"})
_ALLOWED_STATUSES = frozenset({
    "DETECTED", "VALIDATED", "REJECTED", "NEW", "ALREADY_SEEN", "CONFLICT", "SUBMITTED", "COMPLETED", "FAILED",
})
_ID_PATTERN = re.compile(r"^CLB-[A-Za-z0-9][A-Za-z0-9._:-]{0,59}$")
_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$")


class CodeBlockAuditLog:
    """Write metadata-only code-block events to a dedicated JSONL file."""

    def __init__(self, path: str | os.PathLike[str]):
        self.path = Path(path).expanduser()
        self._lock = threading.Lock()

    @staticmethod
    def _token(value: str | None, field: str, *, optional: bool = False) -> str | None:
        if value is None and optional:
            return None
        if not isinstance(value, str) or not _TOKEN_PATTERN.fullmatch(value):
            raise ValueError(f"{field} must be a non-empty safe identifier")
        return value

    def record(
        self,
        *,
        event: str,
        block_id: str,
        source: str,
        status: str,
        target: str | None = None,
        action: str | None = None,
        integrity: str = "NOT_CHECKED",
        request_id: str | None = None,
        error_code: str | None = None,
        sequence: int | None = None,
    ) -> None:
        """Append one lifecycle event. Payload/code fields are not supported."""
        if event not in _ALLOWED_EVENTS:
            raise ValueError("Unsupported code-block audit event")
        if not isinstance(block_id, str) or not _ID_PATTERN.fullmatch(block_id):
            raise ValueError("block_id must use the CLB- identifier format")
        if status not in _ALLOWED_STATUSES:
            raise ValueError("Unsupported code-block status")
        if integrity not in _ALLOWED_INTEGRITY:
            raise ValueError("Unsupported integrity value")
        if sequence is not None and (
            not isinstance(sequence, int) or isinstance(sequence, bool) or sequence < 1
        ):
            raise ValueError("sequence must be a positive integer")

        record: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "event": event,
            "block_id": block_id,
            "source": self._token(source, "source"),
            "status": status,
            "integrity": integrity,
        }
        for field, value in (
            ("target", target),
            ("action", action),
            ("request_id", request_id),
            ("error_code", error_code),
            ("sequence", sequence),
        ):
            if value is not None:
                if field == "sequence":
                    record[field] = value
                else:
                    record[field] = self._token(value, field)

        payload = (json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")
        flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW

        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            fd = os.open(self.path, flags, 0o600)
            try:
                if hasattr(os, "fchmod"):
                    os.fchmod(fd, 0o600)
                view = memoryview(payload)
                while view:
                    written = os.write(fd, view)
                    if written <= 0:
                        raise OSError("Unable to append code-block audit record")
                    view = view[written:]
            finally:
                os.close(fd)
