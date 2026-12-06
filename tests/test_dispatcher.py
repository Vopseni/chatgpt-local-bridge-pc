import json
import platform
import tempfile
import unittest
import uuid
from pathlib import Path

from bridge.audit import AuditLog
from bridge.code_block_audit import CodeBlockAuditLog
from bridge.code_block_registry import CodeBlockRegistry
from bridge.dispatcher import Dispatcher
from bridge.paths import PathPolicy


class DispatcherTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "sample.txt").write_text("first\nsecond\nthird", encoding="utf-8")
        self.dispatcher = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(str(self.root / "audit.jsonl")),
            code_block_audit=CodeBlockAuditLog(self.root / "code_blocks.jsonl"),
        )

    def tearDown(self):
        self.tmp.cleanup()

    def request(self, operation, target=None, arguments=None):
        return json.dumps({
            "protocol": "clb/1",
            "type": "REQUEST",
            "request_id": str(uuid.uuid4()),
            "operation": operation,
            "target": target or {},
            "arguments": arguments or {},
        })

    def test_ping(self):
        response = self.dispatcher.handle(self.request("PING"))
        self.assertEqual(response["status"], "COMPLETED")
        self.assertEqual(response["result"], {"pong": True})

    def test_system_status(self):
        response = self.dispatcher.handle(self.request("SYSTEM_STATUS"))
        self.assertEqual(response["status"], "COMPLETED")
        self.assertEqual(response["decision"], "AUTO_ALLOW")
        self.assertEqual(response["result"]["platform"], platform.system())
        self.assertEqual(response["result"]["python"], platform.python_version())

    def test_process_code_block_page_validates_and_logs_without_returning_code(self):
        journal_path = self.root / "code_blocks.jsonl"
        dispatcher = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(str(self.root / "audit.jsonl")),
            code_block_audit=CodeBlockAuditLog(journal_path),
            code_block_registry=CodeBlockRegistry(self.root / "registry.json"),
        )
        page_text = (
            "CLB-CODE-BEGIN | CLB-TEST-001\n"
            "do-not-return-or-log-this-content\n"
            "CLB-CODE-END | CLB-TEST-001"
        )
        response = dispatcher.handle(self.request(
            "PROCESS_CODE_BLOCK_PAGE", arguments={"page_text": page_text}
        ))
        self.assertEqual(response["status"], "COMPLETED")
        self.assertEqual(response["decision"], "AUTO_ALLOW")
        self.assertEqual(response["result"]["count"], 1)
        self.assertEqual(response["result"]["new"], 1)
        self.assertEqual(response["result"]["already_seen"], 0)
        self.assertEqual(response["result"]["conflicts"], 0)
        self.assertEqual(response["result"]["statuses"][0]["sequence"], 1)
        journal = journal_path.read_text(encoding="utf-8")
        journal_records = [json.loads(line) for line in journal.splitlines()]
        self.assertIn("BLOCK_VALIDATED", [record["event"] for record in journal_records])
        self.assertEqual([record["sequence"] for record in journal_records], [1, 1])
        self.assertNotIn("do-not-return-or-log", journal)
        self.assertNotIn("do-not-return-or-log", json.dumps(response))

    def test_process_code_block_page_deduplicates_across_requests(self):
        registry = CodeBlockRegistry(self.root / "persistent-registry.json")
        dispatcher = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(str(self.root / "dedup-audit.jsonl")),
            code_block_audit=CodeBlockAuditLog(self.root / "dedup-blocks.jsonl"),
            code_block_registry=registry,
        )
        page_text = (
            "CLB-CODE-BEGIN | CLB-REPEAT-001\n"
            "echo same\n"
            "CLB-CODE-END | CLB-REPEAT-001"
        )
        first = dispatcher.handle(self.request("PROCESS_CODE_BLOCK_PAGE", arguments={"page_text": page_text}))
        second = dispatcher.handle(self.request("PROCESS_CODE_BLOCK_PAGE", arguments={"page_text": page_text}))
        self.assertEqual(first["result"]["new"], 1)
        self.assertEqual(first["result"]["statuses"][0]["sequence"], 1)
        self.assertEqual(second["result"]["new"], 0)
        self.assertEqual(second["result"]["already_seen"], 1)
        self.assertEqual(second["result"]["conflicts"], 0)
        self.assertEqual(second["result"]["statuses"][0]["sequence"], 1)

    def test_process_code_block_page_reports_changed_content_conflict(self):
        registry = CodeBlockRegistry(self.root / "conflict-registry.json")
        dispatcher = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(str(self.root / "conflict-audit.jsonl")),
            code_block_audit=CodeBlockAuditLog(self.root / "conflict-blocks.jsonl"),
            code_block_registry=registry,
        )
        def page(body):
            return f"CLB-CODE-BEGIN | CLB-REUSE-001\n{body}\nCLB-CODE-END | CLB-REUSE-001"
        dispatcher.handle(self.request("PROCESS_CODE_BLOCK_PAGE", arguments={"page_text": page("echo one")}))
        second = dispatcher.handle(self.request("PROCESS_CODE_BLOCK_PAGE", arguments={"page_text": page("echo two")}))
        self.assertEqual(second["result"]["new"], 0)
        self.assertEqual(second["result"]["already_seen"], 0)
        self.assertEqual(second["result"]["conflicts"], 1)
        self.assertEqual(second["result"]["statuses"][0]["status"], "CONFLICT")
        self.assertEqual(second["result"]["statuses"][0]["sequence"], 1)

    def test_process_code_block_page_rejects_unmarked_arguments(self):
        response = self.dispatcher.handle(self.request(
            "PROCESS_CODE_BLOCK_PAGE", arguments={"page_text": "ordinary text"}
        ))
        self.assertEqual(response["status"], "COMPLETED")
        self.assertEqual(response["result"]["count"], 0)
        self.assertEqual(response["result"]["new"], 0)

    def test_read_file_line_range(self):
        response = self.dispatcher.handle(self.request(
            "READ_FILE", {"path": str(self.root / "sample.txt")},
            {"start_line": 2, "end_line": 2},
        ))
        self.assertEqual(response["result"]["content"], "second")

    def test_list_files(self):
        response = self.dispatcher.handle(self.request("LIST_FILES", {"path": str(self.root)}))
        names = [entry["name"] for entry in response["result"]["entries"]]
        self.assertIn("sample.txt", names)

    def test_read_file_size_limit_is_enforced(self):
        limited = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(str(self.root / "limited-audit.jsonl")),
            max_read_bytes=3,
        )
        response = limited.handle(self.request(
            "READ_FILE", {"path": str(self.root / "sample.txt")}
        ))
        self.assertEqual(response["status"], "FAILED")
        self.assertEqual(response["error"]["code"], "OPERATION_FAILED")

    def test_malformed_operation_arguments_are_rejected(self):
        response = self.dispatcher.handle(self.request("READ_FILE", {}, {}))
        self.assertEqual(response["status"], "FAILED")

    def test_configured_request_size_limit_is_enforced(self):
        limited = Dispatcher(
            PathPolicy([str(self.root)]),
            AuditLog(str(self.root / "request-limit-audit.jsonl")),
            max_request_bytes=10,
        )
        response = limited.handle(self.request("PING"))
        self.assertEqual(response["status"], "REJECTED")
        self.assertEqual(response["error"]["code"], "INVALID_REQUEST")

    def test_audit_failure_prevents_response(self):
        audit_target = self.root / "audit-is-a-directory"
        audit_target.mkdir()
        broken = Dispatcher(PathPolicy([str(self.root)]), AuditLog(str(audit_target)))
        with self.assertRaises(OSError):
            broken.handle(self.request("PING"))

    def test_shell_is_denied(self):
        response = self.dispatcher.handle(self.request("EXECUTE_RAW_SHELL"))
        self.assertEqual(response["decision"], "DENY")
        self.assertEqual(response["status"], "REJECTED")

    def test_write_waits_for_local_approval(self):
        response = self.dispatcher.handle(self.request("WRITE_FILE"))
        self.assertEqual(response["status"], "WAITING_APPROVAL")
        self.assertEqual(response["decision"], "REQUIRE_APPROVAL")

    def test_audit_contains_metadata_not_file_content(self):
        self.dispatcher.handle(self.request("READ_FILE", {"path": str(self.root / "sample.txt")}))
        records = (self.root / "audit.jsonl").read_text(encoding="utf-8").splitlines()
        event = json.loads(records[-1])
        self.assertEqual(event["operation"], "READ_FILE")
        self.assertNotIn("first", records[-1])


if __name__ == "__main__":
    unittest.main()
