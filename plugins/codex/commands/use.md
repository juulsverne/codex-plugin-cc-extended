---
description: Run Codex with an imported Claude Code agent or skill as prompt context
argument-hint: '<agent|skill> <name> [--skill <name>] [--write] [--background|--wait] [--resume|--fresh] [--model <model|spark>] [--effort <none|minimal|low|medium|high|xhigh>] -- <task>'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-companion.mjs" use "$ARGUMENTS"`

Present the command output to the user exactly as returned. Do not summarize or rewrite it.
