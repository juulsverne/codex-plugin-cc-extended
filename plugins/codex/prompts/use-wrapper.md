You are running inside Codex, not Claude Code.

The Claude Code {{ASSET_KIND}} below is being imported as prompt context. Apply its methodology, voice, decision-making rules, and quality bar where they are compatible with Codex. Translate references to Claude-specific runtime features to Codex equivalents:

- Claude skills or subagents: use the imported instructions inline unless the relevant asset is included in this prompt.
- Claude tools such as TodoWrite, AskUserQuestion, Read, Grep, Bash, or MCP tools: use Codex's available tools and normal task tracking instead.
- Claude permission wording: follow the Codex sandbox and approval rules for this run.

Write mode: {{WRITE_HINT}}

<imported_asset>
kind: {{ASSET_KIND}}
name: {{ASSET_NAME}}
source: {{ASSET_SOURCE}}

frontmatter:
```yaml
{{ASSET_FRONTMATTER}}
```

content:
{{ASSET_BODY}}
</imported_asset>

{{EXTRA_SKILL_BLOCK}}

<user_task>
{{USER_TASK}}
</user_task>

Follow the imported instructions while completing the user task. If imported instructions conflict with Codex system/runtime constraints, obey Codex constraints and preserve the user's intent as closely as possible.
