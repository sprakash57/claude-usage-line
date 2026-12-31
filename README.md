<p align="center">
  <img src=".claude-plugin/icon.png" alt="" width="112">
</p>

<h1 align="center">usage-line</h1>

<p align="center">
  <b>Don't get caught out by a Claude Code limit.</b><br>
  Your 5-hour, weekly, compaction, spend and prompt-cache limits sit in the status line, each with its own traffic light.
</p>

<p align="center">
  <!-- downloads:start --><img alt="downloads: 763" title="git clones since 2026-10-28" src="https://img.shields.io/badge/downloads-763-blue"><!-- downloads:end -->
  <img alt="version" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fsprakash57%2Fclaude-usage-line%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=orange">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-d97757">
  <img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-green">
</p>

<p align="center">
  <code>/plugin install usage-line --marketplace sprakash57/claude-usage-line</code>
</p>

- 🚦 **See it at a glance:** green, amber or red for every limit, so you know when to slow down before you're cut off.
- ⏱️ **Know what's coming:** when a limit turns amber, it shows the reset time, and in the red, roughly how many turns you have left.
- 💸 **Keep the prompt cache warm:** shows how long the cache stays warm, so you can reply before your next turn costs full price.
- 🙋 **See when another session waits on you:** a session stuck on a permission prompt in another terminal shows up in this one's line.
- 🔒 **Runs on your machine:** no extra API calls, no telemetry. Refreshes after every turn and every minute.

## What you see

A typical line, when everything is fine:

```
🟢 5h 6% · 🟢 wk 13% · 🟢 compact 3% · 🟢 cache 97% 58m · 72 skills · 0 mem
```

Read it left to right:

| Part | What it tells you |
|---|---|
| `🟢 5h 6%` | You've used 6% of your 5-hour limit. |
| `🟢 wk 13%` | You've used 13% of your weekly limit. |
| `🟢 compact 3%` | The conversation is 3% of the way to auto-compaction. |
| `🟢 cache 97% 58m` | 97% of your last reply came from the prompt cache, which stays warm for 58 more minutes. Reply within that time to keep turns cheap. |
| `72 skills · 0 mem` | 72 skills and no memory files are loaded. |

Every number has its own light: 🟢 fine, 🟡 getting close, 🔴 close to the limit, ⚪ no reading yet.

### When something needs your attention

| You see | What it means |
|---|---|
| `🟡 5h 72% · resets 01:10 (3h10m)` | A limit is getting close. The line adds when it resets: at 01:10, in 3 hours 10 minutes. |
| `🔴 5h 94% ↑10 · resets 14:30 (47m) · ~3 turns` | You're close to the limit. `↑10` means you're 10 points ahead of an even pace, so you're using it too fast, and `~3 turns` is roughly how many turns you have left. |
| `⚠ 1 session needs you` | Another Claude Code session is waiting for you to answer a permission prompt. |
| `⚪ 5h – · ⚪ wk –` | No reading yet. It fills in after the first reply. |

### With an API key

There are no 5-hour or weekly limits on an API key, so the line shows what you've spent today instead:

| You see | What it means |
|---|---|
| `🟢 compact 6% · $7.40 today` | You've spent $7.40 today across all your sessions. |
| `🟢 compact 6% · 🟡 $7.40/$10` | You've spent $7.40 of a $10 daily budget you set. The light turns amber at 70% and red at 90%. |

Each part is explained in full below.

## How each part works

### The lights

| Light | Meaning |
|---|---|
| 🟢 | Fine. |
| 🟡 | Getting close: worth slowing down or planning around it. |
| 🔴 | Close to the limit. |
| ⚪ | No reading yet, usually before the first response of a session. |

Each number has its own light. Unless a part below says otherwise, a limit turns amber at 70% and red at 90%, and auto-compaction at 80% and 95%. You can change those in [Settings](#settings).

### 5h, wk and spend: your rate limits

How much of each rate-limit window you've used: **5h** for the 5-hour window, **wk** for the weekly one, and **spend** when you go through a gateway that sets a spend limit. These appear when Claude Code reports rate limits: on a subscription, or through a gateway with a spend limit. With a plain API key there are none, so you see what you've spent instead (see [$ spend](#-spend-pay-per-token-only)).

### ↑n / ↓n: your pace

Compares how much you've used with how much of the window has passed:

- **↑ (ahead):** you're using it faster than an even spread allows, and at this speed you'll hit the limit before it resets.
- **↓ (behind):** you're under budget, with room to spare.

The number is the gap in percentage points: used % minus time-passed %. Say one hour of the 5-hour window has passed (20%) and you've used 40%. The line shows `5h 40% ↑20`: you're going twice as fast as you can afford.

- Gaps under 5 points aren't shown; you're roughly on pace.
- On the 5-hour window, being 20 or more points ahead turns the light amber even while the percentage is still low. That only starts once 20% of the window has passed, so one big first prompt doesn't trigger it.
- The weekly window has no arrow. Nobody spends a week evenly (nights, weekends), so it would mostly show a big ↓ that tells you nothing.

### resets and ~N turns

When any light isn't green, the line picks the most urgent limit. If that's a rate limit, it adds when it resets:

- `resets 14:30 (47m)` when the reset is less than a day away
- `resets Sat 09:00` when it's further off

Most urgent means the most severe light. On a tie, the one that lands soonest wins: compaction first, then the 5-hour window, gateway spend, your daily budget, and the weekly window.

For the 5-hour window and compaction it can also add **~N turns**, roughly how many more turns until you hit the limit. That only shows after 5 turns at a steady rate. If your turns vary a lot it stays hidden rather than guess. It starts over when the window resets or the conversation compacts, and subagents' turns don't count.

### compact

How close the conversation is to auto-compaction, when Claude Code summarises it to free up context.

### cache: the prompt cache

`cache 97% 58m` means 97% of the last response's input came from the prompt cache, and the cache stays warm for another 58 minutes.

- **Why it matters:** cached input is much cheaper and uses less of your limits. When the cache goes `cold`, your next turn is billed at full price.
- **The countdown** only runs while you're idle. During a turn the cache is being refreshed, so no time is shown.
- **The light:** green at 80% or more read from the cache, amber from 50%, red below that. A cache that has gone cold turns green into amber.
- **The first turn is ignored.** It always writes the new conversation to the cache, so it looks like a poor hit rate however healthy the cache is. `/clear` and compaction start the count over the same way, and subagents' turns don't affect it.
- **How long the cache lives** follows Claude Code: your `CLAUDE_CODE_PROMPT_CACHE_TTL` environment variable, then the `promptCacheTtl` setting, then 1 hour on a subscription within its limits and 5 minutes otherwise. The *Prompt cache lifetime* setting overrides all of these.

### skills · mem

How many skills and memory files (such as `CLAUDE.md`) are loaded into the conversation. There's no limit on these, so there's no light, unless together they take more than 10% of the context window. Then they show amber, because they crowd out room for your conversation.

### $ spend (pay-per-token only)

With an API key (no rate limits, and the session has a cost), the line shows **today's spend across all your sessions**, such as `$7.40 today`. Each session records its own figure, so sessions running side by side don't overwrite each other. Figures older than 7 days are deleted.

Set a *Daily budget* and it becomes `$7.40/$10` with a light: amber at 70% of the budget and red at 90%. These thresholds are fixed and don't follow the rate-limit settings.

### N sessions need you

Other Claude Code sessions on this machine with a permission prompt waiting for your answer, such as `⚠ 1 session needs you`. It's checked every 5 s and hidden when there are none.

- This session never counts itself: its own prompt is already in front of you.
- Claude Code still shows each prompt and sends its own notification. This tells you about one while you're working in another terminal.
- A session that crashes or closes mid-prompt stops counting within 45 s.
- Only sessions running usage-line 0.3.0 or later report. In auto mode, a session only waits on you when auto mode hands a prompt to you.

### Alerts

A brief pop-up (toast, 8 seconds) when a limit turns amber or red, set by the *Alerts* setting:

- **`once`** (default): one toast per limit, level and window. Falling back from red to amber in the same window doesn't toast again. A window is the 5-hour or weekly period until its reset, one conversation between compactions, or one day for the daily budget.
- **`every`:** a toast each time a limit gets worse.
- **`off`:** never.

Only the limit the line names can toast, so two limits crossing at once give you one toast, not two.

### Refreshing and privacy

Everything is computed on your machine from what Claude Code already knows: no extra API calls, no telemetry. The line refreshes after each turn and every minute, and every 5 s for other sessions waiting on you. If a reading fails, the last line stays on screen.

## Settings

In `/config`, under usage-line:

| setting | default |
|---|---|
| Amber / red at (% of a rate limit) | 70 / 90 |
| Amber / red at (% to auto-compact) | 80 / 95 |
| Daily budget (USD, pay-per-token only): amber at 70% and red at 90% of it | unset |
| Alerts: `once`, `every`, `off` | `once` |
| Prompt cache lifetime (minutes) – leave empty to follow Claude Code: 60 on a subscription, 5 on an API key, or your `promptCacheTtl` | unset |

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install usage-line --marketplace sprakash57/claude-usage-line
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session).

From a shell:

```
claude plugin install usage-line --marketplace sprakash57/claude-usage-line
```

## OpenCode (v2)

The repository also contains a native OpenCode v2 plugin. It reuses the traffic-light calculations and formatter above; the Claude Code hooks and installation remain separate.

### Install for OpenCode

Install the development dependencies once with `bun install`, then load this checkout from `~/.config/opencode/opencode.jsonc` (or a project's `opencode.jsonc`):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/absolute/path/to/claude-usage-line",
      "options": {
        "amberPct": 70,
        "redPct": 90,
        "compactAmberPct": 80,
        "compactRedPct": 95,
        "dailyBudgetUsd": 10,
        "alerts": "once",
        "cacheTtlMin": 5
      }
    }
  ]
}
```

All options are optional and have the same defaults as Claude Code. The line appears in the prompt footer, including when a session is already selected at startup. Configuration changes are watched by OpenCode; use `/reload` to force a reload if needed. This repository remains a private, locally loaded package, not an npm release.

### What is supported

- Context use relative to OpenCode's actual auto-compaction threshold.
- Last-response cache hit rate, with a countdown only when `cacheTtlMin` or the selected model/provider's `cache.ttl` supplies a lifetime.
- Loaded skills and instruction files (`mem` means instruction files here).
- OpenCode Go's 5-hour, weekly and monthly limits, plus applicable selected Console budgets.
- Daily estimated cost for models with positive catalog input/output prices. This is a local token-price estimate, not a provider invoice, and covers the connected OpenCode server only.
- Other connected OpenCode TUIs whose current root session has a pending permission prompt. Subagent prompts count toward their root session; the current session is excluded even when two TUIs view it.
- The same amber/red alerts, 5-hour pace and turn forecasts as Claude Code.

The TUI uses OpenCode's public client to read usage. The server part supplies only a small heartbeat RPC for waiting-session presence; a stale heartbeat expires after 45 seconds. See [Compatibility and limitations](#compatibility-and-limitations) for API and provider constraints.

## Compatibility and limitations

- **Claude Code:** works in the terminal and VS Code extension. The plugin uses Claude Code's early-access hooks API, which may change between releases; other Claude surfaces are untested.
- **OpenCode:** requires v2.6.5 or later and runs in the terminal UI. Load this checkout locally; it is not published as an npm package.
- **Experimental APIs:** OpenCode's context-usage endpoint may change. Its response conversion is isolated in `opencode/readings.ts`.
- **Provider limits:** OpenCode Go and selected Console budgets are supported. Other providers' subscription allowances, including Claude Pro/Max and ChatGPT plans, are unavailable through OpenCode and are not estimated.
- **Costs:** pay-per-token totals are local estimates from the connected Claude Code or OpenCode server, not provider invoices. Free and subscription-priced models are not assigned a token bill merely because they report usage.

## Contributing

Contributions are welcome. Fork the repo, make your change on a branch, run `bun run test` and `bun run typecheck`, and open a pull request against `main`. For bigger changes, open an issue first so we can agree on the approach.

## License

MIT
