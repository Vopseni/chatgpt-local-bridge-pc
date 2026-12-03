"""Filesystem path policy. All paths are resolved before authorization."""

from __future__ import annotations

from pathlib import Path


class PathDenied(PermissionError):
    pass


def _within(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


class PathPolicy:
    def __init__(self, allowed_roots: list[str], denied_roots: list[str] | None = None):
        if not allowed_roots:
            raise ValueError("At least one allowed root must be configured")
        self.allowed_roots = [Path(p).expanduser().resolve(strict=True) for p in allowed_roots]
        self.denied_roots = [Path(p).expanduser().resolve(strict=False) for p in (denied_roots or [])]
        if any(not p.is_dir() for p in self.allowed_roots):
            raise ValueError("Every allowed root must be an existing directory")

    def authorize(self, supplied_path: str, *, must_exist: bool = True) -> Path:
        if not isinstance(supplied_path, str) or not supplied_path or len(supplied_path) > 4096:
            raise PathDenied("Invalid path")
        candidate = Path(supplied_path).expanduser()
        if not candidate.is_absolute():
            raise PathDenied("Only absolute paths are accepted")
        try:
            resolved = candidate.resolve(strict=must_exist)
        except (OSError, RuntimeError) as exc:
            raise PathDenied("Path cannot be resolved") from exc
        if any(_within(resolved, denied) for denied in self.denied_roots):
            raise PathDenied("Path is within a denied location")
        if not any(_within(resolved, root) for root in self.allowed_roots):
            raise PathDenied("Path is outside configured allowed roots")
        return resolved
