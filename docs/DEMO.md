# Demo Guide

This guide shows what the five new commands look like in practice and how to record a short demo GIF for your portfolio.

## Suggested 60-second demo flow

The most visually compelling command for a portfolio demo is `/codex:fanout` — it shows two AI implementations racing on the same task, then a judge picking a winner. Here is a full minute that lands well on a portfolio:

```bash
# 1. Setup check (5s)
/codex:setup

# 2. Quick read-only consult (10s)
/codex:ask -- where is rate-limiting applied to the public API?

# 3. Plan something concrete (15s)
/codex:plan -- add request validation to the signup endpoint

# 4. Run Claude vs Codex in parallel (20s)
/codex:fanout -- add request validation to the signup endpoint
/codex:fanout compare

# 5. Show the verdict + cleanup (10s)
/codex:fanout cleanup --force
```

## Per-command transcripts

### `/codex:relief`

```
$ /codex:relief --print-only
Relief briefing for project: codex-plugin-cc-extended
Source session: 7c1b...
Briefing path: ~/.claude/codex-relief-briefings/7c1b....md

Briefing summary:
  - 3 compact summaries
  - 12 active TODOs from latest TodoWrite
  - 1 approved plan (last ExitPlanMode)
  - 8 recent turns
  - 24 files in manifest

Run `codex` with this briefing to resume the session.
```

### `/codex:ask`

```
$ /codex:ask -- which file owns the rate-limit config?
The rate-limit configuration is owned by:
  src/middleware/rate-limit.ts:14   (LIMIT_PER_MINUTE constant)
  src/config/runtime.ts:42          (loadRateLimitConfig loader)

The middleware reads from runtime config at startup; per-route overrides
are declared in src/api/routes/*.ts via the rateLimit() decorator.
```

### `/codex:plan`

```
$ /codex:plan -- migrate auth middleware to async/await
Plan written to .codex/plans/migrate-auth-middleware-to-async-await-a3f9c2.md

## Goals
- Replace callback-style middleware with native async functions
- Preserve existing error handling semantics
- Maintain backward compat for downstream consumers

## Constraints
- Cannot break the public middleware contract in src/middleware/index.ts
- Must keep current Express version (4.x) compatibility

## Approach
Use util.promisify for the legacy callback wrappers, then refactor in
two passes: pass 1 wraps existing handlers, pass 2 inlines the async
bodies. Alternative: rewrite as native async in one pass — riskier but
cleaner final state.

## Steps
1. Add async wrapper utility in src/middleware/_async.ts
2. Migrate auth.middleware.ts (10 handlers)
3. Migrate rate-limit.middleware.ts (4 handlers)
4. Update integration tests for new error propagation
5. Remove the wrapper utility once all middleware is migrated

## Risks
- Async errors in Express 4 require explicit next(err) — easy to miss
- Test fixtures may rely on callback timing

## Verification
- Run npm test:integration before and after each pass
- Manual smoke: hit /api/login and confirm 401 still propagates
```

### `/codex:fanout`

```
$ /codex:fanout -- add input validation to the signup endpoint
Created fanout f4a9c8 with two worktrees:
  .codex/fanouts/f4a9c8/codex   (branch: codex-fanout/f4a9c8/codex)
  .codex/fanouts/f4a9c8/claude  (branch: codex-fanout/f4a9c8/claude)

Codex side: launched as task-9c1f3a (background)
Claude side: ready for /codex:fanout claude-task f4a9c8

$ /codex:status
| Job ID    | Kind    | Status     | Phase  | Elapsed |
|-----------|---------|------------|--------|---------|
| f4a9c8    | fanout  | running    | codex  | 00:01:42|

$ /codex:fanout compare
Recommendation: hybrid

Reasoning:
- Codex caught the missing email-format check Claude missed.
- Claude wrote tighter zod schemas with better error messages.
- Both sides handled the empty-body case correctly.

Merge guidance:
- Take Claude's zod schema definitions
- Take Codex's email-format regex and the spec for it
- Keep Claude's error response format

$ /codex:fanout cleanup --force
Removed 2 worktrees and 2 branches for fanout f4a9c8.
```

### `/codex:use`

```
$ /codex:use skill superpowers:brainstorming -- think through caching tradeoffs
Imported skill: superpowers:brainstorming (with 2 reference files)
Running Codex in read-only mode with the brainstorming skill as prompt context.

[Codex applies the brainstorming methodology to the caching question,
returns its analysis verbatim.]
```

## Recording a real GIF

For a portfolio asset, capture a real terminal session:

### Option A — asciinema (recommended; lightweight, text-based)

```bash
npm install -g asciinema asciinema-gif
asciinema rec demo.cast
# run the demo flow above
# Ctrl+D to stop recording
asciinema-gif demo.cast docs/plugin-demo.gif
```

### Option B — terminalizer (full GIF, more polish)

```bash
npm install -g terminalizer
terminalizer record demo
# run the demo flow
terminalizer render demo --output docs/plugin-demo.gif
```

### Option C — OBS or ScreenToGif (any terminal, plus visible Claude Code window)

Best when you want the actual Claude Code UI in the recording, not just a terminal. ScreenToGif (Windows) is free and produces clean GIFs out of the box.

## Where to put the demo

Once recorded, save as `docs/plugin-demo.gif` and add this near the top of `README.md` (right under the "At a glance" section):

```markdown
![Plugin demo](docs/plugin-demo.gif)
```

Keep the GIF under ~5 MB so GitHub's file viewer renders it cleanly. If it's larger, use ScreenToGif's optimization or render at 720p instead of 1080p.
