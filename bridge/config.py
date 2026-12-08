"""Fail-closed loader for the private YAML runtime configuration."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .audit import AuditLog
from .code_block_audit import CodeBlockAuditLog
from .code_block_registry import CodeBlockRegistry
from .code_block_source_store import CodeBlockSourceStore
from .dispatcher import Dispatcher
from .paths import PathPolicy
from .policy import AUTO_ALLOW, DENY, REQUIRE_APPROVAL


class ConfigurationError(ValueError):
    """Raised when local configuration is missing or unsafe."""


def _mapping(value: Any, name: str) -> dict:
    if not isinstance(value, dict):
        raise ConfigurationError(f"{name} must be a mapping")
    return value


def _positive_int(value: Any, name: str, maximum: int) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= maximum:
        raise ConfigurationError(f"{name} must be an integer between 1 and {maximum}")
    return value


def load_dispatcher(config_path: str) -> Dispatcher:
    path = Path(config_path).expanduser()
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ConfigurationError(f"Cannot read configuration: {exc}") from exc
    try:
        data = yaml.safe_load(raw)
    except yaml.YAMLError as exc:
        raise ConfigurationError("Configuration is not valid YAML") from exc

    root = _mapping(data, "configuration")
    if set(root) != {"protocol", "runtime", "filesystem", "operations", "audit", "goose"}:
        raise ConfigurationError("Configuration has missing or unknown top-level sections")

    protocol = _mapping(root["protocol"], "protocol")
    if protocol.get("version") != "clb/1":
        raise ConfigurationError("Unsupported protocol version")
    max_request = _positive_int(protocol.get("max_request_bytes"), "protocol.max_request_bytes", 1_000_000)
    if max_request > 65_536:
        raise ConfigurationError("protocol.max_request_bytes cannot exceed 65536")
    _positive_int(protocol.get("max_response_bytes"), "protocol.max_response_bytes", 1_000_000)
    _positive_int(protocol.get("request_timeout_seconds"), "protocol.request_timeout_seconds", 600)
    _positive_int(protocol.get("max_concurrent_requests"), "protocol.max_concurrent_requests", 16)

    runtime = _mapping(root["runtime"], "runtime")
    if runtime.get("mode") != "auto_read" or runtime.get("fail_closed") is not True:
        raise ConfigurationError("Only fail-closed auto_read mode is supported")

    filesystem = _mapping(root["filesystem"], "filesystem")
    allowed = filesystem.get("allowed_roots")
    denied = filesystem.get("denied_roots")
    if not isinstance(allowed, list) or not allowed or not all(isinstance(p, str) and p for p in allowed):
        raise ConfigurationError("filesystem.allowed_roots must contain at least one path")
    if not isinstance(denied, list) or not all(isinstance(p, str) and p for p in denied):
        raise ConfigurationError("filesystem.denied_roots must be a list of paths")
    symlinks = _mapping(filesystem.get("symlinks"), "filesystem.symlinks")
    if symlinks.get("resolve_and_recheck") is not True or symlinks.get("allow_escape_from_root") is not False:
        raise ConfigurationError("Unsafe symlink policy")
    if symlinks.get("writes_through_symlinks") is not False:
        raise ConfigurationError("Writes through symlinks must remain disabled")

    limits = _mapping(filesystem.get("limits"), "filesystem.limits")
    max_read = _positive_int(limits.get("max_read_bytes"), "filesystem.limits.max_read_bytes", 1_000_000)
    max_list = _positive_int(limits.get("max_list_entries"), "filesystem.limits.max_list_entries", 10_000)
    _positive_int(limits.get("max_search_results"), "filesystem.limits.max_search_results", 10_000)

    operations = _mapping(root["operations"], "operations")
    if set(operations.get("auto_allow", [])) != AUTO_ALLOW:
        raise ConfigurationError("Configured auto_allow operations differ from the built-in safe set")
    if set(operations.get("require_approval", [])) != REQUIRE_APPROVAL:
        raise ConfigurationError("Configured approval operations differ from the built-in policy")
    if set(operations.get("deny", [])) != DENY:
        raise ConfigurationError("Configured deny operations differ from the built-in deny set")

    audit = _mapping(root["audit"], "audit")
    if audit.get("enabled") is not True or audit.get("format") != "jsonl":
        raise ConfigurationError("Audit logging must be enabled in JSONL format")
    if audit.get("redact_secrets") is not True or audit.get("never_record_file_contents") is not True:
        raise ConfigurationError("Unsafe audit configuration")
    audit_path = audit.get("path")
    if not isinstance(audit_path, str) or not audit_path:
        raise ConfigurationError("audit.path must be configured")

    goose = _mapping(root["goose"], "goose")
    if goose.get("enabled") is not False or goose.get("arbitrary_shell") is not False:
        raise ConfigurationError("Goose execution is not enabled in this MVP")

    try:
        path_policy = PathPolicy(allowed, denied)
    except (OSError, ValueError) as exc:
        raise ConfigurationError(f"Invalid filesystem roots: {exc}") from exc

    return Dispatcher(
        path_policy,
        AuditLog(audit_path),
        max_read_bytes=max_read,
        max_list_entries=max_list,
        max_request_bytes=max_request,
        code_block_audit=CodeBlockAuditLog(Path(audit_path).expanduser().with_name("code_blocks.jsonl")),
        code_block_registry=CodeBlockRegistry(Path(audit_path).expanduser().with_name("code_block_registry.json")),
        code_block_source_store=CodeBlockSourceStore(Path(audit_path).expanduser().with_name("code_block_sources")),
    )
