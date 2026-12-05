# Todo: "N sessions need you" count

See `tasks/plan.md`, especially "Revision 2" at the top. Toasts are out of scope.

## Done
- [x] Task 0: Spike: `tool.check` ask (`approver: 'person'`) → `tool.call` settles is the signal; classic events don't reach us
- [x] Task 1: Pending-prompt tracking + segment (reused by Revision 2)
- [x] Task 2: Safety net: ended turn / `$.agent.list()` prune (reused by Revision 2)
- [x] Checkpoint A (original): segment drawn but hidden behind the permission dialog, so the design was revised

## Revision 2: other sessions
- [x] Task 4: Publish this session's waiting state: `wait:<sessionId>` in `$.store` while any prompt (main or subagent) waits; refresh every 15 s; delete on last settle, safety-net clear and `session.end`; follows the new id after `/clear`; this session's own prompts no longer shown
- [x] Task 5: Count other sessions: 5 s poll of `wait:*` (not own, not older than 45 s); `⚠ 1 session needs you` / `⚠ N sessions need you`; stale or malformed marks are cleared

### Checkpoint B
- [x] `bun run test` + `bun run typecheck` + `bun run validate` pass
- [x] Manual, two terminals with `claude --plugin-dir .`: B's prompt shows `⚠ 1 session needs you` in A within ~5 s; it clears when answered and within ~45 s if B is closed mid-prompt (appearing confirmed by the user 2026-12-05; clearing on answer and the 45 s crash case are covered by tests, not hand-checked; B needs `--permission-mode default`, since the user's default auto mode approves most commands without asking)
- [ ] Human review

## Docs
- [ ] Task 3: README (segment, vanilla-overlap note) + bump to 0.3.0
