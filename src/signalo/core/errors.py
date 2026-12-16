"""Shared exception types for client-input validation (#37)."""
from __future__ import annotations


class ClientInputError(ValueError):
    """Invalid client input whose message is safe to return to API clients.

    Messages must stay field-level and must never embed filesystem paths,
    exception chains or traceback fragments. API adapters may expose
    ``str(exc)`` for this type only; every other exception is logged
    server-side and replaced with a generic detail.
    """
