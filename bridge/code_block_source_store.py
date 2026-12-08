"""Persistent source storage for validated CLB code blocks.

Source text is kept separately from the metadata-only registry and audit log.
Existing source is never overwritten.
"""

from __future__ import annotations

import fcntl
import hashlib
import os
import re
import tempfile
from pathlib import Path

_ID_PATTERN = re.compile(r"^CLB-[A-Za-z0-9][A-Za-z0-9._:-]{0,59}$")
_SHA_PATTERN = re.compile(r"^[0-9a-f]{64}$")


class CodeBlockSourceStore:
    def __init__(self, directory: str | os.PathLike[str]):
        self.directory = Path(directory).expanduser()

    @staticmethod
    def _filename(block_id: str) -> str:
        if not isinstance(block_id, str) or not _ID_PATTERN.fullmatch(block_id):
            raise ValueError("Invalid block ID")
        digest = hashlib.sha256(block_id.encode("utf-8")).hexdigest()
        return digest + ".sh"

    @staticmethod
    def fingerprint(content: str) -> str:
        if not isinstance(content, str):
            raise TypeError("Block content must be text")
        return hashlib.sha256(content.encode("utf-8")).hexdigest()

    def ensure(self, block_id: str, content: str, expected_sha256: str) -> bool:
        """Store source if absent; verify it if present. Return True if created."""
        filename = self._filename(block_id)
        if not isinstance(expected_sha256, str) or not _SHA_PATTERN.fullmatch(expected_sha256):
            raise ValueError("Invalid expected SHA-256")

        data = content.encode("utf-8")
        if hashlib.sha256(data).hexdigest() != expected_sha256:
            raise ValueError("Source does not match expected SHA-256")

        self.directory.mkdir(parents=True, exist_ok=True)
        if self.directory.is_symlink():
            raise OSError("Source directory must not be a symlink")
        os.chmod(self.directory, 0o700)

        lock_path = self.directory / ".lock"
        flags = os.O_CREAT | os.O_RDWR
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        lock_fd = os.open(lock_path, flags, 0o600)

        try:
            os.fchmod(lock_fd, 0o600)
            fcntl.flock(lock_fd, fcntl.LOCK_EX)
            destination = self.directory / filename

            if destination.is_symlink():
                raise OSError("Source file must not be a symlink")

            if destination.exists():
                existing = destination.read_bytes()
                if hashlib.sha256(existing).hexdigest() != expected_sha256:
                    raise ValueError("Stored source fingerprint mismatch")
                if existing != data:
                    raise ValueError("Stored source differs from submitted source")
                return False

            fd, temp_name = tempfile.mkstemp(
                prefix=".source-", dir=self.directory
            )
            try:
                os.fchmod(fd, 0o600)
                with os.fdopen(fd, "wb") as stream:
                    stream.write(data)
                    stream.flush()
                    os.fsync(stream.fileno())
                os.replace(temp_name, destination)
                os.chmod(destination, 0o600)
            except Exception:
                try:
                    os.unlink(temp_name)
                except OSError:
                    pass
                raise

            return True
        finally:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
            os.close(lock_fd)

    def get(self, block_id: str) -> str:
        filename = self._filename(block_id)
        if self.directory.is_symlink():
            raise OSError("Source directory must not be a symlink")

        path = self.directory / filename
        if path.is_symlink() or not path.is_file():
            raise FileNotFoundError("Source for this block is not stored")

        return path.read_bytes().decode("utf-8")
