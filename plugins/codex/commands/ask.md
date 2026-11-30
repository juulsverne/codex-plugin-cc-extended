---
description: Ask Codex a quick read-only question about the repository
argument-hint: '[--model <model|spark>] [--effort <none|minimal|low|medium|high|xhigh>] -- <question>'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-companion.mjs" ask "$ARGUMENTS"`

Present the command output to the user exactly as returned. Do not summarize or rewrite it.
