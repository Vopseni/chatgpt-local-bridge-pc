import tempfile
import unittest
from pathlib import Path

from bridge.paths import PathDenied, PathPolicy


class PathPolicyTests(unittest.TestCase):
    def test_allows_existing_path_inside_root(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            target = root / "note.txt"
            target.write_text("hello", encoding="utf-8")
            policy = PathPolicy([str(root)])
            self.assertEqual(policy.authorize(str(target)), target.resolve())

    def test_denies_path_outside_root(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as other:
            policy = PathPolicy([tmp])
            with self.assertRaises(PathDenied):
                policy.authorize(str(Path(other) / "missing.txt"), must_exist=False)

    def test_denies_explicit_denied_subtree(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            denied = root / "private"
            denied.mkdir()
            target = denied / "secret.txt"
            target.write_text("secret", encoding="utf-8")
            policy = PathPolicy([str(root)], [str(denied)])
            with self.assertRaises(PathDenied):
                policy.authorize(str(target))

    def test_rejects_relative_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            policy = PathPolicy([tmp])
            with self.assertRaises(PathDenied):
                policy.authorize("relative.txt", must_exist=False)


if __name__ == "__main__":
    unittest.main()
