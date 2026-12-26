# OpenCode v2 support

## Scope

Add a native OpenCode v2 server + TUI plugin beside the existing Claude Code plugin. Keep `hooks/register.ts` and the Claude installation unchanged, and reuse the pure calculations in `hooks/lib/`.

### Phase 1: native adapter
- [x] Verify the v2 server, TUI, RPC, usage, and permission APIs against the current documentation.
- [x] Convert OpenCode context usage, Go limits, Console budgets, and session cost into the shared reading model.
- [x] Keep unsupported provider-specific limits hidden rather than guessing at them.
- [x] Preserve the monthly Go limit and provider-specific cache TTL without changing Claude's output.

### Phase 2: lifecycle and UI
- [x] TUI owns coalesced usage refreshes and per-session histories; server RPC owns the heartbeat-backed waiting-session registry.
- [x] TUI renders into `prompt.footer.status`, excludes the current session from the waiting count, and shows alerts.
- [x] Refresh on turn/usage/compaction/permission events and once a minute; serialize updates and retain the last successful reading on failure.
- [x] Stop timers, event subscriptions, and owned registry entries during cleanup.

### Phase 3: verification and documentation
- [x] Unit tests cover adapters, limits, cache TTL, waiting-session counting, and status formatting.
- [x] Run the complete Bun test suite and an independent OpenCode TypeScript check.
- [x] Smoke-test loading the local plugin with a private OpenCode server without changing user configuration.
- [x] Document local installation, settings, supported data, experimental APIs, and provider limitations.

### Verification (2026-12-20)
- 81 Bun unit tests and 24 Claude Code integration tests pass.
- OpenCode-specific TypeScript check and Claude plugin validation pass.
- OpenCode v2.6.5 reports the local plugin active with server, TUI, and RPC features.
- Live RPC heartbeat, watch, session replacement, and leave behavior verified with an isolated server.
- Terminal rendering and provider-specific live account readings remain to be hand-checked; provider payloads are covered by mocks.

## Boundaries

- OpenCode Go and Console limits are supported; no universal limit data exists for other providers.
- Cost is the connected server's daily aggregate, not a claim about other OpenCode installations or tools.
- `mem` means loaded instruction files in OpenCode. Skills come from the context-usage breakdown.
- The context-usage API is experimental in v2.6.5; its response conversion stays in `opencode/readings.ts`.
- `package.json` remains private; local directory loading is the delivery mechanism for this change, not an implicit npm publication.
