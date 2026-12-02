---
date: 2026-12-02
pr: pending
feature: Hermes Agent 0.23 compatibility — turn flush dedup + session title wiring
impact: No chat protocol change. The bridge no longer double-persists the pre-persisted user row on Hermes ≥0.23 (staged via `agent._pending_cli_user_message` with the `_db_persisted` marker and `_row_id`, plus the `persist_user_message` run kwarg), and session titles now come from the upstream `_on_session_title` hook so the Web UI shows the same title as the CLI/gateway.
---

Upstream hermes-agent v0.22.7 → v0.23.5 changes that the bridge adapts to:

- `agent.title_generator.maybe_auto_title` changed signature: the 4th
  positional parameter became `conversation_history`; upstream now titles
  sessions itself at turn start and reports through the agent's
  `_on_session_title(title, source)` hook (see
  `agent/turn_context.py::_maybe_title_session_at_turn_start`). The bridge
  installs that hook per session (`_install_session_title_callback`) and keeps
  a post-run fallback only for older runtimes, called with the new kwargs.
- `hermes_state.SessionDB.get_session_title` was dropped from the compat door;
  `get_session(session_id)["title"]` is the same value
  (`_session_title_from_db` handles both).
- Upstream flush now adopts a staged `_pending_cli_user_message` dict and
  skips rows carrying `_db_persisted` (`persistence/conversation/messages.py`,
  `DB_PERSISTED_MARKER_KEY`); `run_conversation` gained a
  `persist_user_message` kwarg naming the durable transcript text. The bridge
  stages the row it pre-persisted (`_stage_agent_user_message`) so the
  turn-end flush no longer writes a second copy of the user message.
- `plugins.ts`: portable `plugin.json` Agent Plugin packages are enumerated
  alongside `plugin.yaml` manifests (mirroring upstream
  `plugins_manifest.py::portable_plugin_manifest`), author mappings render as
  their display name, and dunder/foreign-harness dirs are skipped like
  upstream `plugins_discovery.py::is_skipped_plugin_dir`.
- `SessionDbHolder` no longer opens `hermes_state.SessionDB` directly. The
  bridge's session database access now goes through
  `python/session_db_adapter.py`: on Hermes ≥0.23.3 (where
  `persistence_assembly` exists) it opens the store natively via
  `open_persistence(profile_scope(home=...), eager=True)` and exposes the
  six bridge call shapes (`create_session`/`get_session`/
  `set_session_title`/`get_session_title`/`append_message`/`get_messages`)
  mirroring the v0.27.0-compatible surface, so the removal of the
  `hermes_state` compat door in v0.27.0 no longer breaks the bridge. On
  older runtimes the adapter falls back to the compat door unchanged.
  When the adapter is native, `AgentPool.get_or_create` also passes the raw
  persistence handle to `AIAgent(persistence=...)` (v0.23.3+ kwarg; omitted
  on older runtimes whose `AIAgent.__init__` rejects it) and the fallback
  title path passes `persistence=` to `maybe_auto_title`, matching upstream
  gateway wiring so LLM title upgrades write through
  `sessions.set_auto_title` instead of the fail-closed stand-in path.
