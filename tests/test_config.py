import tempfile
import unittest
from pathlib import Path

from bridge.config import ConfigurationError, load_dispatcher


EXAMPLE = """protocol:
  version: "clb/1"
  max_request_bytes: 65536
  max_response_bytes: 200000
  request_timeout_seconds: 120
  max_concurrent_requests: 2
runtime:
  mode: auto_read
  fail_closed: true
filesystem:
  allowed_roots:
    - "{root}"
  denied_roots: []
  symlinks:
    resolve_and_recheck: true
    allow_escape_from_root: false
    writes_through_symlinks: false
  limits:
    max_read_bytes: 200000
    max_list_entries: 5000
    max_search_results: 500
operations:
  auto_allow: [PING, LIST_FILES, READ_FILE, SYSTEM_STATUS, PROCESS_CODE_BLOCK_PAGE, EXECUTE_CODE_BLOCK]
  require_approval: [WRITE_FILE, EDIT_FILE, APPLY_PATCH, DELETE_FILE, BUILD, FLASH, DEPLOY, RESTART_SERVICE, GOOSE_SCENARIO]
  deny: [EXECUTE_RAW_SHELL, MODIFY_POLICY, DISABLE_SECURITY]
audit:
  enabled: true
  format: jsonl
  path: "{audit}"
  redact_secrets: true
  record_arguments: true
  record_result_metadata: true
  never_record_file_contents: true
goose:
  enabled: false
  scenarios_file: scenarios.yaml
  require_local_approval: true
  arbitrary_shell: false
"""


class ConfigTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.config = self.root / "bridge.yaml"
        self.config.write_text(EXAMPLE.format(root=self.root, audit=self.root / "audit.jsonl"), encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def test_loads_valid_config(self):
        dispatcher = load_dispatcher(str(self.config))
        self.assertEqual(dispatcher.max_read_bytes, 200000)
        self.assertEqual(dispatcher.max_list_entries, 5000)

    def test_rejects_missing_allowed_roots(self):
        self.config.write_text(EXAMPLE.format(root=self.root, audit=self.root / "audit.jsonl").replace(
            f'    - "{self.root}"', "    - not-a-real-path"
        ), encoding="utf-8")
        with self.assertRaises(ConfigurationError):
            load_dispatcher(str(self.config))

    def test_rejects_policy_override(self):
        data = EXAMPLE.format(root=self.root, audit=self.root / "audit.jsonl").replace(
            "auto_allow: [PING, LIST_FILES, READ_FILE, SYSTEM_STATUS, PROCESS_CODE_BLOCK_PAGE, EXECUTE_CODE_BLOCK]",
            "auto_allow: [PING, EXECUTE_RAW_SHELL]",
        )
        self.config.write_text(data, encoding="utf-8")
        with self.assertRaises(ConfigurationError):
            load_dispatcher(str(self.config))

    def test_rejects_goose_enablement(self):
        data = EXAMPLE.format(root=self.root, audit=self.root / "audit.jsonl").replace(
            "enabled: false\n  scenarios_file", "enabled: true\n  scenarios_file"
        )
        self.config.write_text(data, encoding="utf-8")
        with self.assertRaises(ConfigurationError):
            load_dispatcher(str(self.config))


if __name__ == "__main__":
    unittest.main()
