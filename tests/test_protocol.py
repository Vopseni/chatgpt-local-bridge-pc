import json
import unittest
import uuid

from bridge.protocol import ProtocolError, parse_request


class ProtocolTests(unittest.TestCase):
    def request(self):
        return {
            "protocol": "clb/1",
            "type": "REQUEST",
            "request_id": str(uuid.uuid4()),
            "operation": "PING",
            "target": {},
            "arguments": {},
        }

    def test_valid_request(self):
        self.assertEqual(parse_request(json.dumps(self.request()))["operation"], "PING")

    def test_rejects_invalid_json(self):
        with self.assertRaises(ProtocolError):
            parse_request("{not-json")

    def test_rejects_oversized_request(self):
        with self.assertRaises(ProtocolError):
            parse_request(" " * 20, max_bytes=10)

    def test_rejects_non_uuid(self):
        request = self.request()
        request["request_id"] = "not-a-uuid"
        with self.assertRaises(ProtocolError):
            parse_request(json.dumps(request))

    def test_rejects_unknown_fields(self):
        request = self.request()
        request["execute"] = "whoami"
        with self.assertRaises(ProtocolError):
            parse_request(json.dumps(request))


if __name__ == "__main__":
    unittest.main()
