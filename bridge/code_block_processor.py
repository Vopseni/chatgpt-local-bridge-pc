"""Coordinate marked-block parsing and metadata-only lifecycle logging.

This module validates and journals blocks. It never executes block contents.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Protocol

from .code_block_registry import CodeBlockRegistry
from .code_block_source_store import CodeBlockSourceStore

from .code_block_parser import CodeBlock, CodeBlockParseError, parse_code_blocks

_BEGIN_ID = re.compile(
    r"^\s*CLB-CODE-BEGIN\s*\|\s*(CLB-[A-Za-z0-9][A-Za-z0-9._:-]{0,59})\s*$",
    re.MULTILINE,
)


@dataclass(frozen=True)
class ProcessedCodeBlock:
    block: CodeBlock
    status: str
    sha256: str
    sequence: int | None


class CodeBlockJournal(Protocol):
    """Minimal interface required from the metadata-only journal."""

    def record(self, **kwargs: object) -> None:
        ...


def _single_rejectable_id(page_text: str) -> str | None:
    """Return one unambiguous valid BEGIN ID for rejection correlation."""
    ids = {match.group(1) for match in _BEGIN_ID.finditer(page_text)}
    return next(iter(ids)) if len(ids) == 1 else None


def process_code_block_page(
    page_text: str,
    *,
    journal: CodeBlockJournal,
    source: str = "chrome",
    request_id: str | None = None,
    max_block_chars: int = 32_768,
    max_blocks: int = 32,
    registry: CodeBlockRegistry | None = None,
    source_store: CodeBlockSourceStore | None = None,
) -> list[ProcessedCodeBlock]:
    """Parse a page, journal each valid block, and return validated blocks.

    On a parse failure, a rejection event is written only if exactly one
    syntactically valid BEGIN ID can be attributed to the malformed input.
    Ambiguous or unidentifiable malformed pages are rejected without inventing
    an ID. Journal failures propagate and prevent blocks being returned.
    """
    try:
        blocks = parse_code_blocks(
            page_text,
            max_block_chars=max_block_chars,
            max_blocks=max_blocks,
        )
    except CodeBlockParseError:
        block_id = _single_rejectable_id(page_text) if isinstance(page_text, str) else None
        if block_id is not None:
            journal.record(
                event="BLOCK_REJECTED",
                block_id=block_id,
                source=source,
                status="REJECTED",
                integrity="INVALID",
                request_id=request_id,
                error_code="PARSE_REJECTED",
            )
        raise

    processed: list[ProcessedCodeBlock] = []
    for block in blocks:
        if registry is None:
            registration = {"status": "NEW", "sha256": "", "sequence": None}
        else:
            registration = registry.register(block.block_id, block.content)
        registry_status = registration["status"]
        if source_store is not None and registry_status in {"NEW", "ALREADY_SEEN"}:
            if registry is None:
                raise ValueError("Source storage requires the code-block registry")
            source_store.ensure(
                block.block_id, block.content, registration["sha256"]
            )
        sequence = registration["sequence"]
        event = {
            "NEW": "BLOCK_DETECTED",
            "ALREADY_SEEN": "BLOCK_ALREADY_SEEN",
            "CONFLICT": "BLOCK_CONFLICT",
        }[registry_status]
        journal.record(
            event=event,
            block_id=block.block_id,
            source=source,
            status=registry_status,
            integrity="VALID",
            request_id=request_id,
            error_code=None if registry_status == "NEW" else registry_status,
            sequence=sequence,
        )
        if registry_status == "NEW":
            journal.record(
                event="BLOCK_VALIDATED",
                block_id=block.block_id,
                source=source,
                status="VALIDATED",
                integrity="VALID",
                request_id=request_id,
                sequence=sequence,
            )
        processed.append(
            ProcessedCodeBlock(block, registry_status, registration["sha256"], sequence)
        )

    return processed
