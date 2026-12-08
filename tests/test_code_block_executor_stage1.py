import unittest

from bridge.code_block_executor import execute_bash


class ExecutorStage1Tests(unittest.TestCase):

    def test_stdout_is_truncated(self):
        result = execute_bash("printf '1234567890'", max_output_bytes=5)
        self.assertEqual(result["stdout"], "12345")
        self.assertTrue(result["stdout_truncated"])

    def test_stderr_is_truncated(self):
        result = execute_bash("printf 'abcdefghij' >&2", max_output_bytes=4)
        self.assertEqual(result["stderr"], "abcd")
        self.assertTrue(result["stderr_truncated"])

    def test_stdout_and_stderr_are_independent(self):
        result = execute_bash(
            "printf '123456'; printf 'abcdef' >&2",
            max_output_bytes=3,
        )
        self.assertEqual(result["stdout"], "123")
        self.assertEqual(result["stderr"], "abc")
        self.assertTrue(result["stdout_truncated"])
        self.assertTrue(result["stderr_truncated"])

    def test_timeout_preserves_partial_output(self):
        result = execute_bash(
            "printf 'START'; sleep 3",
            timeout_seconds=1,
        )
        self.assertTrue(result["timed_out"])
        self.assertIsNone(result["exit_code"])
        self.assertIn("START", result["stdout"])

    def test_same_source_can_be_executed_twice(self):
        source = "printf 'REPEAT_OK'"
        first = execute_bash(source)
        second = execute_bash(source)
        self.assertEqual(first["stdout"], "REPEAT_OK")
        self.assertEqual(second["stdout"], "REPEAT_OK")
        self.assertEqual(first["exit_code"], 0)
        self.assertEqual(second["exit_code"], 0)


if __name__ == "__main__":
    unittest.main()
