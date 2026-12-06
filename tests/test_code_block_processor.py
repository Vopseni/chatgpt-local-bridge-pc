import json
import tempfile
import unittest
from pathlib import Path

from bridge.code_block_audit import CodeBlockAuditLog
from bridge.code_block_parser import CodeBlockParseError
from bridge.code_block_processor import process_code_block_page


class CodeBlockProcessorTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "code_blocks.jsonl"
        self.journal = CodeBlockAuditLog(self.path)

    def tearDown(self):
        self.tmp.cleanup()

    def records(self):
        return [
            json.loads(line)
            for line in self.path.read_text(encoding="utf-8").splitlines()
        ]

    def test_valid_block_is_detected_then_validated(self):
        page = (
            "before\n"
            "CLB-CODE-BEGIN | CLB-INIT-0001\n"
            "echo secret-code-must-not-be-logged\n"
            "CLB-CODE-END | CLB-INIT-0001\n"
            "after"
        )
        blocks = process_code_block_page(
            page, journal=self.journal, request_id="00000000-0000-4000-8000-000000000001"
        )
        self.assertEqual(len(blocks), 1)
        self.assertEqual(blocks[0].block.content, "echo secret-code-must-not-be-logged")
        records = self.records()
        self.assertEqual([r["event"] for r in records], ["BLOCK_DETECTED", "BLOCK_VALIDATED"])
        self.assertEqual([r["status"] for r in records], ["DETECTED", "VALIDATED"])
        self.assertTrue(all(r["request_id"].endswith("0001") for r in records))
        self.assertNotIn("secret-code", self.path.read_text(encoding="utf-8"))

    def test_multiple_blocks_are_journaled_in_page_order(self):
        page = (
            "CLB-CODE-BEGIN | CLB-ONE\na\nCLB-CODE-END | CLB-ONE\n"
            "CLB-CODE-BEGIN | CLB-TWO\nb\nCLB-CODE-END | CLB-TWO"
        )
        blocks = process_code_block_page(page, journal=self.journal)
        self.assertEqual([b.block.block_id for b in blocks], ["CLB-ONE", "CLB-TWO"])
        records = self.records()
        self.assertEqual(
            [(r["event"], r["block_id"]) for r in records],
            [
                ("BLOCK_DETECTED", "CLB-ONE"),
                ("BLOCK_VALIDATED", "CLB-ONE"),
                ("BLOCK_DETECTED", "CLB-TWO"),
                ("BLOCK_VALIDATED", "CLB-TWO"),
            ],
        )

    def test_empty_page_returns_no_blocks_and_writes_no_events(self):
        self.assertEqual(process_code_block_page("ordinary page", journal=self.journal), [])
        self.assertFalse(self.path.exists())

    def test_parse_rejection_is_journaled_when_one_begin_id_is_known(self):
        page = "CLB-CODE-BEGIN | CLB-ONE\nx\nCLB-CODE-END | CLB-TWO"
        with self.assertRaises(CodeBlockParseError):
            process_code_block_page(page, journal=self.journal)
        record = self.records()[0]
        self.assertEqual(record["event"], "BLOCK_REJECTED")
        self.assertEqual(record["block_id"], "CLB-ONE")
        self.assertEqual(record["error_code"], "PARSE_REJECTED")
        self.assertEqual(record["integrity"], "INVALID")

    def test_ambiguous_malformed_page_is_not_given_an_invented_id(self):
        page = (
            "CLB-CODE-BEGIN | CLB-ONE\n"
            "CLB-CODE-BEGIN | CLB-TWO\n"
        )
        with self.assertRaises(CodeBlockParseError):
            process_code_block_page(page, journal=self.journal)
        self.assertFalse(self.path.exists())

    def test_journal_failure_prevents_returning_validated_blocks(self):
        class BrokenJournal:
            def record(self, **kwargs):
                raise OSError("journal unavailable")

        page = "CLB-CODE-BEGIN | CLB-ONE\nx\nCLB-CODE-END | CLB-ONE"
        with self.assertRaises(OSError):
            process_code_block_page(page, journal=BrokenJournal())


if __name__ == "__main__":
    unittest.main()
