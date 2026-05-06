import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

import { assembleBriefing } from "../plugins/codex/scripts/lib/briefing.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "plugins", "codex");

function makeSession(overrides = {}) {
  return {
    path: "/tmp/sess.jsonl",
    sessionId: "sess-1",
    cwd: "/tmp/proj",
    events: [],
    summaries: [],
    turns: [],
    parseFailures: 0,
    ...overrides
  };
}

function userTurn(text) {
  return { role: "user", text, timestamp: "2026-04-30T10:00:00Z", kind: "user-message" };
}

function assistantTurn(text) {
  return { role: "assistant", text, timestamp: "2026-04-30T10:00:01Z", kind: "assistant-message" };
}

function toolUseEvent(name, input) {
  return {
    type: "assistant",
    message: { role: "assistant", content: [{ type: "tool_use", id: "tu", name, input }] }
  };
}

test("assembleBriefing fills in source metadata from session", () => {
  const session = makeSession({
    cwd: "/work/codex-plugin-cc-extended",
    sessionId: "abcd"
  });
  const { briefing } = assembleBriefing(session, { rootDir: ROOT_DIR });
  assert.match(briefing, /Project: codex-plugin-cc-extended/);
  assert.match(briefing, /Working directory: \/work\/codex-plugin-cc-extended/);
  assert.match(briefing, /Claude session id: abcd/);
});

test("assembleBriefing emits placeholders when nothing is captured", () => {
  const { briefing } = assembleBriefing(makeSession(), { rootDir: ROOT_DIR });
  assert.match(briefing, /Compacted summaries from Claude\r?\n\(none captured\)/);
  assert.match(briefing, /Active plan \/ todos\r?\n\(none\)/);
  assert.match(briefing, /\(no approved plan recorded\)/);
  assert.match(briefing, /\(no recent dialogue captured\)/);
  assert.match(briefing, /\(no files touched in this session\)/);
});

test("assembleBriefing renders the latest TodoWrite payload", () => {
  const session = makeSession({
    events: [
      toolUseEvent("TodoWrite", {
        todos: [
          { content: "earlier", status: "completed" }
        ]
      }),
      toolUseEvent("TodoWrite", {
        todos: [
          { content: "first task", status: "completed" },
          { content: "current task", status: "in_progress" },
          { content: "future task", status: "pending" }
        ]
      })
    ]
  });
  const { briefing } = assembleBriefing(session, { rootDir: ROOT_DIR });
  assert.match(briefing, /\[x\] first task/);
  assert.match(briefing, /\[>\] current task/);
  assert.match(briefing, /\[ \] future task/);
  assert.doesNotMatch(briefing, /earlier/);
});

test("assembleBriefing renders the latest ExitPlanMode plan", () => {
  const session = makeSession({
    events: [
      toolUseEvent("ExitPlanMode", { plan: "## Plan v1\n- step 1" }),
      toolUseEvent("ExitPlanMode", { plan: "## Plan v2\n- step a\n- step b" })
    ]
  });
  const { briefing } = assembleBriefing(session, { rootDir: ROOT_DIR });
  assert.match(briefing, /Plan v2/);
  assert.match(briefing, /step a/);
  assert.doesNotMatch(briefing, /Plan v1/);
});

test("assembleBriefing limits recent turns to maxRecentTurns", () => {
  const turns = [];
  for (let i = 1; i <= 12; i += 1) {
    turns.push(userTurn(`user message ${i}`));
    turns.push(assistantTurn(`assistant message ${i}`));
  }
  const session = makeSession({ turns });
  const { briefing } = assembleBriefing(session, { rootDir: ROOT_DIR, maxRecentTurns: 4 });
  assert.match(briefing, /assistant message 12/);
  assert.doesNotMatch(briefing, /user message 1\b/);
});

test("assembleBriefing builds a deduplicated file manifest", () => {
  const session = makeSession({
    events: [
      toolUseEvent("Read", { file_path: "/repo/src/a.ts" }),
      toolUseEvent("Read", { file_path: "/repo/src/a.ts" }),
      toolUseEvent("Edit", { file_path: "/repo/src/a.ts" }),
      toolUseEvent("Write", { file_path: "/repo/src/b.ts" })
    ]
  });
  const { briefing } = assembleBriefing(session, { rootDir: ROOT_DIR });
  assert.match(briefing, /\/repo\/src\/a\.ts \(edited, 3×\)/);
  assert.match(briefing, /\/repo\/src\/b\.ts \(edited, 1×\)/);
});

test("assembleBriefing surfaces compacted summaries when present", () => {
  const session = makeSession({
    summaries: [
      { type: "summary", summary: "Migrated auth middleware. Tests passing." },
      { type: "summary", summary: "Refactored billing service." }
    ]
  });
  const { briefing } = assembleBriefing(session, { rootDir: ROOT_DIR });
  assert.match(briefing, /Migrated auth middleware\. Tests passing\./);
  assert.match(briefing, /Refactored billing service\./);
});

test("assembleBriefing flags truncation when output exceeds the byte budget", () => {
  const longText = "x".repeat(5000);
  const turns = [];
  for (let i = 0; i < 12; i += 1) {
    turns.push(userTurn(longText));
    turns.push(assistantTurn(longText));
  }
  const session = makeSession({ turns });
  const result = assembleBriefing(session, { rootDir: ROOT_DIR, maxRecentTurns: 12, maxBriefingChars: 4000 });
  assert.equal(result.truncated, true);
  assert.ok(result.briefing.length <= 4000, `briefing length=${result.briefing.length}`);
});
