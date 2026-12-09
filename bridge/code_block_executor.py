"""Execute a previously stored CLB code block through a local Bash process."""

from __future__ import annotations

import subprocess
import time
from pathlib import Path
from typing import Any


DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024


def _decode_limited(value: bytes | str | None, limit: int) -> tuple[str, bool]:
    if value is None:
        data = b""
    elif isinstance(value, str):
        data = value.encode("utf-8", errors="replace")
    else:
        data = value

    truncated = len(data) > limit
    return data[:limit].decode("utf-8", errors="replace"), truncated


def execute_bash(
    source: str,
    *,
    timeout_seconds: int = 120,
    max_output_bytes: int = DEFAULT_MAX_OUTPUT_BYTES,
) -> dict[str, Any]:
    """Run source as stdin for Bash; no shell command is constructed."""
    if not isinstance(source, str):
        raise TypeError("Source must be text")

    started = time.monotonic()
    try:
        completed = subprocess.run(
            ["/bin/bash", "--noprofile", "--norc"],
            input=source.encode("utf-8"),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=str(Path.home()),
            timeout=timeout_seconds,
            check=False,
            shell=False,
        )
        stdout, stdout_truncated = _decode_limited(
            completed.stdout, max_output_bytes
        )
        stderr, stderr_truncated = _decode_limited(
            completed.stderr, max_output_bytes
        )
        return {
            "stdout": stdout,
            "stderr": stderr,
            "exit_code": completed.returncode,
            "timed_out": False,
            "stdout_truncated": stdout_truncated,
            "stderr_truncated": stderr_truncated,
            "duration_ms": round((time.monotonic() - started) * 1000, 2),
        }

    except subprocess.TimeoutExpired as exc:
        stdout, stdout_truncated = _decode_limited(
            exc.stdout, max_output_bytes
        )
        stderr, stderr_truncated = _decode_limited(
            exc.stderr, max_output_bytes
        )
        return {
            "stdout": stdout,
            "stderr": stderr,
            "exit_code": None,
            "timed_out": True,
            "stdout_truncated": stdout_truncated,
            "stderr_truncated": stderr_truncated,
            "duration_ms": round((time.monotonic() - started) * 1000, 2),
        }
