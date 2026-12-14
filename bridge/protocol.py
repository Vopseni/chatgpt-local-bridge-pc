"""Strict JSON request parsing for the Local Bridge PC v1 draft protocol."""

from __future__ import annotations

import json
import uuid
from typing import Any

PROTOCOL_VERSION = "clb/1"
MAX_REQUEST_BYTES = 65_536


class ProtocolError(ValueError):
    """Raised when an incoming protocol message is invalid."""


def parse_request(raw: bytes | str, *, max_bytes: int = MAX_REQUEST_BYTES) -> dict[str, Any]:
    if isinstance(raw, str):
        encoded = raw.encode("utf-8")
    elif isinstance(raw, bytes):
        encoded = raw
    else:
        raise ProtocolError("Request must be UTF-8 JSON bytes or text")

    if len(encoded) > max_bytes:
        raise ProtocolError("Request exceeds configured size limit")
    try:
        value = json.loads(encoded.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ProtocolError("Request is not valid UTF-8 JSON") from exc

    if not isinstance(value, dict):
        raise ProtocolError("Request must be a JSON object")
    allowed = {"protocol", "type", "request_id", "created_at", "source", "operation", "target", "arguments"}
    if set(value) - allowed:
        raise ProtocolError("Request contains unknown top-level fields")
    if value.get("protocol") != PROTOCOL_VERSION or value.get("type") != "REQUEST":
        raise ProtocolError("Unsupported protocol or message type")
    try:
        uuid.UUID(str(value.get("request_id", "")))
    except (ValueError, AttributeError) as exc:
        raise ProtocolError("request_id must be a UUID") from exc

    operation = value.get("operation")
    if not isinstance(operation, str) or not operation or len(operation) > 64:
        raise ProtocolError("operation must be a non-empty string")
    target = value.get("target", {})
    arguments = value.get("arguments", {})
    if not isinstance(target, dict) or not isinstance(arguments, dict):
        raise ProtocolError("target and arguments must be JSON objects")
    if len(arguments) > 32:
        raise ProtocolError("Too many request arguments")
    return value
