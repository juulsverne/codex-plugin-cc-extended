# Codex plugin for Claude Code (Extended)

Use Codex from inside Claude Code for code reviews or to delegate tasks to Codex.

This plugin is for Claude Code users who want an easy way to start using Codex from the workflow
they already have.

> **Fork notice.** This is an extended fork of [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc) (Apache-2.0). The original commands (`/codex:setup`, `/codex:review`, `/codex:adversarial-review`, `/codex:rescue`, `/codex:status`, `/codex:result`, `/codex:cancel`) are OpenAI's work. This fork adds five additional companion commands — `/codex:relief`, `/codex:plan`, `/codex:ask`, `/codex:fanout`, and `/codex:use` — plus the supporting helpers, prompts, and tests for them. Maintained by [juulsverne](https://github.com/juulsverne). Development of the new commands was AI-assisted.

At a glance:

```bash
/codex:setup                                  # check Codex is installed and authenticated
/codex:review --background                    # kick off a review
/codex:plan -- redesign the auth middleware   # ask Codex for a structured plan
/codex:rescue investigate the failing tests   # delegate work to Codex
/codex:status                                 # check progress
/codex:result                                 # read the verdict
```

## What You Get

- `/codex:review` for a normal read-only Codex review
- `/codex:adversarial-review` for a steerable challenge review
- `/codex:rescue`, `/codex:status`, `/codex:result`, and `/codex:cancel` to delegate work and manage background jobs
- `/codex:plan` to ask Codex for a structured implementation plan without editing source
- `/codex:ask` for a quick read-only Codex consult about the current repository
- `/codex:fanout` to run Claude and Codex on the same task in parallel worktrees and compare the results
- `/codex:use` to run Codex with an imported Claude Code agent or skill as prompt context
- `/codex:relief` (and the `codex-relief` terminal shim) to hand off the current Claude Code session to Codex when you hit a usage limit or want to migrate

## Requirements

- **ChatGPT subscription (incl. Free) or OpenAI API key.**
  - Usage will contribute to your Codex usage limits. [Learn more](https://developers.openai.com/codex/pricing).
- **Node.js 18.18 or later**

## Install

Add the marketplace in Claude Code:

```bash
/plugin marketplace add juulsverne/codex-plugin-cc-extended
```

Install the plugin:

```bash
/plugin install codex@codex-extended
```

Reload plugins:

```bash
/reload-plugins
```

Then run:

```bash
/codex:setup
```

`/codex:setup` will tell you whether Codex is ready. If Codex is missing and npm is available, it can offer to install Codex for you.

If you prefer to install Codex yourself, use:

```bash
npm install -g @openai/codex
```

If Codex is installed but not logged in yet, run:

```bash
!codex login
```

After install, you should see:

- the slash commands listed below
- the `codex:codex-rescue` subagent in `/agents`

One simple first run is:

```bash
/codex:review --background
/codex:status
/codex:result
```

## Usage

### `/codex:review`

Runs a normal Codex review on your current work. It gives you the same quality of code review as running `/review` inside Codex directly.

> [!NOTE]
> Code review especially for multi-file changes might take a while. It's generally recommended to run it in the background.

Use it when you want:

- a review of your current uncommitted changes
- a review of your branch compared to a base branch like `main`

Use `--base <ref>` for branch review. It also supports `--wait` and `--background`. It is not steerable and does not take custom focus text. Use [`/codex:adversarial-review`](#codexadversarial-review) when you want to challenge a specific decision or risk area.

Examples:

```bash
/codex:review
/codex:review --base main
/codex:review --background
```

This command is read-only and will not perform any changes. When run in the background you can use [`/codex:status`](#codexstatus) to check on the progress and [`/codex:cancel`](#codexcancel) to cancel the ongoing task.

### `/codex:adversarial-review`

Runs a **steerable** review that questions the chosen implementation and design.

It can be used to pressure-test assumptions, tradeoffs, failure modes, and whether a different approach would have been safer or simpler.

It uses the same review target selection as `/codex:review`, including `--base <ref>` for branch review.
It also supports `--wait` and `--background`. Unlike `/codex:review`, it can take extra focus text after the flags.

Use it when you want:

- a review before shipping that challenges the direction, not just the code details
- review focused on design choices, tradeoffs, hidden assumptions, and alternative approaches
- pressure-testing around specific risk areas like auth, data loss, rollback, race conditions, or reliability

Examples:

```bash
/codex:adversarial-review
/codex:adversarial-review --base main challenge whether this was the right caching and retry design
/codex:adversarial-review --background look for race conditions and question the chosen approach
```

This command is read-only. It does not fix code.

### `/codex:rescue`

Hands a task to Codex through the `codex:codex-rescue` subagent.

Use it when you want Codex to:

- investigate a bug
- try a fix
- continue a previous Codex task
- take a faster or cheaper pass with a smaller model

> [!NOTE]
> Depending on the task and the model you choose these tasks might take a long time and it's generally recommended to force the task to be in the background or move the agent to the background.

It supports `--background`, `--wait`, `--resume`, and `--fresh`. If you omit `--resume` and `--fresh`, the plugin can offer to continue the latest rescue thread for this repo.

Examples:

```bash
/codex:rescue investigate why the tests started failing
/codex:rescue fix the failing test with the smallest safe patch
/codex:rescue --resume apply the top fix from the last run
/codex:rescue --model gpt-5.4-mini --effort medium investigate the flaky integration test
/codex:rescue --model spark fix the issue quickly
/codex:rescue --background investigate the regression
```

You can also just ask for a task to be delegated to Codex:

```text
Ask Codex to redesign the database connection to be more resilient.
```

**Notes:**

- if you do not pass `--model` or `--effort`, Codex chooses its own defaults.
- if you say `spark`, the plugin maps that to `gpt-5.3-codex-spark`
- follow-up rescue requests can continue the latest Codex task in the repo

### `/codex:plan`

Asks Codex for a structured implementation plan without editing any source.

Use it when you want to think before you build — Codex returns a plan with goals, constraints, the chosen approach plus 1-2 alternatives, concrete steps, risks, and verification.

The plan is written to `<repo>/.codex/plans/<slug>-<short-id>.md` by default. Override the location with `--output <path>`.

It supports `--wait`, `--background`, `--resume`, `--fresh`, `--model`, and `--effort`.

Examples:

```bash
/codex:plan -- migrate the auth middleware to async/await
/codex:plan --output docs/auth-plan.md -- redesign the connection pool
/codex:plan --resume -- factor in the new rate-limit constraint
/codex:plan --background --model spark -- outline the cache layer rewrite
```

This command is read-only. It does not modify source files — only the plan file under `.codex/plans/`.

### `/codex:ask`

Sends a quick read-only question about the repository to Codex.

Use it when you want a fast answer with file:line citations rather than a full review or rescue task. Codex will ask one clarifying question if your prompt is ambiguous instead of guessing.

It supports `--model` and `--effort`.

Examples:

```bash
/codex:ask -- which file owns the rate-limit configuration?
/codex:ask -- where do we serialize JWT claims into the session cookie?
/codex:ask --model spark -- summarize the request lifecycle for /api/login
```

This command is read-only. It does not edit files.

### `/codex:fanout`

Runs Claude and Codex on the same task in parallel git worktrees and compares the two attempts.

Use it when you want to:

- compare how Claude and Codex approach the same problem
- pick the stronger implementation, or hybridize the two
- pressure-test a tricky change with two independent attempts

The command creates isolated worktrees under `<repo>/.codex/fanouts/<id>/{codex,claude}` from your current `HEAD`. Each side gets the same task. After both finish, `compare` collects the diffs and runs a fanout judge that recommends `Codex`, `Claude`, `hybrid`, or `neither` with reasoning and merge guidance.

It refuses to run on a dirty working tree by default.

Examples:

```bash
/codex:fanout -- add input validation to the signup endpoint
/codex:fanout --model spark -- write the new request validator
/codex:fanout compare                # judge the most recent fanout
/codex:fanout compare <id>           # judge a specific fanout by id
/codex:fanout cleanup                # remove the most recent fanout's worktrees
/codex:fanout cleanup <id> --force   # remove a specific fanout, ignoring dirty state
```

State for each fanout is persisted under `.codex/fanouts/<id>/` so you can compare or clean up later.

### `/codex:use`

Runs Codex with a Claude Code agent or skill imported as prompt context.

Use it when you want Codex to follow the methodology, voice, or workflow rules from a Claude Code asset without leaving the Codex task runtime.

Examples:

```bash
/codex:use agent engineering-code-reviewer -- review my current changes
/codex:use skill frontend-design -- redesign the dashboard hero
/codex:use agent engineering-frontend-developer --skill frontend-design -- improve this UI
/codex:use skill superpowers:brainstorming -- help me think through caching strategy
/codex:use agent engineering-backend-architect --write --background -- draft the new auth service
```

It searches project `.claude` assets first, then user-level `~/.claude` assets, then enabled Claude Code plugins. Plugin assets can be selected with `plugin:name` syntax such as `superpowers:brainstorming`.

By default `/codex:use` is read-only. Add `--write` when Codex should be allowed to edit the workspace.

### `/codex:status`

Shows running and recent Codex jobs for the current repository.

Examples:

```bash
/codex:status
/codex:status task-abc123
```

Use it to:

- check progress on background work
- see the latest completed job
- confirm whether a task is still running

### `/codex:result`

Shows the final stored Codex output for a finished job.
When available, it also includes the Codex session ID so you can reopen that run directly in Codex with `codex resume <session-id>`.

Examples:

```bash
/codex:result
/codex:result task-abc123
```

### `/codex:cancel`

Cancels an active background Codex job.

Examples:

```bash
/codex:cancel
/codex:cancel task-abc123
```

### `/codex:relief`

Hands off the current Claude Code session to Codex. Useful when Claude Code hits a usage limit, when you want to migrate a long session to Codex, or when Claude Code is unavailable and you need to keep working from a terminal.

Relief reads the most recent Claude Code transcript for the current working directory, extracts a compacted briefing (any `/compact` summaries, the latest plan or todo list, the last few exchanges, and a manifest of touched files), writes it to `~/.claude/codex-relief-briefings/`, and launches `codex` with the briefing path as the initial prompt.

Examples:

```bash
/codex:relief                              # use the most recent session in this repo
/codex:relief --pick                       # pick a session interactively
/codex:relief --session <uuid>             # use an explicit Claude session id
/codex:relief --resume-job task-abc123     # resume a recent Codex job and inject the briefing
/codex:relief --fresh                      # start a brand-new Codex session
/codex:relief --print-only                 # just write the briefing, do not launch Codex
```

To run `codex-relief` from a terminal (the case when Claude Code is rate-limited or otherwise unavailable), install the local shim once:

```bash
/codex:setup --install-relief-shim
```

That writes a small `codex-relief` (or `codex-relief.cmd` on Windows) wrapper to `~/.local/bin` (or `~/bin` on Windows). Add `--shim-dir <path>` to choose a different directory, or `--dry-run` to preview without writing. After the shim is on `PATH`, you can run `codex-relief` from any terminal — even when Claude Code itself is offline.

### `/codex:setup`

Checks whether Codex is installed and authenticated.
If Codex is missing and npm is available, it can offer to install Codex for you.

You can also use `/codex:setup` to manage the optional review gate or install the `codex-relief` terminal shim.

#### Enabling review gate

```bash
/codex:setup --enable-review-gate
/codex:setup --disable-review-gate
```

When the review gate is enabled, the plugin uses a `Stop` hook to run a targeted Codex review based on Claude's response. If that review finds issues, the stop is blocked so Claude can address them first.

> [!WARNING]
> The review gate can create a long-running Claude/Codex loop and may drain usage limits quickly. Only enable it when you plan to actively monitor the session.

## Typical Flows

### Review Before Shipping

```bash
/codex:review
```

### Hand A Problem To Codex

```bash
/codex:rescue investigate why the build is failing in CI
```

### Start Something Long-Running

```bash
/codex:adversarial-review --background
/codex:rescue --background investigate the flaky test
```

Then check in with:

```bash
/codex:status
/codex:result
```

## Codex Integration

The Codex plugin wraps the [Codex app server](https://developers.openai.com/codex/app-server). It uses the global `codex` binary installed in your environment and [applies the same configuration](https://developers.openai.com/codex/config-basic).

### Common Configurations

If you want to change the default reasoning effort or the default model that gets used by the plugin, you can define that inside your user-level or project-level `config.toml`. For example to always use `gpt-5.4-mini` on `high` for a specific project you can add the following to a `.codex/config.toml` file at the root of the directory you started Claude in:

```toml
model = "gpt-5.4-mini"
model_reasoning_effort = "high"
```

Your configuration will be picked up based on:

- user-level config in `~/.codex/config.toml`
- project-level overrides in `.codex/config.toml`
- project-level overrides only load when the [project is trusted](https://developers.openai.com/codex/config-advanced#project-config-files-codexconfigtoml)

Check out the Codex docs for more [configuration options](https://developers.openai.com/codex/config-reference).

### Moving The Work Over To Codex

Delegated tasks and any [stop gate](#what-does-the-review-gate-do) run can also be directly resumed inside Codex by running `codex resume` either with the specific session ID you received from running `/codex:result` or `/codex:status` or by selecting it from the list.

This way you can review the Codex work or continue the work there.

## FAQ

### Do I need a separate Codex account for this plugin?

If you are already signed into Codex on this machine, that account should work immediately here too. This plugin uses your local Codex CLI authentication.

If you only use Claude Code today and have not used Codex yet, you will also need to sign in to Codex with either a ChatGPT account or an API key. [Codex is available with your ChatGPT subscription](https://developers.openai.com/codex/pricing/), and [`codex login`](https://developers.openai.com/codex/cli/reference/#codex-login) supports both ChatGPT and API key sign-in. Run `/codex:setup` to check whether Codex is ready, and use `!codex login` if it is not.

### Does the plugin use a separate Codex runtime?

No. This plugin delegates through your local [Codex CLI](https://developers.openai.com/codex/cli/) and [Codex app server](https://developers.openai.com/codex/app-server/) on the same machine.

That means:

- it uses the same Codex install you would use directly
- it uses the same local authentication state
- it uses the same repository checkout and machine-local environment

### Will it use the same Codex config I already have?

Yes. If you already use Codex, the plugin picks up the same [configuration](#common-configurations).

### Can I keep using my current API key or base URL setup?

Yes. Because the plugin uses your local Codex CLI, your existing sign-in method and config still apply.

If you need to point the built-in OpenAI provider at a different endpoint, set `openai_base_url` in your [Codex config](https://developers.openai.com/codex/config-advanced/#config-and-state-locations).
