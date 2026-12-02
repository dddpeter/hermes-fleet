"""Session-store access for the bridge across Hermes runtime generations.

Upstream hermes-agent v0.23.3 moved session storage behind ``persistence_assembly``;
the ``hermes_state.SessionDB`` compat door keeps working but is scheduled for removal
in v0.27.0. This module opens the profile store through the newest interface the
running agent ships and exposes the narrow method surface the bridge consumes
(``create_session`` / ``get_messages`` / ``append_message`` / ``get_session`` /
``set_session_title`` / ``get_session_title``), mirroring the shapes the compat door
returns so callers do not care which interface is underneath.

When the native interface is active, ``native_persistence`` exposes the underlying
``Persistence`` handle so the pool can hand the very same handle to ``AIAgent`` via
``persistence=`` (the agent aliases it onto ``session_db`` since v0.23.3) and
``title_generator.maybe_auto_title`` via ``persistence=``; the agent then runs on the
store branches instead of the compat door.

All upstream imports stay function-local: this module must stay importable without
the agent runtime on ``sys.path`` (the test harness loads the bridge with fakes).
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Optional

_log = logging.getLogger(__name__)

_NATIVE_SUPPORTED: Optional[bool] = None


def native_supported() -> bool:
    """True when the running agent ships ``persistence_assembly`` (v0.23.3+)."""
    global _NATIVE_SUPPORTED
    if _NATIVE_SUPPORTED is None:
        try:
            import persistence_assembly  # noqa: F401
        except ImportError:
            _NATIVE_SUPPORTED = False
        except Exception as exc:  # half-broken install: log it, still fall back
            _log.warning("persistence_assembly import failed (%s); using compat door", exc)
            _NATIVE_SUPPORTED = False
        else:
            _NATIVE_SUPPORTED = True
    return _NATIVE_SUPPORTED


def open_session_db(db_path: Path):
    """Open the profile store behind ``db_path`` on the newest interface available.

    Returns a ``SessionDbAdapter`` on v0.23.3+ runtimes, else the deprecated
    ``hermes_state.SessionDB`` compat door. Raises when the store cannot be opened;
    the caller records ``error`` and keeps working without a db.
    """
    if native_supported():
        return SessionDbAdapter(db_path)
    from hermes_state import SessionDB

    return SessionDB(db_path=db_path)


class SessionDbAdapter:
    """Bridge façade over one native ``persistence_assembly`` store handle.

    Mirrors the ``hermes_state.SessionDB`` method shapes the bridge consumes; the
    extra ``db_path`` / ``native_persistence`` attributes let the pool wire the same
    handle into ``AIAgent(persistence=...)`` and let the session-search tool fall
    back to a reader when no persistence handle is available.
    """

    def __init__(self, db_path: Path) -> None:
        from persistence_assembly import open_persistence, profile_scope

        self.db_path = Path(db_path)
        # The door only opens a profile's state.db; keep the same contract here.
        if self.db_path.name != "state.db":
            raise ValueError(
                "SessionDbAdapter opens a profile's state.db only, not "
                f"{db_path!r}; pass the profile folder's state.db path"
            )
        self._persistence = open_persistence(profile_scope(home=self.db_path.parent), eager=True)

    @property
    def native_persistence(self) -> Any:
        """The underlying ``Persistence`` handle, for ``persistence=`` wiring."""
        return self._persistence

    @property
    def read_only(self) -> bool:
        return bool(getattr(self._persistence, "read_only", False))

    def close(self) -> None:
        """Release the store handle. The pool keeps adapters for the process
        lifetime (same as the old compat-door cache), so nothing calls this in
        production today; it exists for tests and future holder teardowns.
        After close, method calls raise on the closed handle (no door-style
        reopen with warning)."""
        close = getattr(self._persistence, "close", None)
        if callable(close):
            close()

    # -- sessions -------------------------------------------------------------------------

    def create_session(self, session_id: str, source: str, **kwargs: Any) -> str:
        from persistence.conversation.sessions import NewSession

        origin_json = kwargs.pop("origin_json", None)
        if origin_json is not None:
            kwargs["origin"] = json.loads(origin_json)
        return self._persistence.sessions.create(NewSession(session_id=session_id, source=source, **kwargs))

    def get_session(self, session_id: str) -> Optional[dict[str, Any]]:
        record = self._persistence.sessions.get(session_id)
        return None if record is None else record.as_session_row()

    def set_session_title(self, session_id: str, title: str) -> bool:
        return self._persistence.sessions.set_title(session_id, title)

    def get_session_title(self, session_id: str) -> Optional[str]:
        """Return the stored title, or ``None`` when the session has none."""
        get_title = getattr(self._persistence.sessions, "get_title", None)
        if callable(get_title):
            return get_title(session_id)
        row = self.get_session(session_id)
        return None if not isinstance(row, dict) else row.get("title")

    # -- messages -------------------------------------------------------------------------

    def append_message(
        self, session_id: str, role: str, content: Any = None, tool_name: Optional[str] = None,
        tool_calls: Any = None, tool_call_id: Optional[str] = None, token_count: Optional[int] = None,
        finish_reason: Optional[str] = None, reasoning: Optional[str] = None,
        reasoning_content: Optional[str] = None, reasoning_details: Any = None,
        codex_reasoning_items: Any = None, codex_message_items: Any = None,
        platform_message_id: Optional[str] = None, observed: bool = False,
        effect_disposition: Optional[str] = None, _compressed_summary: bool = False, timestamp: Any = None,
        api_content: Optional[str] = None, display_kind: Optional[str] = None,
        display_metadata: Optional[dict[str, Any]] = None, compression_lock_holder: Optional[str] = None,
        turn_lease_holder: Optional[str] = None, turn_lease_ttl_seconds: float = 300.0,
        message_uid: Optional[str] = None,
    ) -> int:
        from persistence.conversation.messages import NewMessage

        message = dict(
            role=role, content=content, tool_name=tool_name, tool_calls=tool_calls, tool_call_id=tool_call_id,
            token_count=token_count, finish_reason=finish_reason, reasoning=reasoning,
            reasoning_content=reasoning_content, reasoning_details=reasoning_details,
            codex_reasoning_items=codex_reasoning_items, codex_message_items=codex_message_items,
            platform_message_id=platform_message_id, observed=observed, effect_disposition=effect_disposition,
            _compressed_summary=_compressed_summary, timestamp=timestamp, api_content=api_content,
            display_kind=display_kind, display_metadata=display_metadata, message_uid=message_uid)
        return int(self._persistence.messages.append(
            session_id, NewMessage.from_live(message), turn_lease_holder=turn_lease_holder,
            turn_lease_ttl_seconds=turn_lease_ttl_seconds))

    def get_messages(
        self, session_id: str, include_inactive: bool = False, include_compacted: bool = False,
        limit: Optional[int] = None, offset: int = 0, latest: bool = False, after_id: Optional[int] = None,
        include_ancestors: bool = False,
    ) -> list[dict[str, Any]]:
        from persistence.conversation.messages import TranscriptRead, TranscriptView

        if include_inactive:
            view = TranscriptView.ALL
        else:
            view = TranscriptView.DISPLAY if include_compacted else TranscriptView.ACTIVE
        request = TranscriptRead(view=view, limit=limit, offset=offset, latest=latest,
                                 after_id=after_id, include_lineage=include_ancestors)
        return [row.as_wire_row() for row in self._persistence.messages.read_transcript(session_id, request)]
