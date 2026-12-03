"""One-request stdin/stdout CLI for local development and manual testing."""

from __future__ import annotations

import argparse
import json
import sys

from .config import ConfigurationError, load_dispatcher
from .protocol import MAX_REQUEST_BYTES


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="ChatGPT Local Bridge PC read-only test CLI")
    parser.add_argument("--config", required=True, help="Path to private bridge.yaml")
    args = parser.parse_args(argv)

    try:
        dispatcher = load_dispatcher(args.config)
        request = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
        if len(request) > MAX_REQUEST_BYTES:
            print(json.dumps({
                "protocol": "clb/1", "type": "RESPONSE", "request_id": None,
                "status": "REJECTED", "decision": "DENY", "result": None,
                "error": {"code": "INVALID_REQUEST", "message": "Request exceeds configured size limit"}
            }), file=sys.stdout)
            return 2
        response = dispatcher.handle(request)
        print(json.dumps(response, ensure_ascii=False))
        return 0 if response["status"] in {"COMPLETED", "WAITING_APPROVAL"} else 1
    except ConfigurationError as exc:
        print(f"CLB configuration error: {exc}", file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"CLB local I/O error (request not returned): {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
