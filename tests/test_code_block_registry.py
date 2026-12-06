import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from bridge.code_block_registry import CodeBlockRegistry


class CodeBlockRegistryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "registry.json"
        self.registry = CodeBlockRegistry(self.path)

    def tearDown(self):
        self.tmp.cleanup()

    def test_new_block_is_persisted_as_metadata_only_with_sequence(self):
        result = self.registry.register("CLB-ONE", "echo sensitive-body")
        self.assertEqual(result["status"], "NEW")
        self.assertEqual(result["sequence"], 1)
        data = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(data["version"], 2)
        self.assertEqual(data["next_sequence"], 2)
        self.assertEqual(data["blocks"]["CLB-ONE"]["sha256"], result["sha256"])
        self.assertEqual(data["blocks"]["CLB-ONE"]["state"], "VALIDATED")
        self.assertEqual(data["blocks"]["CLB-ONE"]["sequence"], 1)
        self.assertNotIn("sensitive-body", self.path.read_text(encoding="utf-8"))
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)

    def test_sequence_increments_and_is_stable_for_repeat_and_conflict(self):
        first = self.registry.register("CLB-ONE", "echo one")
        second = self.registry.register("CLB-TWO", "echo two")
        repeated = self.registry.register("CLB-ONE", "echo one")
        conflict = self.registry.register("CLB-ONE", "echo changed")
        self.assertEqual((first["sequence"], second["sequence"]), (1, 2))
        self.assertEqual(repeated["status"], "ALREADY_SEEN")
        self.assertEqual(repeated["sequence"], 1)
        self.assertEqual(conflict["status"], "CONFLICT")
        self.assertEqual(conflict["sequence"], 1)

    def test_registry_survives_new_instance_with_sequence(self):
        self.registry.register("CLB-ONE", "echo one")
        restarted = CodeBlockRegistry(self.path)
        result = restarted.register("CLB-ONE", "echo one")
        self.assertEqual(result["status"], "ALREADY_SEEN")
        self.assertEqual(result["sequence"], 1)

    def test_concurrent_new_registrations_receive_distinct_sequences(self):
        block_ids = [f"CLB-CONCURRENT-{index}" for index in range(8)]
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(
                lambda block_id: self.registry.register(block_id, f"body {block_id}"),
                block_ids,
            ))
        self.assertEqual(sorted(result["sequence"] for result in results), list(range(1, 9)))

    def test_v1_registry_migrates_and_preserves_existing_entries(self):
        legacy = {
            "version": 1,
            "blocks": {
                "CLB-LATER": {
                    "sha256": "b" * 64,
                    "first_seen": "2026-12-02T10:00:00.000Z",
                    "last_seen": "2026-12-02T10:00:00.000Z",
                    "state": "VALIDATED",
                },
                "CLB-EARLIER": {
                    "sha256": "a" * 64,
                    "first_seen": "2026-12-01T10:00:00.000Z",
                    "last_seen": "2026-12-01T10:00:00.000Z",
                    "state": "VALIDATED",
                },
            },
        }
        self.path.write_text(json.dumps(legacy), encoding="utf-8")
        migrated = CodeBlockRegistry(self.path)
        earlier = migrated.register("CLB-EARLIER", "body not used for ID lookup")
        later = migrated.register("CLB-LATER", "body not used for ID lookup")
        new = migrated.register("CLB-NEW", "new body")
        self.assertEqual(earlier["sequence"], 1)
        self.assertEqual(later["sequence"], 2)
        self.assertEqual(new["sequence"], 3)
        data = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(data["version"], 2)
        self.assertEqual(data["next_sequence"], 4)

    def test_corrupt_registry_fails_closed(self):
        self.path.write_text("{broken", encoding="utf-8")
        with self.assertRaises(json.JSONDecodeError):
            self.registry.register("CLB-ONE", "echo one")

    def test_invalid_id_is_rejected(self):
        with self.assertRaises(ValueError):
            self.registry.register("../bad", "echo one")


if __name__ == "__main__":
    unittest.main()
