import unittest

from bridge.code_block_parser import CodeBlockParseError, parse_code_blocks


class CodeBlockParserTests(unittest.TestCase):
    def test_extracts_valid_block_and_ignores_surrounding_text(self):
        page = (
            "Intro text\n"
            "CLB-CODE-BEGIN | CLB-INIT-0001\n"
            "echo hello\n"
            "printf 'world'\n"
            "CLB-CODE-END | CLB-INIT-0001\n"
            "Footer text"
        )
        blocks = parse_code_blocks(page)
        self.assertEqual(len(blocks), 1)
        self.assertEqual(blocks[0].block_id, "CLB-INIT-0001")
        self.assertEqual(blocks[0].content, "echo hello\nprintf 'world'")

    def test_extracts_multiple_blocks_in_page_order(self):
        page = (
            "CLB-CODE-BEGIN | CLB-ONE\na\nCLB-CODE-END | CLB-ONE\n"
            "between\n"
            "CLB-CODE-BEGIN | CLB-TWO\nb\nCLB-CODE-END | CLB-TWO"
        )
        blocks = parse_code_blocks(page)
        self.assertEqual([item.block_id for item in blocks], ["CLB-ONE", "CLB-TWO"])
        self.assertEqual([item.content for item in blocks], ["a", "b"])

    def test_rejects_mismatched_ids(self):
        page = "CLB-CODE-BEGIN | CLB-ONE\nx\nCLB-CODE-END | CLB-TWO"
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks(page)

    def test_rejects_missing_end_marker(self):
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks("CLB-CODE-BEGIN | CLB-ONE\nx")

    def test_rejects_unmatched_end_marker(self):
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks("CLB-CODE-END | CLB-ONE")

    def test_rejects_nested_blocks(self):
        page = (
            "CLB-CODE-BEGIN | CLB-ONE\n"
            "CLB-CODE-BEGIN | CLB-TWO\n"
            "CLB-CODE-END | CLB-TWO\n"
            "CLB-CODE-END | CLB-ONE"
        )
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks(page)

    def test_rejects_duplicate_ids(self):
        page = (
            "CLB-CODE-BEGIN | CLB-ONE\na\nCLB-CODE-END | CLB-ONE\n"
            "CLB-CODE-BEGIN | CLB-ONE\nb\nCLB-CODE-END | CLB-ONE"
        )
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks(page)

    def test_rejects_malformed_marker_line(self):
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks("CLB-CODE-BEGIN | ../bad\nx\nCLB-CODE-END | ../bad")

    def test_accepts_invisible_unicode_characters_in_marker_lines(self):
        page = (
            "\\ufeffCLB-CODE-BEGIN\u200b ｜ CLB-UNICODE-0001\n"
            "echo hello\n"
            "CLB-CODE-END ｜ CLB-UNICODE-0001"
        )
        blocks = parse_code_blocks(page)
        self.assertEqual(len(blocks), 1)
        self.assertEqual(blocks[0].block_id, "CLB-UNICODE-0001")
        self.assertEqual(blocks[0].content, "echo hello")

    def test_enforces_block_size_limit(self):
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks(
                "CLB-CODE-BEGIN | CLB-ONE\n12345\nCLB-CODE-END | CLB-ONE",
                max_block_chars=4,
            )

    def test_enforces_block_count_limit(self):
        page = (
            "CLB-CODE-BEGIN | CLB-ONE\na\nCLB-CODE-END | CLB-ONE\n"
            "CLB-CODE-BEGIN | CLB-TWO\nb\nCLB-CODE-END | CLB-TWO"
        )
        with self.assertRaises(CodeBlockParseError):
            parse_code_blocks(page, max_blocks=1)

    def test_rejects_non_string_input_and_invalid_limits(self):
        with self.assertRaises(TypeError):
            parse_code_blocks(None)
        with self.assertRaises(ValueError):
            parse_code_blocks("", max_block_chars=0)


if __name__ == "__main__":
    unittest.main()
