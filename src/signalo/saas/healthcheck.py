"""Worker liveness probe for Docker/Compose.

The probe treats a recent Redis heartbeat key as healthy. It never prints the
Redis URL or any configuration value.
"""

from __future__ import annotations

import json
import os
import sys
from typing import Mapping

from signalo.saas.settings import Settings
from signalo.saas.streams import StreamsClient


def check_health(
    settings: Settings,
    streams: StreamsClient | None = None,
) -> tuple[int, dict[str, str]]:
    """Return an exit code and a safe JSON-serializable body."""

    own_client = streams is None
    client = streams or StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    try:
        if not client.ping():
            return 1, {
                "status": "unhealthy",
                "reason": "redis ping failed",
            }
        heartbeat = client.get(settings.heartbeat_key)
    except Exception as exc:
        return 1, {
            "status": "unhealthy",
            "reason": f"redis_error:{type(exc).__name__}",
        }
    finally:
        if own_client:
            try:
                client.close()
            except Exception:
                pass

    if heartbeat is None:
        return 1, {
            "status": "unhealthy",
            "reason": "heartbeat missing",
        }
    return 0, {"status": "ok"}


def main(
    env: Mapping[str, str] | None = None,
    streams: StreamsClient | None = None,
) -> int:
    source = os.environ if env is None else env
    try:
        settings = Settings.from_env(source)
    except ValueError:
        print(
            json.dumps(
                {"status": "error", "reason": "invalid configuration"},
                separators=(",", ":"),
            )
        )
        return 2

    code, body = check_health(settings, streams=streams)
    print(json.dumps(body, ensure_ascii=False, separators=(",", ":")))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
