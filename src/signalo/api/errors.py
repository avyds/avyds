"""Client-safe HTTP errors for the legacy FastAPI apps (#37).

Convention shared by ``app.py``, ``api/*.py`` and ``strategies/*/api.py``:

* 4xx responses carry a fixed short detail -- or a field-level message from
  :class:`signalo.core.errors.ClientInputError` -- and never ``str(exc)``
  verbatim, because exception text can embed absolute paths or traceback
  fragments.
* 5xx responses carry the generic ``internal error`` detail.
* The real exception is always logged server-side with
  ``logging.exception`` (message + traceback + context).
* Pydantic's own 422 validation bodies are safe and pass through unchanged.
"""
from __future__ import annotations

import logging
from typing import Any

from fastapi import HTTPException

from signalo.core.errors import ClientInputError

LOG = logging.getLogger(__name__)

INTERNAL_ERROR = "internal error"
INVALID_INPUT = "invalid input"
INVALID_PATH = "path is outside the allowed directory"


def log_exception(context: str, exc: BaseException) -> None:
    """Log ``exc`` with its traceback; call only from an ``except`` block."""
    LOG.exception("%s failed (%s)", context, type(exc).__name__)


def sanitized_http_error(
    exc: BaseException,
    *,
    context: str,
    status_code: int,
    detail: Any = None,
) -> HTTPException:
    """Log ``exc`` and build an :class:`HTTPException` with a safe detail.

    ``detail`` must be a fixed string or a safe structure -- never pass
    ``str(exc)`` here. Use :func:`input_error` for validated client input.
    """
    log_exception(context, exc)
    if detail is None:
        detail = INTERNAL_ERROR if status_code >= 500 else INVALID_INPUT
    return HTTPException(status_code=status_code, detail=detail)


def input_error(
    exc: BaseException,
    *,
    context: str,
    status_code: int = 422,
    detail: Any = None,
) -> HTTPException:
    """Build a 4xx error for invalid client input.

    Only :class:`ClientInputError` messages are considered safe to expose;
    every other exception is logged and replaced by ``INVALID_INPUT``.
    """
    log_exception(context, exc)
    if detail is not None:
        return HTTPException(status_code=status_code, detail=detail)
    safe = str(exc) if isinstance(exc, ClientInputError) else INVALID_INPUT
    return HTTPException(status_code=status_code, detail=safe)
