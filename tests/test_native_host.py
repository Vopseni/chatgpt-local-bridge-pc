import io
import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from subprocess import CompletedProcess

from native_host.host import (
    HostConfig,
    HostError,
    error_response,
    invoke_wsl,
    load_config,
    read_native_message,
    serve,
    write_native_message,
)


class NativeHostTests(unittest.TestCase):
    def config(self):
        return HostConfig(
            wsl_distribution="Ubuntu-22.04",
            wsl_project_dir="/home/test/clb",
            wsl_python="/home/test/clb/.venv/bin/python",
            wsl_config="/home/test/clb/config/bridge.yaml",
            timeout_seconds=125,
        )

    def test_native_message_round_trip(self):
        payload = b'{"type":"REQUEST"}'
        stream = io.BytesIO()
        write_native_message(stream, payload)
        stream.seek(0)
        self.assertEqual(read_native_message(stream), payload)
        self.assertIsNone(read_native_message(stream))

    def test_rejects_incomplete_header(self):
        with self.assertRaises(HostError):
            read_native_message(io.BytesIO(b"\x01\x00"))

    def test_rejects_oversized_frame(self):
        stream = io.BytesIO(struct.pack("<I", 262_145))
        with self.assertRaises(HostError):
            read_native_message(stream)

    def test_config_requires_exact_fields_and_absolute_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "host.json"
            path.write_text(json.dumps({
                "wsl_distribution": "Ubuntu-22.04",
                "wsl_project_dir": "relative",
                "wsl_python": "/usr/bin/python",
                "wsl_config": "/tmp/bridge.yaml",
                "timeout_seconds": 125,
            }), encoding="utf-8")
            with self.assertRaises(HostError):
                load_config(path)

    def test_valid_config(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "host.json"
            path.write_text(json.dumps({
                "wsl_distribution": "Ubuntu-22.04",
                "wsl_project_dir": "/home/test/clb",
                "wsl_python": "/home/test/clb/.venv/bin/python",
                "wsl_config": "/home/test/clb/config/bridge.yaml",
                "timeout_seconds": 125,
            }), encoding="utf-8")
            self.assertEqual(load_config(path).wsl_distribution, "Ubuntu-22.04")

    @patch("native_host.host.subprocess.run")
    def test_invokes_only_fixed_wsl_command_without_shell(self, run):
        response = {
            "protocol": "clb/1", "type": "RESPONSE", "request_id": "id",
            "status": "COMPLETED", "decision": "AUTO_ALLOW",
            "result": {"pong": True}, "error": None,
        }
        run.return_value = CompletedProcess([], 0, json.dumps(response).encode(), b"")
        request = b'{"protocol":"clb/1","type":"REQUEST","request_id":"id","operation":"PING","target":{},"arguments":{}}'
        result = invoke_wsl(request, self.config())
        self.assertEqual(json.loads(result)["result"]["pong"], True)
        args, kwargs = run.call_args
        self.assertEqual(args[0], [
            "wsl.exe", "--distribution", "Ubuntu-22.04",
            "--cd", "/home/test/clb",
            "--exec", "/home/test/clb/.venv/bin/python",
            "-m", "bridge.cli", "--config", "/home/test/clb/config/bridge.yaml",
        ])
        self.assertFalse(kwargs["shell"])
        self.assertEqual(kwargs["input"], request)


    @patch("native_host.host.subprocess.run")
    def test_rejects_mismatched_response_request_id(self, run):
        response = {
            "protocol": "clb/1", "type": "RESPONSE", "request_id": "other-id",
            "status": "COMPLETED", "decision": "AUTO_ALLOW",
            "result": {"pong": True}, "error": None,
        }
        run.return_value = CompletedProcess([], 0, json.dumps(response).encode(), b"")
        request = b'{"protocol":"clb/1","type":"REQUEST","request_id":"expected-id","operation":"PING","target":{},"arguments":{}}'
        with self.assertRaises(HostError):
            invoke_wsl(request, self.config())

    @patch("native_host.host.subprocess.run")
    def test_rejects_non_object_request_before_wsl(self, run):
        with self.assertRaises(HostError):
            invoke_wsl(b"[]", self.config())
        run.assert_not_called()

    @patch("native_host.host.invoke_wsl")
    def test_serve_frames_response(self, invoke):
        request = b'{"request_id":"123","operation":"PING"}'
        response = error_response("123", "NATIVE_HOST_ERROR", "test")
        invoke.side_effect = HostError("test")
        source = io.BytesIO(struct.pack("<I", len(request)) + request)
        sink = io.BytesIO()
        self.assertEqual(serve(source, sink, self.config()), 0)
        sink.seek(0)
        self.assertEqual(read_native_message(sink), response)

    def test_error_response_is_protocol_response(self):
        value = json.loads(error_response("abc", "ERR", "failed"))
        self.assertEqual(value["type"], "RESPONSE")
        self.assertEqual(value["request_id"], "abc")
        self.assertEqual(value["decision"], "DENY")


if __name__ == "__main__":
    unittest.main()
