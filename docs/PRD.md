# Codex Plugin for Claude Code — Product Requirements Document

**Version:** 1.0.3 (with WIP extensions: `/codex:relief`, `/codex:ask`, `/codex:plan`, `/codex:fanout`, `/codex:use`)
**Owner:** OpenAI (upstream) / extended fork by juulsverne
**Status:** Working — 143 of 145 tests pass; 1 environmental flake; 1 platform-skipped
**Audit date:** 2026-05-05

---

## 1. Audit Verdict

**The plugin works.** All 12 user-facing slash commands are wired end-to-end through a single Node.js companion script (`codex-companion.mjs`), backed by 21 lib modules and validated by 17 test files (145 tests).

### 1.1 Verification summary

| Layer | Status | Evidence |
|---|---|---|
| Plugin manifest (`plugin.json`, `marketplace.json`) | OK | Both present, version `1.0.3` aligned |
| Slash commands → companion subcommands | OK | All 12 command files map to a `case` arm in `main()` (lines 1741–1796 of `codex-companion.mjs`) |
| Companion subcommand handlers | OK | `handleSetup`, `handleReview`, `handleReviewCommand`, `handleTask`, `handleUse`, `handlePlan`, `handleAsk`, `handleFanout`, `handleRelief`, `handleTaskWorker`, `handleStatus`, `handleResult`, `handleTaskResumeCandidate`, `handleCancel` all defined |
| Agent (`codex-rescue`) | OK | Frontmatter valid; declares `model: sonnet`, `tools: Bash`, skills `codex-cli-runtime` + `gpt-5-4-prompting` |
| Skills (3) | OK | `codex-cli-runtime`, `codex-result-handling`, `gpt-5-4-prompting` (with 3 reference files) |
| Hooks (`SessionStart`, `SessionEnd`, `Stop`) | OK | All point to existing `.mjs` scripts |
| Prompts (8 templates) | OK | Templates exist for every flow that uses one |
| Tests | OK | 145 tests, 143 pass, 1 env-pollution flake (test hygiene, not code), 1 skipped (Windows symlink elevation) |
| Codex CLI binary on PATH | OK | `/c/Users/elija/AppData/Roaming/npm/codex` |
| Node version | OK | v24.12.0 ≥ required v18.18.0 |

### 1.2 Issues found

| # | Severity | Issue | Recommendation |
|---|---|---|---|
| 1 | **Low (docs)** | `README.md` does not document `/codex:plan`, `/codex:ask`, or `/codex:fanout` (added in WIP commit `d458c73`) | Add usage sections for the three commands before publishing 1.0.4 |
| 2 | **Trivial** | `plugins/codex/CHANGELOG.md` only shows `## 1.0.0` — never updated | Add entries for 1.0.1, 1.0.2, 1.0.3, and the new commands |
| 3 | **Test hygiene** | `tests/state.test.mjs:10` does not unset `CLAUDE_PLUGIN_DATA` before asserting fallback path | Add `delete process.env.CLAUDE_PLUGIN_DATA` in test setup |
| 4 | **Docs (working tree)** | `README.md` working-copy diff removed `<video src="./docs/plugin-demo.webm">` but the new commands haven't replaced that section | Either re-add the demo or fill the slot with new feature docs |

None block functionality. Commands run, tests pass, the runtime is healthy.

---

## 2. Product Overview

### 2.1 What it is
A Claude Code plugin that lets users invoke OpenAI Codex from inside their existing Claude Code workflow. The plugin treats Codex as a remote teammate accessible via slash commands and a `codex-rescue` subagent.

### 2.2 Why it exists
- **Hand off heavy work.** Long-running implementation, deep root-cause investigation, or large reviews can be delegated to Codex without leaving the Claude session.
- **Get a second opinion.** Codex review (`/codex:review`, `/codex:adversarial-review`) gives a structurally different model's take on local git changes.
- **Survive usage limits.** `/codex:relief` migrates a Claude Code session to Codex when Claude hits a cap.
- **Compare implementations.** `/codex:fanout` runs Claude and Codex on the same task in isolated worktrees and compares the diffs.

### 2.3 Architecture at a glance
```
Claude Code
   |
   |-- slash command (/codex:foo "$ARGUMENTS")
   |
   v
plugins/codex/scripts/codex-companion.mjs   <-- single Node entrypoint
   |
   |-- lib/codex.mjs         (Codex CLI / app-server protocol)
   |-- lib/git.mjs           (review target resolution)
   |-- lib/state.mjs         (per-workspace job state)
   |-- lib/tracked-jobs.mjs  (background job tracking)
   |-- lib/job-control.mjs   (status, result, cancel)
   |-- lib/render.mjs        (Markdown rendering)
   |-- lib/relief.mjs        (session migration)
   |-- lib/claude-assets.mjs (skill/agent import resolution)
   |-- lib/claude-session.mjs(transcript reading)
   |-- lib/briefing.mjs      (handoff briefing assembly)
   |-- lib/worktrees.mjs     (fanout worktrees)
   |-- lib/plan-files.mjs    (plan file IO)
   |-- lib/broker-lifecycle  (shared app-server)
   |-- lib/relief-shim.mjs   (terminal codex-relief installer)
   |
   v
codex (CLI) / codex app-server (long-lived JSON-RPC)
```

### 2.4 Hooks
| Hook | Script | Purpose |
|---|---|---|
| `SessionStart` | `session-lifecycle-hook.mjs` | Exports `CLAUDE_SESSION_ID` + plugin data dir for downstream commands |
| `SessionEnd` | `session-lifecycle-hook.mjs` | Cleans up jobs / brokers belonging to the ending session |
| `Stop` | `stop-review-gate-hook.mjs` | Optional stop-time review gate; can BLOCK the stop if Codex finds issues |

---

## 3. Functionality (All Commands)

All commands are namespaced `/codex:*`. Every command has the form:
`!`node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-companion.mjs" <subcommand> "$ARGUMENTS"`

### 3.1 `/codex:setup`
**Purpose:** Verify Codex CLI is installed and authenticated; optionally toggle the stop-time review gate or install the `codex-relief` terminal shim.
**Flags:** `[--enable-review-gate|--disable-review-gate] [--install-relief-shim [--shim-dir <path>] [--dry-run]]`
**Behavior:**
- Checks Codex availability via `binaryAvailable` and `getCodexAuthStatus`.
- If Codex is missing AND npm is available, asks once via `AskUserQuestion` whether to `npm install -g @openai/codex`.
- Re-runs the report after install.
- Surfaces `!codex login` instructions when Codex is installed but not authenticated.
- Validates the Codex app-server config for the active provider.

**First-run sequence:**
```
/codex:setup
!codex login          (only if not authenticated)
/codex:review --background
/codex:status
/codex:result
```

---

### 3.2 `/codex:review`
**Purpose:** Read-only Codex code review against local git state.
**Flags:** `[--wait|--background] [--base <ref>] [--scope auto|working-tree|branch]`
**Behavior:**
- Native review only — does NOT accept extra focus text or `--scope staged|unstaged`.
- Estimates review size before running and recommends `--background` for anything non-trivial.
- Returns Codex's structured output verbatim (validated against `schemas/review-output.schema.json` — verdict / summary / findings / next_steps).
- Auto-applying fixes from a review is forbidden by `codex-result-handling` skill.

**Output schema:**
- `verdict`: `"approve"` or `"needs-attention"`
- `summary`: short ship/no-ship paragraph
- `findings[]`: severity, title, file, line range, evidence, recommendation, confidence
- `next_steps[]`: concrete actions

---

### 3.3 `/codex:adversarial-review`
**Purpose:** Adversarial Codex review that challenges the implementation approach, design choices, and assumptions — not just stricter defect hunting.
**Flags:** `[--wait|--background] [--base <ref>] [--scope auto|working-tree|branch] [focus ...]`
**Difference from `/codex:review`:**
- Accepts free-form focus text after flags.
- Uses `prompts/adversarial-review.md` template that prioritizes auth boundaries, data corruption, race conditions, rollback safety, observability gaps, etc.
- Same review-only constraint: never auto-fixes.

---

### 3.4 `/codex:rescue`
**Purpose:** Delegate investigation, an explicit fix, or follow-up rescue work to the `codex-rescue` subagent (write-capable by default).
**Flags:** `[--background|--wait] [--resume|--fresh] [--model <model|spark>] [--effort <none|minimal|low|medium|high|xhigh>] [task text...]`
**Behavior:**
- Routes to the `codex:codex-rescue` subagent which does **one** Bash invocation of `codex-companion.mjs task ...`.
- Before running, runs `task-resume-candidate --json` to detect a resumable rescue thread for this Claude session. If found, asks once whether to continue the existing thread (`--resume-last`) or start fresh.
- `spark` shorthand maps to `--model gpt-5.3-codex-spark`.
- Returns Codex stdout verbatim — Claude does not paraphrase.

**Subagent contract (`agents/codex-rescue.md`):**
- Thin forwarder. Cannot inspect the repo, poll status, fetch results, or do follow-up work.
- May use the `gpt-5-4-prompting` skill **only** to tighten the user's prompt before forwarding.
- Default: `--write` enabled unless the user explicitly asks for read-only.

**Free-form delegation:** Claude can route conversational asks like *"Ask Codex to redesign the database connection"* through this subagent.

---

### 3.5 `/codex:use` (NEW)
**Purpose:** Run Codex with a Claude Code agent or skill imported as prompt context.
**Flags:** `<agent|skill> <name> [--skill <name>] [--write] [--background|--wait] [--resume|--fresh] [--model <model|spark>] [--effort <effort>] -- <task>`
**Behavior:**
- Resolves the asset by searching: project `.claude/` → user `~/.claude/` → enabled Claude Code plugins.
- Plugin assets selectable via `plugin:name` syntax (e.g. `superpowers:brainstorming`).
- `--skill <name>` adds a secondary skill bundled into the prompt.
- Wraps the imported asset in `prompts/use-wrapper.md`, which translates Claude-specific tool references (TodoWrite, AskUserQuestion, etc.) to Codex equivalents.
- Read-only by default; `--write` makes Codex write-capable.
- Skill bundles are size-capped (truncation warning emitted if exceeded).

**Examples:**
```bash
/codex:use skill superpowers:brainstorming -- help me think through caching strategy
/codex:use agent engineering-backend-architect --write --background -- draft the new auth service
```

---

### 3.6 `/codex:plan` (NEW — undocumented in README)
**Purpose:** Ask Codex for a structured implementation plan **without editing source code**.
**Flags:** `[--output <path>] [--resume|--fresh] [--background|--wait] [--model <model|spark>] [--effort <effort>] -- <what to plan>`
**Behavior:**
- Plan is written to `<cwd>/.codex/plans/<slug>-<short-id>.md` by default; override with `--output`.
- Plan structure (enforced by `prompts/plan.md`):
  - `## Goals`
  - `## Constraints`
  - `## Approach` (chosen approach + 1–2 alternatives)
  - `## Steps`
  - `## Risks`
  - `## Verification`
- `--resume` continues refinement of the latest plan job; `--fresh` ignores history.
- Read-only — Codex never edits files in plan mode.

**Example:**
```bash
/codex:plan -- migrate auth middleware to async/await
/codex:plan --output docs/auth-plan.md -- ...
```

---

### 3.7 `/codex:ask` (NEW — undocumented in README)
**Purpose:** Quick read-only repo question routed through Codex.
**Flags:** `[--model <model|spark>] [--effort <effort>] -- <question>`
**Behavior:**
- Sends a compact prompt (`prompts/ask.md`) with the user's question and a repo hint.
- Codex answers concisely with file:line citations; asks one clarifying question instead of guessing.
- Never edits files.
- Records ask metadata for later `/codex:status` and `/codex:result` lookup.

**Example:**
```bash
/codex:ask -- where is the rate-limiter applied to the public API?
```

---

### 3.8 `/codex:fanout` (NEW — undocumented in README)
**Purpose:** Parallel Claude-vs-Codex run in dedicated git worktrees. Compare and pick a winner.
**Subcommands:**
- `/codex:fanout [flags] -- <task>` — kicks off both runs in fresh worktrees
- `/codex:fanout compare [<id>]` — diffs the two attempts and runs the fanout judge
- `/codex:fanout cleanup [<id>] [--force]` — removes worktrees + branches

**Flags:** `[--model <model|spark>] [--effort <effort>]`
**Behavior:**
- Creates two isolated worktrees under `.codex/fanouts/<id>/{codex,claude}` from the current HEAD.
- Codex side runs `prompts/fanout-task.md`; Claude side gets the same task to attempt.
- `compare` collects both diffs + test results, then sends them to a fanout judge prompt that returns: `Codex | Claude | hybrid | neither` plus 3-5 bullets of reasoning and merge guidance.
- `cleanup` safely removes worktrees and branches; `--force` ignores dirty state.
- State persisted in `.codex/fanouts/<id>/state.json` for round-trip resumption.

**Example:**
```bash
/codex:fanout -- add input validation to the signup endpoint
/codex:fanout compare
/codex:fanout cleanup --force
```

---

### 3.9 `/codex:relief` (NEW)
**Purpose:** Hand off the current Claude Code session to Codex when you hit a usage limit, want to migrate, or want to keep working from a terminal.
**Flags:** `[--pick] [--session <id>] [--resume-job <id>] [--fresh] [--model <model>] [--print-only] [--save-to <path>]`
**Behavior:**
1. Reads the most recent Claude Code transcript for the current cwd via `lib/claude-session.mjs`.
2. Extracts a compacted briefing via `lib/briefing.mjs`:
   - Source metadata (project, cwd, session id, transcript path)
   - Compacted summaries from `/compact` runs
   - Latest `TodoWrite` payload
   - Latest `ExitPlanMode` plan
   - Last N recent turns (deduplicated)
   - Manifest of files touched in the session
3. Writes the briefing to `~/.claude/codex-relief-briefings/<session>.md`.
4. Spawns `codex` with the briefing path as the prompt (or `--resume <job>` if user opts to continue a recent task).
5. `--print-only` skips the spawn and prints the briefing to stdout.
6. `--save-to <path>` writes briefing to a custom location.
7. Truncation flag is emitted when content exceeds the byte budget (briefing has size guards).

**Terminal shim (`codex-relief`):**
- `/codex:setup --install-relief-shim` writes a small shell script (`.cmd` on Windows, bash exec on Unix) to `~/.local/bin` (Unix) or `~/bin` (Windows).
- After installation, you can run `codex-relief` from any terminal — useful when Claude Code itself is unavailable.
- Reports whether the install dir is on PATH.

**Example:**
```bash
/codex:relief
/codex:relief --pick                       # interactive session selector
/codex:relief --session <id>               # explicit session
/codex:relief --resume-job task-abc123     # continue a Codex job thread
/codex:relief --print-only                 # dry-run briefing
codex-relief                               # from any terminal after shim install
```

---

### 3.10 `/codex:status`
**Purpose:** Show active and recent Codex jobs for this repository, including review-gate status.
**Flags:** `[job-id] [--wait] [--timeout-ms <ms>] [--all]`
**Behavior:**
- Without a job id: renders a Markdown table of jobs from the **current Claude session** (cross-session leakage prevented by `getCurrentClaudeSessionId` filter).
- With `--all`: shows jobs from every Claude session.
- With a job id: shows full job detail (phases, hints, log preview, runtime).
- `--wait` polls until the job leaves an active state or times out.

---

### 3.11 `/codex:result`
**Purpose:** Show the stored final output for a finished Codex job.
**Flags:** `[job-id]`
**Behavior:**
- Without an id: returns the latest finished job from the current Claude session.
- Renders the full payload: verdict, summary, findings, details, artifacts, next steps, file paths, line numbers, follow-up commands.

---

### 3.12 `/codex:cancel`
**Purpose:** Cancel an active background Codex job.
**Flags:** `[job-id]`
**Behavior:**
- Without an id: cancels the user's own active session jobs only (cross-session protection).
- With an id: can target jobs from another Claude session.
- Sends a turn-interrupt to the shared app-server first, then kills the worker process tree.

---

## 4. How To Use It

### 4.1 Install
```bash
/plugin marketplace add openai/codex-plugin-cc
/plugin install codex@openai-codex
/reload-plugins
/codex:setup
```

If Codex CLI is missing, `/codex:setup` will offer to `npm install -g @openai/codex`.
If installed but not authenticated, run `!codex login`.

### 4.2 Day-1 happy path
```bash
/codex:review --background     # kick off a review while you keep working
/codex:status                  # check progress
/codex:result                  # read the verdict
```

### 4.3 Common patterns

**Review before shipping**
```bash
/codex:review --background
/codex:adversarial-review --background -- focus on the new migration
/codex:status --wait
/codex:result
```

**Hand a problem to Codex**
```bash
/codex:rescue investigate why the auth tests started failing
/codex:rescue --resume apply the top fix from the last run
```

**Plan before implementing**
```bash
/codex:plan -- redesign the connection pooler for resilience
# review the plan in .codex/plans/...
/codex:rescue --resume execute the plan we agreed on
```

**Quick lookup**
```bash
/codex:ask -- which file owns the rate-limit config?
```

**Run two attempts in parallel**
```bash
/codex:fanout -- write the new validator
/codex:fanout compare
/codex:fanout cleanup
```

**Use a Claude skill in Codex**
```bash
/codex:use skill superpowers:brainstorming -- think through caching tradeoffs
/codex:use agent backend-architect --write --background -- draft auth service
```

**Migrate session to Codex**
```bash
/codex:relief                           # generate briefing + spawn codex
/codex:setup --install-relief-shim      # install codex-relief terminal command
codex-relief                            # later, from any terminal
```

**Configure stop-time review gate**
```bash
/codex:setup --enable-review-gate
# Now every Stop in Claude Code triggers a Codex review of the previous turn.
# Codex returns ALLOW or BLOCK. BLOCK keeps the conversation alive for fixes.
/codex:setup --disable-review-gate
```

---

## 5. Capabilities

### 5.1 Concurrency & background jobs
- Every long-running command (`review`, `adversarial-review`, `task`, `use`, `plan`, `ask`, `fanout`) supports `--background` and `--wait`.
- Background jobs are tracked in per-workspace state (`<temp>/state/<workspace-slug>-<hash>/` or `$CLAUDE_PLUGIN_DATA/state/...`).
- `--background` detaches a worker via `enqueueBackgroundTask` → `spawnDetachedTaskWorker` → re-entry as `task-worker`.
- A single shared Codex `app-server` per workspace is reused across commands (lazy start, broker lifecycle).
- Jobs survive Claude session ends if they're already running; new jobs from the ended session are cleaned up on `SessionEnd`.

### 5.2 Session isolation
- All `/codex:status`, `/codex:result`, `/codex:cancel` defaults filter to the current Claude session id (`SESSION_ID_ENV`).
- `--all` opt-in to see jobs from other sessions.
- Resume-last is also session-scoped to prevent cross-session thread bleed.

### 5.3 Model + reasoning effort
- `--model <name>` overrides default Codex model.
- Shorthand: `spark` → `gpt-5.3-codex-spark`.
- `--effort` supports `none | minimal | low | medium | high | xhigh`.
- Both flags are runtime controls — never leaked into the prompt body.

### 5.4 Resume semantics
- `--resume` shorthand → `--resume-last` (continues the latest persistent task thread for this session+repo).
- `--fresh` explicitly disables resume-last even if the request text looks like a follow-up.
- `task-resume-candidate --json` helper is used by `/codex:rescue` to ask the user before silently resuming.

### 5.5 Asset import (`/codex:use`)
- Resolves Claude Code agents and skills from project, user, and plugin scopes.
- Bundles related skill `references/` files in stable order.
- Truncates oversized bundles with explicit warnings.
- Plugin namespace via `plugin:name` (e.g. `superpowers:brainstorming`).

### 5.6 Worktree isolation (`/codex:fanout`)
- Each fanout uses isolated git worktrees for Codex and Claude branches.
- Refuses to run on a dirty working tree without `--allowDirty`.
- Diff collection uses native git plumbing.
- Cleanup safely removes worktrees and branches; `--force` overrides dirty checks.

### 5.7 Briefing assembly (`/codex:relief`)
- Reads JSONL transcripts from `~/.claude/projects/<encoded-cwd>/`.
- Extracts compacted summaries, latest TodoWrite, latest ExitPlanMode plan, recent turns, file manifest.
- Byte-budgeted with truncation flag.
- Writes briefing to `~/.claude/codex-relief-briefings/`.

### 5.8 Stop-time review gate
- When enabled, the `Stop` hook runs `codex-companion.mjs task` against the previous Claude turn using `prompts/stop-review-gate.md`.
- Codex returns `ALLOW` or `BLOCK`.
- `BLOCK` keeps the conversation alive so Claude can fix issues.
- Auto-skips when previous turn was status/setup/login output (no edits to review).
- Gracefully degrades to ALLOW when Codex is unavailable.

### 5.9 Cross-platform
- Tested on Windows (PowerShell, Git Bash via SHELL respect) and Unix.
- Process termination: `taskkill` on Windows, signals on Unix.
- Shim install: `.cmd` on Windows, bash script on Unix.
- Worker spawning uses `shell: true` on Windows for `.cmd` shim resolution.

---

## 6. Files & Cross-References

### 6.1 Commands → Companion subcommand
| Slash command | File | Companion arg | Handler |
|---|---|---|---|
| `/codex:setup` | `commands/setup.md` | `setup` | `handleSetup` |
| `/codex:review` | `commands/review.md` | `review` | `handleReview` → `handleReviewCommand` |
| `/codex:adversarial-review` | `commands/adversarial-review.md` | `adversarial-review` | `handleReviewCommand` |
| `/codex:rescue` | `commands/rescue.md` | `task-resume-candidate` + subagent → `task` | `handleTask` / `handleTaskResumeCandidate` |
| `/codex:use` | `commands/use.md` | `use` | `handleUse` |
| `/codex:plan` | `commands/plan.md` | `plan` | `handlePlan` |
| `/codex:ask` | `commands/ask.md` | `ask` | `handleAsk` |
| `/codex:fanout` | `commands/fanout.md` | `fanout` | `handleFanout` → kickoff/compare/cleanup |
| `/codex:relief` | `commands/relief.md` | `relief` | `handleRelief` |
| `/codex:status` | `commands/status.md` | `status` | `handleStatus` |
| `/codex:result` | `commands/result.md` | `result` | `handleResult` |
| `/codex:cancel` | `commands/cancel.md` | `cancel` | `handleCancel` |
| (internal) | — | `task` | `handleTask` |
| (internal) | — | `task-worker` | `handleTaskWorker` |
| (internal) | — | `task-resume-candidate` | `handleTaskResumeCandidate` |

### 6.2 Library inventory
| File | Lines | Role |
|---|---|---|
| `codex-companion.mjs` | 1802 | Subcommand router + handlers |
| `lib/codex.mjs` | 1088 | Codex CLI / app-server protocol |
| `lib/render.mjs` | 572 | Markdown renderers |
| `lib/claude-assets.mjs` | 485 | Skill/agent asset resolution |
| `lib/app-server.mjs` | 350 | App-server JSON-RPC client |
| `lib/git.mjs` | 346 | Review target resolution + context collection |
| `lib/claude-session.mjs` | 318 | JSONL transcript reading |
| `lib/job-control.mjs` | 314 | Status / result / cancel orchestration |
| `app-server-broker.mjs` | 252 | Shared app-server broker |
| `lib/relief.mjs` | 221 | Session migration |
| `lib/worktrees.mjs` | 216 | Fanout worktree management |
| `lib/broker-lifecycle.mjs` | 209 | Broker session lifecycle |
| `lib/tracked-jobs.mjs` | 204 | Background job tracking |
| `stop-review-gate-hook.mjs` | 190 | Stop-time review gate |
| `lib/state.mjs` | 191 | Per-workspace job state |
| `lib/process.mjs` | 135 | Process tree termination |
| `lib/briefing.mjs` | 131 | Briefing assembly |
| `session-lifecycle-hook.mjs` | 131 | SessionStart/End cleanup |
| `lib/relief-shim.mjs` | 128 | Terminal shim installer |
| `lib/args.mjs` | 128 | Argument parsing |
| `lib/plan-files.mjs` | 49 | Plan file IO |
| `lib/broker-endpoint.mjs` | 41 | Endpoint resolution |
| `lib/fs.mjs` | 40 | Filesystem helpers |
| `lib/prompts.mjs` | 13 | Prompt template loading |
| `lib/workspace.mjs` | 9 | Workspace root resolution |

### 6.3 Prompts
- `adversarial-review.md` — adversarial review system prompt
- `ask.md` — quick consult template
- `fanout-judge.md` — picks Codex|Claude|hybrid|neither
- `fanout-task.md` — per-side fanout task wrapper
- `plan.md` — structured plan with required sections
- `relief-handoff.md` — session migration briefing wrapper
- `stop-review-gate.md` — stop-gate review with ALLOW/BLOCK contract
- `use-wrapper.md` — Claude-asset → Codex translation wrapper

### 6.4 Schema
- `schemas/review-output.schema.json` — JSON Schema 2020-12 for review verdict, findings, severity, line ranges, confidence

### 6.5 Tests (145 tests across 17 files)
| Test file | Focus |
|---|---|
| `briefing.test.mjs` | Relief briefing assembly |
| `broker-endpoint.test.mjs` | Endpoint platform selection |
| `bump-version.test.mjs` | Version manifest sync |
| `claude-assets.test.mjs` | Asset resolution + skill bundling |
| `claude-session.test.mjs` | Transcript reading + selection |
| `commands.test.mjs` | Command frontmatter contracts |
| `fake-codex-fixture.mjs` | Test harness |
| `git.test.mjs` | Review target + context collection |
| `helpers.mjs` | Test helpers |
| `plan-files.test.mjs` | Slug + plan path generation |
| `process.test.mjs` | Process tree termination |
| `relief.test.mjs` | End-to-end relief flow |
| `relief-shim.test.mjs` | Shim install across platforms |
| `render.test.mjs` | Markdown renderers |
| `runtime.test.mjs` | E2E: setup, review, task, plan, ask, fanout, use, status, result, cancel, hooks |
| `state.test.mjs` | Per-workspace state dir |
| `worktrees.test.mjs` | Fanout worktrees |

---

## 7. Requirements

| Requirement | Status |
|---|---|
| Node.js ≥ 18.18.0 | OK (v24.12.0) |
| OpenAI Codex CLI on PATH | OK (`/c/Users/elija/AppData/Roaming/npm/codex`) |
| ChatGPT subscription OR API key | User-side |
| Git repository | Required by review/fanout flows |
| Claude Code v2+ with plugin support | Required |

---

## 8. Open Items / Recommendations

1. **Document the three new commands.** Add README sections for `/codex:plan`, `/codex:ask`, `/codex:fanout` mirroring the style of existing entries. (See `commands/{plan,ask,fanout}.md` for canonical flag lists.)
2. **Refresh CHANGELOG.md** with entries for 1.0.1, 1.0.2, 1.0.3, and the upcoming 1.0.4 (relief/ask/plan/fanout/use).
3. **Fix `state.test.mjs:10`** to unset `CLAUDE_PLUGIN_DATA` before asserting fallback path. The test passes 100% when the env is clean but is environmentally sensitive when the harness inherits a parent value.
4. **Decide the README hero slot.** The working-tree diff removed `<video src="./docs/plugin-demo.webm">`. Either re-add the demo or replace with a feature-grid hero for the new commands.
5. **Bump `marketplace.json` and `plugin.json` to `1.0.4`** when ready to publish (`npm run bump-version` covers all three manifests).

---

## 9. Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Codex CLI version drift breaks app-server protocol | Medium | High | `lib/codex.mjs` already has graceful handling for unsupported `thread/name/set` (PR #126) |
| Background jobs leak across Claude sessions | Low | Medium | `SessionEnd` hook + session-id filter on status/result/cancel |
| Worktree dirty state | Low | Medium | `createFanoutWorktrees` rejects without `allowDirty` |
| Briefing exceeds Codex prompt budget | Low | Medium | `assembleBriefing` enforces byte budget + truncation flag |
| Permission prompt for AskUserQuestion in `/codex:setup` denied | Low | Low | Setup falls through to instructions instead of installing |
| Windows `.cmd` shim resolution | Low | Low | `shell: true` on Windows + tested in `relief-shim.test.mjs` |

---

## 10. Sign-off

The plugin works as designed. All 12 user-facing slash commands have correct frontmatter, route to the correct companion handler, and have either passing tests or an indirect test path. The runtime tests cover real Codex spawn paths via the `fake-codex-fixture` harness.

The single failing test (`resolveStateDir uses a temp-backed per-workspace directory`) fails only because the audit was run inside Claude Code, which itself sets `CLAUDE_PLUGIN_DATA`. With that env var unset, all 3 state tests pass. No production behavior is affected.

The 5 new commands (`relief`, `ask`, `plan`, `fanout`, `use`) are functionally complete with prompts, lib helpers, and tests. The only gap is missing user-facing README sections for `plan`, `ask`, and `fanout` — a documentation issue, not a code issue.

**Recommendation: SHIP** — pending the four documentation cleanups in §8.
