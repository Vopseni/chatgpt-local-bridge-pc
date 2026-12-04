import json
import tempfile
import unittest
from pathlib import Path

from bridge.code_block_audit import CodeBlockAuditLog


class CodeBlockAuditLogTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "logs" / "code_blocks.jsonl"
        self.log = CodeBlockAuditLog(self.path)

    def tearDown(self):
        self.tmp.cleanup()

    def test_appends_lifecycle_events_as_separate_jsonl_records(self):
        common = {
            "block_id": "CLB-7F3A91",
            "source": "chrome",
            "target": "Ubuntu-22.04",
            "action": "DIAGNOSTIC",
        }
        self.log.record(
            event="BLOCK_DETECTED", status="DETECTED",
            integrity="NOT_CHECKED", **common,
        )
        self.log.record(
            event="BLOCK_VALIDATED", status="VALIDATED",
            integrity="VALID", **common,
        )

        lines = self.path.read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(lines), 2)
        first, second = (json.loads(line) for line in lines)
        self.assertEqual(first["event"], "BLOCK_DETECTED")
        self.assertEqual(second["event"], "BLOCK_VALIDATED")
        self.assertEqual(first["block_id"], second["block_id"])
        self.assertTrue(first["timestamp"].endswith("Z"))

    def test_records_request_correlation_and_failure_code(self):
        self.log.record(
            event="BLOCK_FAILED",
            block_id="CLB-7F3A91",
            source="chrome",
            target="Ubuntu-22.04",
            action="DIAGNOSTIC",
            status="FAILED",
            integrity="VALID",
            request_id="00000000-0000-4000-8000-000000000001",
            error_code="POLICY_DENIED",
        )
        record = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(record["request_id"], "00000000-0000-4000-8000-000000000001")
        self.assertEqual(record["error_code"], "POLICY_DENIED")

    def test_rejects_malformed_block_id(self):
        with self.assertRaises(ValueError):
            self.log.record(
                event="BLOCK_DETECTED",
                block_id="../secret",
                source="chrome",
                status="DETECTED",
            )
        self.assertFalse(self.path.exists())

    def test_rejects_unknown_event_and_status(self):
        base = {
            "block_id": "CLB-7F3A91",
            "source": "chrome",
            "status": "DETECTED",
        }
        with self.assertRaises(ValueError):
            self.log.record(event="ARBITRARY", **base)
        with self.assertRaises(ValueError):
            self.log.record(event="BLOCK_DETECTED", **{**base, "status": "EXECUTED"})
        self.assertFalse(self.path.exists())

    def test_does_not_accept_code_or_arbitrary_payload_fields(self):
        with self.assertRaises(TypeError):
            self.log.record(
                event="BLOCK_DETECTED",
                block_id="CLB-7F3A91",
                source="chrome",
                status="DETECTED",
                code="echo unsafe",
            )
        self.assertFalse(self.path.exists())

    def test_rejects_symlink_log_file(self):
        if not hasattr(__import__("os"), "O_NOFOLLOW"):
            self.skipTest("O_NOFOLLOW is unavailable on this platform")
        import os

        target = Path(self.tmp.name) / "target.jsonl"
        target.write_text("", encoding="utf-8")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.symlink_to(target)
        with self.assertRaises(OSError):
            self.log.record(
                event="BLOCK_DETECTED",
                block_id="CLB-7F3A91",
                source="chrome",
                status="DETECTED",
            )
        self.assertEqual(target.read_text(encoding="utf-8"), "")


if __name__ == "__main__":
    unittest.main()
