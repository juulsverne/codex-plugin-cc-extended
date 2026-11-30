---
description: Ask Codex for a structured implementation plan without editing source
argument-hint: '[--output <path>] [--resume|--fresh] [--background|--wait] [--model <model|spark>] [--effort <none|minimal|low|medium|high|xhigh>] -- <what to plan>'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-companion.mjs" plan "$ARGUMENTS"`

Present the command output to the user exactly as returned. Do not summarize or rewrite it.
