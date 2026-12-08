"""Local authorization policy. Client-supplied approval fields are ignored."""

AUTO_ALLOW = frozenset({
    "PING", "LIST_FILES", "READ_FILE", "SYSTEM_STATUS", "PROCESS_CODE_BLOCK_PAGE", "EXECUTE_CODE_BLOCK",
})
REQUIRE_APPROVAL = frozenset({
    "WRITE_FILE", "EDIT_FILE", "APPLY_PATCH", "DELETE_FILE",
    "BUILD", "FLASH", "DEPLOY", "RESTART_SERVICE", "GOOSE_SCENARIO",
})
DENY = frozenset({"EXECUTE_RAW_SHELL", "MODIFY_POLICY", "DISABLE_SECURITY"})


def decide(operation: str) -> str:
    if operation in DENY:
        return "DENY"
    if operation in AUTO_ALLOW:
        return "AUTO_ALLOW"
    if operation in REQUIRE_APPROVAL:
        return "REQUIRE_APPROVAL"
    return "DENY"
