# Changelog

## Unreleased

- Added `/codex:relief` to hand off the current Claude Code session to Codex via a generated briefing, with optional terminal shim (`codex-relief`) installable through `/codex:setup --install-relief-shim`.
- Added `/codex:ask` for quick read-only repo questions routed through Codex.
- Added `/codex:plan` to ask Codex for a structured implementation plan written to `.codex/plans/` without editing source.
- Added `/codex:fanout` to run Claude and Codex on the same task in parallel git worktrees, compare the diffs, and pick a winner.
- Added `/codex:use` to run Codex with an imported Claude Code agent or skill as prompt context, with project / user / plugin asset resolution.
- Added shared helpers: `claude-assets`, `claude-session`, `briefing`, `plan-files`, `worktrees`, `relief-shim`, `relief`, plus expanded `render` and `job-control` modules.
- Quoted `$ARGUMENTS` in `cancel`, `result`, and `status` commands to avoid shell-splitting issues with multi-token arguments.
- Declared `model` in the `codex-rescue` agent frontmatter so the subagent picks the intended model.
- Honor `--cwd` when reporting session runtime.
- Corrected the documented reasoning effort values in the README.

## 1.0.3

- Bumped plugin version to 1.0.3.
- Avoided embedding large adversarial review diffs to keep prompts within budget.
- Scoped the default `/codex:cancel` selection to the current Claude session so cross-session jobs are not affected by accident.
- Scoped implicit `task --resume-last` selection to the current Claude session.
- Used the Codex app-server auth status as the source of truth for readiness checks.
- Gracefully handled unsupported `thread/name/set` calls on older Codex CLIs.
- Inherited `process.env` in app-server spawns when no explicit env is provided.
- Respected `SHELL` on Windows for Git Bash.
- Fixed working-tree review crash on untracked directories.
- Reduced background task timing flakiness in tests.

## 1.0.2

- Bumped plugin version to 1.0.2.
- Fixed `/codex:rescue` `AskUserQuestion` contract so the prompt rendered correctly.
- Made the test suite portable across platforms.
- Resolved a Windows ENOENT when spawning the Codex app-server.
- Derived test repo roots from test file locations to remove environment assumptions.
- Added a pull request workflow that runs tests and build on CI.

## 1.0.1

- Bumped plugin version to 1.0.1.
- Added `shell: true` on Windows so `spawnSync` can resolve `.cmd` shims.
- Updated the README with plugin reload and setup instructions.

## 1.0.0

- Initial version of the Codex plugin for Claude Code.
