import json
import tempfile
import unittest
from pathlib import Path

from bridge.code_block_registry import CodeBlockRegistry


class CodeBlockRegistryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "registry.json"
        self.registry = CodeBlockRegistry(self.path)

    def tearDown(self):
        self.tmp.cleanup()

    def test_new_block_is_persisted_as_metadata_only(self):
        result = self.registry.register("CLB-ONE", "echo sensitive-body")
        self.assertEqual(result["status"], "NEW")
        data = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(data["blocks"]["CLB-ONE"]["sha256"], result["sha256"])
        self.assertEqual(data["blocks"]["CLB-ONE"]["state"], "VALIDATED")
        self.assertNotIn("sensitive-body", self.path.read_text(encoding="utf-8"))
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)

    def test_same_id_and_same_content_is_already_seen(self):
        self.assertEqual(self.registry.register("CLB-ONE", "echo one")["status"], "NEW")
        result = self.registry.register("CLB-ONE", "echo one")
        self.assertEqual(result["status"], "ALREADY_SEEN")

    def test_same_id_with_changed_content_is_conflict(self):
        self.registry.register("CLB-ONE", "echo one")
        result = self.registry.register("CLB-ONE", "echo two")
        self.assertEqual(result["status"], "CONFLICT")

    def test_registry_survives_new_instance(self):
        self.registry.register("CLB-ONE", "echo one")
        restarted = CodeBlockRegistry(self.path)
        self.assertEqual(restarted.register("CLB-ONE", "echo one")["status"], "ALREADY_SEEN")

    def test_corrupt_registry_fails_closed(self):
        self.path.write_text("{broken", encoding="utf-8")
        with self.assertRaises(json.JSONDecodeError):
            self.registry.register("CLB-ONE", "echo one")

    def test_invalid_id_is_rejected(self):
        with self.assertRaises(ValueError):
            self.registry.register("../bad", "echo one")


if __name__ == "__main__":
    unittest.main()
