"""Windows Native Messaging host that forwards CLB requests into WSL.

Chrome owns extension-origin validation through the Native Messaging manifest.
This process never accepts shell text or arbitrary executable paths from messages.
"""

from __future__ import annotations

import argparse
import json
import struct
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO

MAX_NATIVE_MESSAGE_BYTES = 262_144
MAX_REQUEST_BYTES = 65_536
MAX_RESPONSE_BYTES = 200_000
DEFAULT_TIMEOUT_SECONDS = 125


class HostError(Exception):
    """A safe, user-displayable Native Host failure."""


@dataclass(frozen=True)
class HostConfig:
    wsl_distribution: str
    wsl_project_dir: str
    wsl_python: str
    wsl_config: str
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS


def _absolute_linux_path(value: Any, field: str) -> str:
    if not isinstance(value, str) or not value.startswith("/") or "\x00" in value:
        raise HostError(f"{field} must be an absolute Linux path")
    return value


def load_config(path: str | Path) -> HostConfig:
    try:
        raw = Path(path).read_text(encoding="utf-8")
        value = json.loads(raw)
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise HostError(f"Cannot read host configuration: {exc}") from exc
    if not isinstance(value, dict):
        raise HostError("Host configuration must be a JSON object")
    allowed = {
        "wsl_distribution", "wsl_project_dir", "wsl_python",
        "wsl_config", "timeout_seconds",
    }
    if set(value) != allowed:
        raise HostError("Host configuration has missing or unknown fields")

    distro = value["wsl_distribution"]
    if not isinstance(distro, str) or not distro or len(distro) > 64 or any(
        char in distro for char in "\x00\r\n"
    ):
        raise HostError("wsl_distribution must be a non-empty distribution name")

    timeout = value["timeout_seconds"]
    if isinstance(timeout, bool) or not isinstance(timeout, int) or not 1 <= timeout <= 180:
        raise HostError("timeout_seconds must be an integer from 1 to 180")

    return HostConfig(
        wsl_distribution=distro,
        wsl_project_dir=_absolute_linux_path(value["wsl_project_dir"], "wsl_project_dir"),
        wsl_python=_absolute_linux_path(value["wsl_python"], "wsl_python"),
        wsl_config=_absolute_linux_path(value["wsl_config"], "wsl_config"),
        timeout_seconds=timeout,
    )


def read_native_message(stream: BinaryIO) -> bytes | None:
    header = stream.read(4)
    if header == b"":
        return None
    if len(header) != 4:
        raise HostError("Incomplete Native Messaging length header")
    (size,) = struct.unpack("<I", header)
    if size == 0 or size > MAX_NATIVE_MESSAGE_BYTES:
        raise HostError("Native Messaging frame size is invalid")
    payload = stream.read(size)
    if len(payload) != size:
        raise HostError("Incomplete Native Messaging message")
    return payload


def write_native_message(stream: BinaryIO, payload: bytes) -> None:
    if not payload or len(payload) > MAX_NATIVE_MESSAGE_BYTES:
        raise HostError("Native Messaging response size is invalid")
    stream.write(struct.pack("<I", len(payload)))
    stream.write(payload)
    stream.flush()


def _request_id(payload: bytes) -> str | None:
    try:
        value = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    if isinstance(value, dict):
        request_id = value.get("request_id")
        if isinstance(request_id, str) and len(request_id) <= 64:
            return request_id
    return None


def error_response(request_id: str | None, code: str, message: str) -> bytes:
    return json.dumps(
        {
            "protocol": "clb/1",
            "type": "RESPONSE",
            "request_id": request_id,
            "status": "REJECTED",
            "decision": "DENY",
            "result": None,
            "error": {"code": code, "message": message},
        },
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")


def invoke_wsl(payload: bytes, config: HostConfig) -> bytes:
    if len(payload) > MAX_REQUEST_BYTES:
        raise HostError("Request exceeds CLB size limit")
    try:
        decoded = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HostError("Request must be valid UTF-8 JSON") from exc
    if not isinstance(decoded, dict):
        raise HostError("Request must be a JSON object")

    command = [
        "wsl.exe",
        "--distribution", config.wsl_distribution,
        "--cd", config.wsl_project_dir,
        "--exec", config.wsl_python,
        "-m", "bridge.cli",
        "--config", config.wsl_config,
    ]
    try:
        completed = subprocess.run(
            command,
            input=payload,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=config.timeout_seconds,
            check=False,
            shell=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise HostError("WSL request timed out") from exc
    except OSError as exc:
        raise HostError(f"Could not start WSL: {exc}") from exc

    if len(completed.stdout) > MAX_RESPONSE_BYTES:
        raise HostError("CLB response exceeds configured size limit")
    if not completed.stdout:
        detail = completed.stderr.decode("utf-8", errors="replace")[:500].strip()
        raise HostError(f"CLB returned no response{': ' + detail if detail else ''}")
    try:
        response = json.loads(completed.stdout.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        detail = completed.stderr.decode("utf-8", errors="replace")[:500].strip()
        raise HostError(f"CLB returned invalid JSON{': ' + detail if detail else ''}") from exc
    if not isinstance(response, dict) or response.get("type") != "RESPONSE":
        raise HostError("CLB returned an invalid response envelope")
    return completed.stdout.strip()


def serve(
    input_stream: BinaryIO,
    output_stream: BinaryIO,
    config: HostConfig,
) -> int:
    while True:
        try:
            payload = read_native_message(input_stream)
        except HostError as exc:
            print(f"CLB Native Host: {exc}", file=sys.stderr, flush=True)
            return 1
        if payload is None:
            return 0

        request_id = _request_id(payload)
        try:
            response = invoke_wsl(payload, config)
        except HostError as exc:
            print(f"CLB Native Host: {exc}", file=sys.stderr, flush=True)
            response = error_response(request_id, "NATIVE_HOST_ERROR", str(exc))
        try:
            write_native_message(output_stream, response)
        except (HostError, OSError) as exc:
            print(f"CLB Native Host: {exc}", file=sys.stderr, flush=True)
            return 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CLB PC Chrome Native Messaging host")
    parser.add_argument("--config", required=True, help="Path to private host-config.json")
    args = parser.parse_args(argv)
    try:
        config = load_config(args.config)
    except HostError as exc:
        print(f"CLB Native Host: {exc}", file=sys.stderr, flush=True)
        return 2
    return serve(sys.stdin.buffer, sys.stdout.buffer, config)


if __name__ == "__main__":
    raise SystemExit(main())
