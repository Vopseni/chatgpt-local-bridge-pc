"""Minimal append-only JSONL audit writer; never records file contents."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any


class AuditLog:
    def __init__(self, path: str):
        self.path = Path(path).expanduser()

    def record(self, event: dict[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = (json.dumps(event, ensure_ascii=False, sort_keys=True) + "\\n").encode("utf-8")
        flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        fd = os.open(self.path, flags, 0o600)
        try:
            if hasattr(os, "fchmod"):
                os.fchmod(fd, 0o600)
            os.write(fd, payload)
        finally:
            os.close(fd)
