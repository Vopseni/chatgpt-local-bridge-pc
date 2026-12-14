"""Fixed read-only operation dispatcher for the Local Bridge PC MVP."""

from __future__ import annotations

import itertools
import platform
import time
from typing import Any

from .audit import AuditLog
from .code_block_audit import CodeBlockAuditLog
from .code_block_registry import CodeBlockRegistry
from .code_block_source_store import CodeBlockSourceStore
from .code_block_executor import execute_bash
from .code_block_processor import process_code_block_page
from .paths import PathDenied, PathPolicy
from .policy import decide
from .protocol import MAX_REQUEST_BYTES, ProtocolError, parse_request


class Dispatcher:
    def __init__(
        self,
        paths: PathPolicy,
        audit: AuditLog,
        *,
        max_read_bytes: int = 200_000,
        max_list_entries: int = 5000,
        max_request_bytes: int = MAX_REQUEST_BYTES,
        code_block_audit: CodeBlockAuditLog | None = None,
        code_block_registry: CodeBlockRegistry | None = None,
        code_block_source_store: CodeBlockSourceStore | None = None,
    ):
        self.paths = paths
        self.audit = audit
        self.max_read_bytes = max_read_bytes
        self.max_list_entries = max_list_entries
        self.max_request_bytes = max_request_bytes
        self.code_block_audit = code_block_audit
        self.code_block_registry = code_block_registry
        self.code_block_source_store = code_block_source_store

    def handle(self, raw: bytes | str) -> dict[str, Any]:
        started = time.monotonic()
        request_id = None
        operation = "INVALID"
        decision = "DENY"
        status = "REJECTED"
        error_code = None
        try:
            request = parse_request(raw, max_bytes=self.max_request_bytes)
            request_id = request["request_id"]
            operation = request["operation"]
            decision = decide(operation)
            if decision == "DENY":
                raise PermissionError("Operation denied by local policy")
            if decision == "REQUIRE_APPROVAL":
                status = "WAITING_APPROVAL"
                return self._response(request_id, status, decision, None, {
                    "code": "APPROVAL_REQUIRED",
                    "message": "This operation requires local approval; no approval UI is implemented yet."
                })
            result = self._execute(
                operation,
                request.get("target", {}),
                request.get("arguments", {}),
                request_id=request_id,
            )
            status = "COMPLETED"
            return self._response(request_id, status, decision, result, None)
        except ProtocolError as exc:
            error_code = "INVALID_REQUEST"
            status = "REJECTED"
            return self._response(request_id, status, "DENY", None, {"code": error_code, "message": str(exc)})
        except PathDenied:
            error_code = "PATH_DENIED"
            status = "REJECTED"
            return self._response(request_id, status, "DENY", None, {
                "code": error_code, "message": "Path is not permitted by local policy"
            })
        except PermissionError:
            error_code = "POLICY_DENIED"
            status = "REJECTED"
            return self._response(request_id, status, "DENY", None, {
                "code": error_code, "message": "Operation denied by local policy"
            })
        except (OSError, UnicodeError, ValueError, KeyError, TypeError) as exc:
            error_code = "OPERATION_FAILED"
            status = "FAILED"
            return self._response(request_id, status, decision, None, {
                "code": error_code, "message": str(exc)[:300]
            })
        finally:
            # Audit failure must propagate; never return a success response without
            # successfully recording the event.
            self.audit.record({
                "event": "request", "request_id": request_id, "operation": operation,
                "decision": decision, "status": status, "error_code": error_code,
                "duration_ms": round((time.monotonic() - started) * 1000, 2),
            })

    @staticmethod
    def _response(request_id: str | None, status: str, decision: str,
                  result: Any, error: dict[str, str] | None) -> dict[str, Any]:
        return {
            "protocol": "clb/1", "type": "RESPONSE", "request_id": request_id,
            "status": status, "decision": decision, "result": result, "error": error,
        }

    def _execute(
        self,
        operation: str,
        target: dict[str, Any],
        args: dict[str, Any],
        *,
        request_id: str | None = None,
    ) -> Any:
        if operation == "PING":
            if target or args:
                raise ValueError("PING accepts no target or arguments")
            return {"pong": True}
        if operation == "SYSTEM_STATUS":
            if target or args:
                raise ValueError("SYSTEM_STATUS accepts no target or arguments")
            return {"platform": platform.system(), "python": platform.python_version()}
        if operation == "PROCESS_CODE_BLOCK_PAGE":
            if target or set(args) != {"page_text"}:
                raise ValueError("PROCESS_CODE_BLOCK_PAGE requires only arguments.page_text")
            page_text = args["page_text"]
            if not isinstance(page_text, str) or len(page_text.encode("utf-8")) > 60_000:
                raise ValueError("page_text must be UTF-8 text no larger than 60000 bytes")
            if self.code_block_audit is None:
                raise ValueError("Code-block audit journal is not configured")
            blocks = process_code_block_page(
                page_text,
                journal=self.code_block_audit,
                source="chrome",
                request_id=request_id,
                registry=self.code_block_registry,
                source_store=self.code_block_source_store,
            )
            return {
                "count": len(blocks),
                "block_ids": [item.block.block_id for item in blocks],
                "new": sum(item.status == "NEW" for item in blocks),
                "already_seen": sum(item.status == "ALREADY_SEEN" for item in blocks),
                "conflicts": sum(item.status == "CONFLICT" for item in blocks),
                "statuses": [
                    {
                        "block_id": item.block.block_id,
                        "sequence": item.sequence,
                        "status": item.status,
                    }
                    for item in blocks
                ],
            }
        if operation == "EXECUTE_CODE_BLOCK":
            if target or set(args) != {"block_id"}:
                raise ValueError("EXECUTE_CODE_BLOCK requires only arguments.block_id")
            block_id = args["block_id"]
            if not isinstance(block_id, str):
                raise ValueError("block_id must be text")
            if self.code_block_source_store is None or self.code_block_registry is None:
                raise ValueError("Code-block source storage is not configured")

            source = self.code_block_source_store.get(block_id)
            registration = self.code_block_registry.register(block_id, source)
            if registration["status"] != "ALREADY_SEEN":
                raise ValueError("Stored source does not match the registered block")

            return {
                "block_id": block_id,
                **execute_bash(source),
            }
        if operation == "LIST_FILES":
            if set(target) != {"path"} or set(args) - {"max_entries"}:
                raise ValueError("Invalid LIST_FILES fields")
            limit = args.get("max_entries", 200)
            if not isinstance(limit, int) or isinstance(limit, bool) or not 1 <= limit <= self.max_list_entries:
                raise ValueError("max_entries is outside the permitted range")
            directory = self.paths.authorize(target["path"])
            if not directory.is_dir():
                raise ValueError("Target is not a directory")
            candidates = list(itertools.islice(directory.iterdir(), limit + 1))
            truncated = len(candidates) > limit
            entries = []
            for item in sorted(candidates[:limit], key=lambda p: p.name.casefold()):
                kind = "symlink" if item.is_symlink() else ("directory" if item.is_dir() else "file")
                entries.append({"name": item.name, "type": kind})
            return {"path": str(directory), "entries": entries, "truncated": truncated}
        if operation == "READ_FILE":
            if set(target) != {"path"} or set(args) - {"start_line", "end_line"}:
                raise ValueError("Invalid READ_FILE fields")
            file_path = self.paths.authorize(target["path"])
            if not file_path.is_file():
                raise ValueError("Target is not a regular file")
            with file_path.open("rb") as stream:
                data = stream.read(self.max_read_bytes + 1)
            if len(data) > self.max_read_bytes:
                raise ValueError("File exceeds configured read size limit")
            content = data.decode("utf-8")
            lines = content.splitlines()
            start = args.get("start_line", 1)
            end = args.get("end_line", len(lines))
            if (not isinstance(start, int) or isinstance(start, bool) or
                    not isinstance(end, int) or isinstance(end, bool) or start < 1 or end < start):
                raise ValueError("Invalid line range")
            return {
                "path": str(file_path), "start_line": start, "end_line": min(end, len(lines)),
                "content": "\n".join(lines[start - 1:end]), "total_lines": len(lines)
            }
        raise PermissionError("Operation denied by local policy")
