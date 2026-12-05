# Todo: "N need you" count

See `tasks/plan.md` for details and acceptance criteria. Toasts are out of scope.

## Phase 0: De-risk
- [x] Task 0: Spike: `tool.check` ask (`approver: 'person'`, `agentId`) → `tool.call` settles is the signal; classic events don't reach us (findings in plan.md)

## Phase 1: Count
- [x] Task 1: `⚠ N agents need you` segment (`attention.ts` + `tool.check`/`tool.call` wiring + `format.ts`); subagents and teammates only, the current session never counts
- [ ] Task 2: Safety net: clear on the agent's `turn.complete` and prune against `$.agent.list()` on the 60 s tick

### Checkpoint A
- [ ] `bun run test` + `bun run typecheck` pass
- [ ] Manual: count rises on a prompt, falls when answered or denied, never stuck after a kill
- [ ] Human review

## Phase 2: Docs
- [ ] Task 3: README (segment, vanilla-overlap note) + bump to 0.3.0

### Checkpoint B
- [ ] All acceptance criteria met, `bun run validate` clean
