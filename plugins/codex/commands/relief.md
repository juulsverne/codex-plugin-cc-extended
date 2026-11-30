---
description: Hand off the current Claude Code session to Codex when you hit a usage limit or want to migrate
argument-hint: '[--pick] [--session <id>] [--resume-job <id>] [--fresh] [--model <model>] [--print-only] [--save-to <path>]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-companion.mjs" relief "$ARGUMENTS"`
