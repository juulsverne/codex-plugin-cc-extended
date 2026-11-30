---
description: Run a Claude-vs-Codex fanout in separate worktrees and compare the results
argument-hint: '[--model <model|spark>] [--effort <none|minimal|low|medium|high|xhigh>] -- <task> | compare [<id>] | cleanup [<id>] [--force]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-companion.mjs" fanout "$ARGUMENTS"`

Present the command output to the user exactly as returned. Do not summarize or rewrite it.
