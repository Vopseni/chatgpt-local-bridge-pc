import hashlib
import tempfile
import unittest
from pathlib import Path

from bridge.code_block_executor import execute_bash
from bridge.code_block_source_store import CodeBlockSourceStore
from bridge.code_block_registry import CodeBlockRegistry
from bridge.code_block_audit import CodeBlockAuditLog
from bridge.audit import AuditLog
from bridge.dispatcher import Dispatcher
from bridge.paths import PathPolicy


class CodeBlockExecutionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.store = CodeBlockSourceStore(self.root / "sources")
        self.registry = CodeBlockRegistry(self.root / "registry.json")

    def tearDown(self):
        self.tmp.cleanup()

    def test_source_store_saves_and_reads_source(self):
        source = "echo stored-source"
        digest = hashlib.sha256(source.encode()).hexdigest()

        created = self.store.ensure("CLB-STORE-001", source, digest)

        self.assertTrue(created)
        self.assertEqual(self.store.get("CLB-STORE-001"), source)

    def test_source_store_does_not_overwrite_existing_source(self):
        original = "echo original"
        changed = "echo changed"
        digest = hashlib.sha256(original.encode()).hexdigest()

        self.store.ensure("CLB-STORE-002", original, digest)

        with self.assertRaises(ValueError):
            self.store.ensure("CLB-STORE-002", changed, digest)

        self.assertEqual(self.store.get("CLB-STORE-002"), original)

    def test_bash_execution_returns_output_and_exit_code(self):
        result = execute_bash("echo hello\nprintf error >&2\nexit 7")

        self.assertEqual(result["stdout"].strip(), "hello")
        self.assertEqual(result["stderr"].strip(), "error")
        self.assertEqual(result["exit_code"], 7)
        self.assertFalse(result["timed_out"])

    def test_bash_execution_reports_timeout(self):
        result = execute_bash("sleep 2", timeout_seconds=1)

        self.assertTrue(result["timed_out"])
        self.assertIsNone(result["exit_code"])

    def test_default_output_limit_is_64_kib_per_stream(self):
        source = (
            "printf '%070000d' 0 | tr '0' 'A'\\n"
            "printf '%070000d' 0 | tr '0' 'B' >&2"
        )
        result = execute_bash(source)

        self.assertEqual(len(result["stdout"].encode("utf-8")), 64 * 1024)
        self.assertEqual(len(result["stderr"].encode("utf-8")), 64 * 1024)
        self.assertTrue(result["stdout"].startswith("A"))
        self.assertTrue(result["stderr"].startswith("B"))
        self.assertTrue(result["stdout_truncated"])
        self.assertTrue(result["stderr_truncated"])

    def test_dispatcher_executes_only_registered_stored_source(self):
        source = "printf 'CLB_EXECUTOR_OK\\n'"
        digest = hashlib.sha256(source.encode()).hexdigest()
        self.registry.register("CLB-EXEC-001", source)
        self.store.ensure("CLB-EXEC-001", source, digest)

        dispatcher = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(self.root / "audit.jsonl"),
            code_block_audit=CodeBlockAuditLog(self.root / "code_blocks.jsonl"),
            code_block_registry=self.registry,
            code_block_source_store=self.store,
        )

        import json
        import uuid

        request = json.dumps({
            "protocol": "clb/1",
            "type": "REQUEST",
            "request_id": str(uuid.uuid4()),
            "operation": "EXECUTE_CODE_BLOCK",
            "target": {},
            "arguments": {"block_id": "CLB-EXEC-001"},
        })

        response = dispatcher.handle(request)

        self.assertEqual(response["status"], "COMPLETED")
        self.assertEqual(response["decision"], "AUTO_ALLOW")
        self.assertIn("CLB_EXECUTOR_OK", response["result"]["stdout"])
        self.assertEqual(response["result"]["exit_code"], 0)

    def test_dispatcher_rejects_unregistered_source(self):
        dispatcher = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(self.root / "audit.jsonl"),
            code_block_registry=self.registry,
            code_block_source_store=self.store,
        )

        import json
        import uuid

        request = json.dumps({
            "protocol": "clb/1",
            "type": "REQUEST",
            "request_id": str(uuid.uuid4()),
            "operation": "EXECUTE_CODE_BLOCK",
            "target": {},
            "arguments": {"block_id": "CLB-NOT-REGISTERED"},
        })

        response = dispatcher.handle(request)
        self.assertEqual(response["status"], "FAILED")


if __name__ == "__main__":
    unittest.main()
