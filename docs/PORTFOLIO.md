# Portfolio Blurbs

Honest framing for putting this project on a portfolio site, resume, or LinkedIn. Pick the length that fits the space.

## One-liner (for a homepage list / resume bullet)

> Extended OpenAI's open-source Codex plugin for Claude Code with five new companion commands (relief, plan, ask, fanout, use), ~5,000 LOC of helpers and tests. AI-assisted development, 144 passing tests.

## Short paragraph (for a project tile)

> **Codex Plugin for Claude Code (Extended)** — Forked OpenAI's official [codex-plugin-cc](https://github.com/openai/codex-plugin-cc) (Apache-2.0) and shipped five new commands that turn Codex into a more flexible companion inside Claude Code. The fanout command runs Claude and Codex on the same task in parallel git worktrees and judges the results; relief migrates a Claude session to Codex when limits hit; plan writes structured plans without touching code; ask handles quick read-only consults; use imports any Claude skill or agent as Codex prompt context. AI-assisted development, but the architecture, integration with the existing app-server protocol, and 17 test files are all the engineering work I led.

## Long version (for a project case-study page)

> ### Codex Plugin for Claude Code (Extended)
>
> A fork of [OpenAI's open-source plugin](https://github.com/openai/codex-plugin-cc) that lets Claude Code call Codex for delegated tasks and reviews. The upstream plugin shipped seven commands. This fork adds five more, designed to fill gaps the upstream didn't cover.
>
> **What I added**
>
> - `/codex:relief` — captures the current Claude Code session (compacted summaries, latest plan, recent turns, file manifest) into a briefing file and hands it to Codex. Survives Claude usage limits, supports a terminal shim so you can run `codex-relief` from any shell when Claude Code is unavailable.
> - `/codex:plan` — asks Codex for a structured implementation plan (Goals / Constraints / Approach / Steps / Risks / Verification) and writes it to `.codex/plans/`. Read-only by design.
> - `/codex:ask` — quick read-only repo consult with file:line citations.
> - `/codex:fanout` — creates two isolated git worktrees, runs Claude and Codex on the same task in parallel, then runs a judging prompt that recommends *Codex / Claude / hybrid / neither* with merge guidance.
> - `/codex:use` — wraps any Claude Code agent or skill as Codex prompt context, with project / user / plugin asset resolution and Claude-tool-to-Codex-tool translation.
>
> **What it took to do this without breaking the existing plugin**
>
> Six new helper modules (`claude-assets`, `claude-session`, `briefing`, `plan-files`, `worktrees`, `relief-shim`) integrated with the existing job-control, render, and broker-lifecycle layers. All five commands route through the same `codex-companion.mjs` dispatcher, share the existing background-job tracking, respect the existing per-Claude-session isolation, and reuse the long-lived Codex app-server broker. The new commands feel native because they obey the patterns the upstream established.
>
> **Test coverage**
>
> Eight new test files (briefing, claude-assets, claude-session, plan-files, relief, relief-shim, worktrees, plus expansions to runtime and commands) covering 145 tests total — 144 passing, 1 platform-skipped (Windows symlink elevation). Tests use a fake-codex fixture so the suite runs without spawning the real Codex binary.
>
> **Tech**
>
> Node.js (ESM), JSON-RPC over the Codex app-server protocol, git plumbing for worktree management, JSONL transcript parsing, Apache-2.0.
>
> **Disclosure**
>
> Development of the new commands was AI-assisted (collaboration with Claude Opus). The architectural decisions, feature scoping, integration design, test strategy, and final code review were mine.
>
> [GitHub](https://github.com/juulsverne/codex-plugin-cc-extended)

## Resume bullet (one line, action-verb first)

> Designed and shipped 5 new companion commands (relief, plan, ask, fanout, use) for OpenAI's open-source Codex plugin for Claude Code; ~5,000 LOC across the dispatcher, 6 new helper modules, and 8 test files; 144 passing tests; AI-assisted development.

## LinkedIn post (announcement)

> Just published an extended fork of OpenAI's Codex plugin for Claude Code.
>
> The original plugin lets Claude Code delegate tasks and reviews to Codex. My fork adds five new commands:
>
> • `/codex:fanout` — runs Claude and Codex on the same task in parallel git worktrees, then judges which approach to take.
> • `/codex:plan` — writes a structured implementation plan to `.codex/plans/` without editing any source.
> • `/codex:relief` — migrates a Claude session to Codex when limits hit.
> • `/codex:ask` — quick read-only repo consult.
> • `/codex:use` — runs Codex with any Claude skill or agent as prompt context.
>
> All five integrate with the existing job-control + app-server architecture so they feel native. ~5,000 LOC of helpers and tests, 144 passing tests, Apache-2.0.
>
> Development was AI-assisted (Claude Opus) — the architecture and integration design were mine.
>
> Repo: github.com/juulsverne/codex-plugin-cc-extended
>
> #ClaudeCode #OpenAI #DeveloperTools #OpenSource

## What NOT to claim

To keep this honest:

- **Don't say** "I built a Codex plugin for Claude Code from scratch." (You forked one.)
- **Don't say** "I wrote 5,000 lines of Node.js." (Most of those lines were AI-generated; you directed and reviewed them.)
- **Don't omit** the upstream attribution. Apache-2.0 lets you fork freely, but the integrity question is about presentation, not licensing.
- **Don't drop** the AI-assisted disclosure. Employers read it as honesty, not weakness — and the project's quality stands on its own with the disclosure included.

## What you CAN legitimately claim

- You scoped, designed, and shipped a meaningful extension to a real-world open-source plugin from a major AI lab.
- You integrated 5 new user-facing commands with an existing 20+ module codebase without breaking anything (144/145 tests still pass).
- You added 8 new test files following the upstream's testing patterns.
- You handled cross-platform concerns (Windows shell quirks, symlink elevation, taskkill vs signal termination).
- You used AI as a tool to build software faster than you could solo — which is exactly the skill employers in 2026 are screening for.
