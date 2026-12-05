<p align="center">
  <img src=".claude-plugin/icon.png" alt="" width="112">
</p>

<h1 align="center">usage-line</h1>

<p align="center">
  <b>Don't get caught out by a Claude Code limit.</b><br>
  Your 5-hour, weekly, compaction, spend and prompt-cache limits sit in the status line, each with its own traffic light.
</p>

<p align="center">
  <!-- downloads:start --><img alt="downloads: 267" title="git clones since 2026-10-28" src="https://img.shields.io/badge/downloads-267-blue"><!-- downloads:end -->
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

```
🟢 5h 6% · 🟢 wk 13% ↓26 · 🟢 compact 3% · 🟢 cache 97% 58m · 72 skills · 0 mem   all clear
🟡 5h 72% · resets 01:10 (3h10m) · 🟢 wk 30% · 🟢 compact 12%   a limit needs you: its reset time
🔴 5h 94% ↑10 · resets 14:30 (47m) · ~3 turns · 🟡 wk 75% · …   red: plus a forecast if reliable
🟢 compact 6% · $7.40 today                                     API mode, no budget set
🟢 compact 6% · 🟡 $7.40/$10                                    API mode, with a budget
⚪ 5h – · ⚪ wk – · 🟢 compact 2%                                no reading yet
🟢 5h 6% · 🟢 compact 3% · ⚠ 1 session needs you · 🟢 cache 97%   another session waits on you
```

- **5h / wk** – share of the 5-hour and weekly rate-limit windows used (a gateway's **spend** limit too, when there is one).
- **compact** – how close the conversation is to auto-compaction.
- **cache** – share of the last response's input served from the prompt cache, then how long it stays warm (`59m`), judged from your second turn. `cold` means the next turn is billed at full price and burns more of your limits.
- **skills / mem** – skills and memory files loaded; amber only if together they take over 10% of the context.
- **$** – pay-per-token only: today's spend across sessions, with a light once you set a daily budget.
- **↑n / ↓n** – points ahead of or behind an even spread over the window. The 5-hour pace can turn its light amber on its own; the weekly pace only annotates, since nobody spends a week evenly.
- **resets** and **~N turns** – shown for the most urgent limit that isn't green; the forecast only after 5 turns at a steady rate.
- **N sessions need you** – other Claude Code sessions on this machine with a permission prompt waiting for your answer, checked every 5 s and hidden when there are none. This session never counts itself: its own prompt is already in front of you. Claude Code still shows each prompt and sends its own notification; this tells you about one while you're working in another terminal. Only sessions running usage-line 0.3.0 or later report, and in auto mode a session only waits on you when auto mode hands a prompt to you.
- **Alerts** – a brief pop-up (toast) the first time that limit turns amber or red in a window; never two at once (configurable).

Everything is computed locally: no extra API calls. The line refreshes after each turn and every minute, and every 5 s for other sessions waiting on you.

## Settings

In `/config`, under usage-line:

| setting | default |
|---|---|
| Amber / red at (% of a rate limit) | 70 / 90 |
| Amber / red at (% to auto-compact) | 80 / 95 |
| Daily budget (USD, pay-per-token only) | unset |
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

## Develop

```
bun run test        # unit tests (spec/) and engine tests (tests/)
bun run typecheck
claude --plugin-dir .   # a session with the mod loaded from this folder, reloading on save
```

## Notes

Works in the Claude Code terminal and the VS Code extension; other surfaces are untested. Built on Claude Code's early-access plugin hooks API, which may change between releases.

## Contributing

Contributions are welcome. Fork the repo, make your change on a branch, run `bun run test` and `bun run typecheck`, and open a pull request against `main`. For bigger changes, open an issue first so we can agree on the approach.

## License

MIT
