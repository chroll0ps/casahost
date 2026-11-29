package com.casahost.backend.ai;

/** Safe assistant principal classification; credentials are intentionally absent. */
public enum AssistantPrincipalType {
    OWNER,
    VIP_OWNER,
    FAMILY_MEMBER,
    GUEST,
    ADMINISTRATOR,
    SERVICE,
    UNKNOWN
}
