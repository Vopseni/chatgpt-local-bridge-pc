import unittest

from bridge.policy import decide


class PolicyTests(unittest.TestCase):
    def test_read_only_operations_are_auto_allowed(self):
        for operation in ("PING", "LIST_FILES", "READ_FILE", "SYSTEM_STATUS", "PROCESS_CODE_BLOCK_PAGE", "EXECUTE_CODE_BLOCK"):
            with self.subTest(operation=operation):
                self.assertEqual(decide(operation), "AUTO_ALLOW")

    def test_mutations_require_approval(self):
        for operation in ("WRITE_FILE", "APPLY_PATCH", "BUILD", "DEPLOY", "GOOSE_SCENARIO"):
            with self.subTest(operation=operation):
                self.assertEqual(decide(operation), "REQUIRE_APPROVAL")

    def test_raw_shell_and_unknown_operations_are_denied(self):
        self.assertEqual(decide("EXECUTE_RAW_SHELL"), "DENY")
        self.assertEqual(decide("SOMETHING_UNREGISTERED"), "DENY")


if __name__ == "__main__":
    unittest.main()
