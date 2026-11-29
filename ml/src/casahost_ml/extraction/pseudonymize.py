from __future__ import annotations

import hashlib
import hmac


def pseudonym(kind: str, value: int | str, key: str | None = None) -> str:
    """Return a stable dataset identifier without exporting operational IDs.

    Deployments may provide an HMAC key. Local discovery remains deterministic
    without one using a versioned namespace hash; no credential is embedded.
    """
    message = f"casahost-ml-pseudo-v1|{kind}|{value}".encode("utf-8")
    if key:
        digest = hmac.new(key.encode("utf-8"), message, hashlib.sha256).hexdigest()
    else:
        digest = hashlib.sha256(message).hexdigest()
    return f"{kind[:3].lower()}_{digest[:24]}"
