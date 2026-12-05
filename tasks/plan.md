# Implementation Plan: "N need you" count

## Overview

Add a status-line segment, `⚠ N need you`, giving the number of *other* agents (subagents and teammates) blocked on you right now: a permission prompt, or a tool that needs you (a question, a plan to approve). The session you're typing in never counts, since its prompt is already in front of you. The segment is hidden when the count is zero.

**Out of scope (decided 2026-11-25):** toasts for "agent done" and "agent needs you". Claude Code already sends its own notifications for these.

No SPEC.md exists. The requirements come from the request plus the plugin hooks API in `.claude-plugin/types/claude-code/index.d.ts`, checked in a live session (see "Spike findings").

## Signals (confirmed by the spike)

| Need | Signal |
|---|---|
| An agent starts waiting on you | `tool.check` whose verdict from `next(e)` is `decision: 'ask'`, with `e.approver === 'person'` and `e.agentId` set; keyed by `e.tool_use_id` |
| It stops waiting (allowed **or** denied) | `tool.call` for that `tool_use_id` settles (resolves or throws) |
| Safety net | that agent's `turn.complete`; the id missing from `$.agent.list()` or `completed/failed/killed` there |

Ruled out by the spike:
- `classic.PermissionRequest` and `classic.Notification` never reached a plugin in this setup.
- `AgentInfo.status` stays `running` while a prompt waits.
- `turn.step` isn't needed.

## What vanilla Claude Code already does

- **Notifications for "needs you".** Claude Code shows the permission prompt and alerts through your notification channel. It does not count how many agents are waiting.
- **Background agents.** In this build every Agent call ran in the background ("Async agent launched"), so your own session is often idle while a subagent waits on a prompt. That's the case the count is for.
- **Footer and agents view.** These list background tasks and each one's status (`running` even while it waits on a prompt). Nothing separates *blocked on you* from *running*.

## Architecture decisions

- **New pure module `hooks/lib/attention.ts`.** It holds a map of pending `tool_use_id → agentId`, with `asked`, `settled`, `agentEnded`, `prune(liveIds)` and `count` (distinct agent ids). There are no engine calls, so it's unit-tested in `spec/`, mirroring `alerts.ts`. `register.ts` only wires events into it.
- **The count is per agent, not per prompt.** Two pending prompts from one agent count as 1.
- **The current session never counts.** Checks without `agentId` are ignored.
- **Hooks are pure observers.** The `tool.check` hook returns the exact `next(e)` result, and the `tool.call` hook re-throws whatever `next` throws. Permission decisions are never altered.
- **No new setting.** The segment only appears when the count is above zero.
- **Idle teammates don't count.** A teammate waiting for a message is not waiting for you.

## Dependency graph

```
Task 0 spike ✔
   │
   └── Task 1  count + segment  ── attention.ts + tool.check/tool.call wiring + format.ts
          │
          └── Task 2  safety net: turn.complete + $.agent.list() on the minute tick
                 │
                 └── Task 3  README + version bump
```

## Task list

### Phase 0: De-risk
- [x] Task 0: Spike: log the real events and vanilla behavior

### Phase 1: Count
- [x] Task 1: `⚠ N need you` segment, driven by `tool.check` asks
- [x] Task 2: Safety net so the count never sticks

### Checkpoint A
- [ ] `bun run test` and `bun run typecheck` pass
- [ ] In `claude --plugin-dir .`: count goes to 1 on a subagent permission prompt, back to 0 on Yes and on No, and never stays stuck after a kill
- [ ] Human review

### Phase 2: Docs
- [ ] Task 3: README + version 0.3.0

### Checkpoint B: Complete
- [ ] All acceptance criteria met, `bun run validate` clean, ready for review

## Task details

### Task 0: Spike ✔ (2026-11-25)
See "Spike findings" below.

### Task 1: `⚠ N need you` segment, driven by `tool.check` asks ✔
**Done:** reads `⚠ 1 agent needs you` / `⚠ 2 agents need you` (chosen 2026-12-05: a bare number didn't say what it counts). Engine tests use `$.tool.check` directly, because the test harness doesn't pass `approver` on a `$.tool.call` and refuses an unanswerable ask at once. In the harness, a refused call may never reach plugin `tool.call` hooks, which is one more reason for Task 2's safety net.
**Description:** Create `attention.ts` with `emptyAttention()`, `asked(state, toolUseId, agentId)`, `settled(state, toolUseId)` and `count(state)`. In `register.ts`, add `on('tool.check')`: `const r = await next(e)`. If `r.decision === 'ask' && e.approver === 'person' && e.agentId && e.tool_use_id`, call `asked` and redraw; return `r` unchanged. Add `on('tool.call')`: run `next(e)` in a try/finally that calls `settled(e.tool_use_id)` and redraws when that id was pending. `line()` gets an `attention?: number` extra and appends `⚠ N need you` when N > 0, before `cache`.
**Acceptance criteria:**
- [ ] No segment at 0; `⚠ 1 need you`, `⚠ 2 need you` otherwise; two prompts from one agent count as 1
- [ ] Count drops when the call settles, whether allowed (resolves) or denied (error result or throw)
- [ ] An ask without `agentId` (current session), with no `approver: 'person'`, or an `allow`/`deny` verdict never counts
**Verification:** `spec/attention.spec.ts`, `spec/format.spec.ts`; `tests/register.test.ts` firing `tool.check` + `tool.call` and asserting `lines.at(-1)`; `bun run typecheck`
**Dependencies:** 0
**Files:** `hooks/lib/attention.ts`, `spec/attention.spec.ts`, `hooks/lib/format.ts`, `spec/format.spec.ts`, `hooks/register.ts`, `tests/register.test.ts`
**Scope:** M

### Task 2: Safety net so the count never sticks ✔
**Done:** `$.agent.list()` is only asked on the minute tick while something is waiting, so an idle session makes no extra calls.
**Description:** `agentEnded(state, agentId)` drops all of an agent's pending prompts; call it on `turn.complete` with that `agentId`. On the existing 60 s tick, `prune(state, live)` drops agents missing from `$.agent.list()` or whose status is `completed/failed/killed`.
**Acceptance criteria:**
- [ ] A killed agent stops counting within one tick
- [ ] A `$.agent.list()` failure leaves the count as it was (no throw, no draw failure)
**Verification:** spec + engine test using `mock.clock` advance and an `agent.list` stub
**Dependencies:** 1
**Files:** `hooks/lib/attention.ts`, `hooks/register.ts`, `spec/attention.spec.ts`, `tests/register.test.ts`
**Scope:** S

### Task 3: README + version 0.3.0
**Description:** Add the segment to "What you see" (an example line and a bullet), plus a short note that Claude Code still shows and alerts on the prompts and this segment adds the count. Bump `plugin.json` version.
**Acceptance criteria:**
- [ ] README examples match the real output strings in tests
- [ ] Vanilla overlap is stated plainly
**Verification:** Read-through; `bun run validate`
**Dependencies:** 2
**Files:** `README.md`, `.claude-plugin/plugin.json`
**Scope:** S

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| A plugin above us turns our `ask` into `allow` (or auto mode's classifier answers it) | Low | The call settles at once, so the count blips for under a second |
| A `tool.call` that never settles (process killed mid-prompt) | Low | Task 2: `turn.complete` and the minute tick |
| Teammates in a terminal pane run no loop here, so they're invisible | Low | Out of scope; documented |
| Early-access hooks API changes | Med | Logic in pure `attention.ts`; the wiring is thin |

## Open questions

None blocking. MCP elicitations aren't tool checks and won't count; they can be added later if wanted.

## Spike findings (Task 0)

Claude Code 2.1.331. Logger: throwaway plugin in `.spike/` (git-excluded, deleted after the spike), run with `claude --plugin-dir .spike`.

### Headless run 1: one foreground subagent, no tools

| Observation | Consequence |
|---|---|
| Main-loop `turn.*` events carry no `agentId`; a subagent's do | Current session excluded by `agentId` ✔ |
| `$.agent.list()` showed the subagent `running`, then `completed`, then dropped it | "Missing or ended → prune" is sound ✔ |
| `classic.SubagentStop` was answered by another installed plugin (`cc-plugin-sec-default`) before reaching ours | Classic events can be cut off above us |

### Interactive run 1: log lost
The log of steps 1–3 was wiped when the second session started (an `rm -f` in the instructions). Transcripts show every subagent ran in the background. In your own session, a `touch` hit a prompt, yet no `classic.PermissionRequest` or `classic.Notification` was logged.

### Headless run 2: `tool.check` + `tool.call`
`tool.check` → `ask` with `agentId` for the subagent, without it for the main loop. No `approver` (nobody can be asked in `-p`). `tool.call` start → check → end share one `tool_use_id`.

### Interactive run 2 (2026-11-25, `--permission-mode default`)

| Step | `tool.check` | `tool.call` end | Gap |
|---|---|---|---|
| Subagent `touch spike-a.txt`, answered **Yes** | `ask`, `approver: 'person'`, `agentId: a8aab849…` (08:09:49) | 08:09:53, ok | 4 s, your answer |
| Subagent `touch spike-b.txt`, answered **No** | `ask`, `approver: 'person'`, `agentId: a56ba186…` (08:10:21) | 08:10:36, `error: true` | 15 s, your answer |

- While each prompt waited, `$.agent.list()` reported `running`.
- The main loop's turn had already ended (background agents).
- No classic events fired at all.
