"""Strict parser for explicitly marked CLB code blocks.

The parser only extracts text. It never executes or interprets the block body.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

DEFAULT_MAX_BLOCK_CHARS = 32_768
DEFAULT_MAX_BLOCKS = 32

_BLOCK_ID = r"CLB-[A-Za-z0-9][A-Za-z0-9._:-]{0,59}"
_BEGIN_LINE = re.compile(rf"^\s*CLB-CODE-BEGIN\s*\|\s*({_BLOCK_ID})\s*$")
_END_LINE = re.compile(rf"^\s*CLB-CODE-END\s*\|\s*({_BLOCK_ID})\s*$")
_MARKER_PREFIX = re.compile(r"^\s*CLB-CODE-(?:BEGIN|END)\b")


class CodeBlockParseError(ValueError):
    """Raised when marked code-block structure is malformed or unsafe."""


@dataclass(frozen=True)
class CodeBlock:
    """A validated, but not executed, code block."""

    block_id: str
    content: str


def parse_code_blocks(
    page_text: str,
    *,
    max_block_chars: int = DEFAULT_MAX_BLOCK_CHARS,
    max_blocks: int = DEFAULT_MAX_BLOCKS,
) -> list[CodeBlock]:
    """Extract complete marked blocks from page text, rejecting ambiguity.

    Text outside blocks is ignored. Marker lines must occupy a line by
    themselves. Nested, unmatched, duplicate-ID, oversized, and malformed
    markers fail closed.
    """
    if not isinstance(page_text, str):
        raise TypeError("page_text must be a string")
    if not isinstance(max_block_chars, int) or isinstance(max_block_chars, bool) or max_block_chars < 1:
        raise ValueError("max_block_chars must be a positive integer")
    if not isinstance(max_blocks, int) or isinstance(max_blocks, bool) or max_blocks < 1:
        raise ValueError("max_blocks must be a positive integer")

    found: list[CodeBlock] = []
    seen_ids: set[str] = set()
    active_id: str | None = None
    body: list[str] = []
    body_chars = 0

    for line_number, line in enumerate(page_text.splitlines(), start=1):
        # ChatGPT's rendered code DOM can contain invisible Unicode formatting
        # characters or compatibility-width punctuation. Normalize only the
        # marker-checking view; preserve the original command body verbatim.
        marker_line = unicodedata.normalize("NFKC", line)
        marker_line = marker_line.translate({
            ord("\u200b"): None,
            ord("\u200c"): None,
            ord("\u200d"): None,
            ord("\ufeff"): None,
        })
        begin = _BEGIN_LINE.fullmatch(marker_line)
        end = _END_LINE.fullmatch(marker_line)

        if begin:
            block_id = begin.group(1)
            if active_id is not None:
                raise CodeBlockParseError(f"Nested block marker at line {line_number}")
            if block_id in seen_ids:
                raise CodeBlockParseError(f"Duplicate block ID at line {line_number}")
            if len(found) >= max_blocks:
                raise CodeBlockParseError("Page contains more than the maximum number of blocks")
            active_id = block_id
            body = []
            body_chars = 0
            continue

        if end:
            block_id = end.group(1)
            if active_id is None:
                raise CodeBlockParseError(f"Unmatched end marker at line {line_number}")
            if block_id != active_id:
                raise CodeBlockParseError(f"Block ID mismatch at line {line_number}")
            found.append(CodeBlock(block_id=active_id, content="\n".join(body)))
            seen_ids.add(active_id)
            active_id = None
            body = []
            body_chars = 0
            continue

        if _MARKER_PREFIX.match(marker_line):
            raise CodeBlockParseError(f"Malformed block marker at line {line_number}")

        if active_id is not None:
            added = len(line) + (1 if body else 0)
            body_chars += added
            if body_chars > max_block_chars:
                raise CodeBlockParseError(f"Block {active_id} exceeds the size limit")
            body.append(line)

    if active_id is not None:
        raise CodeBlockParseError(f"Missing end marker for block {active_id}")

    return found
