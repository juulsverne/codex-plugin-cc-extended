import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { makeTempDir } from "./helpers.mjs";
import {
  encodeProjectDir,
  findSessionById,
  findSessions,
  readSession,
  selectSession,
  extractToolUses
} from "../plugins/codex/scripts/lib/claude-session.mjs";

function writeJsonl(filePath, records) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
}

function writeFakeClaudeHome(homeDir) {
  return path.join(homeDir, ".claude", "projects");
}

function makeUserRecord({ text = "Hello", timestamp = "2026-04-30T10:00:00Z", sessionId = "sess-1" } = {}) {
  return {
    type: "user",
    message: { role: "user", content: text },
    timestamp,
    sessionId,
    cwd: "/tmp/proj"
  };
}

function makeAssistantText({ text, timestamp = "2026-04-30T10:00:01Z" }) {
  return {
    type: "assistant",
    message: { role: "assistant", content: [{ type: "text", text }] },
    timestamp,
    cwd: "/tmp/proj"
  };
}

function makeToolUse({ name, input, timestamp = "2026-04-30T10:00:02Z" }) {
  return {
    type: "assistant",
    message: { role: "assistant", content: [{ type: "tool_use", id: "tu1", name, input }] },
    timestamp,
    cwd: "/tmp/proj"
  };
}

function makeToolResult({ toolUseId = "tu1", content = "ok", timestamp = "2026-04-30T10:00:03Z" } = {}) {
  return {
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content }] },
    timestamp
  };
}

test("encodeProjectDir replaces colon, slash, backslash, and space with hyphen", () => {
  assert.equal(encodeProjectDir("D:\\Coding Projects\\foo bar"), "D--Coding-Projects-foo-bar");
  assert.equal(encodeProjectDir("/home/elija/foo"), "-home-elija-foo");
  assert.equal(encodeProjectDir("C:\\Users\\elija"), "C--Users-elija");
});

test("findSessions returns nothing when projects root missing", () => {
  const home = makeTempDir();
  const sessions = findSessions({ homeDir: home, scope: "global" });
  assert.deepEqual(sessions, []);
});

test("findSessions scope=cwd matches the encoded directory", () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  const cwd = path.join(makeTempDir(), "my proj");
  fs.mkdirSync(cwd, { recursive: true });
  const encoded = encodeProjectDir(cwd);

  const file = path.join(projectsRoot, encoded, "abcd.jsonl");
  writeJsonl(file, [makeUserRecord({ text: "first message" })]);

  const matches = findSessions({ homeDir: home, scope: "cwd", cwd });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].sessionId, "abcd");
  assert.match(matches[0].firstUserMessage, /first message/);
});

test("findSessions scope=global returns all sessions sorted by mtime desc", () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  const a = path.join(projectsRoot, "P1", "older.jsonl");
  const b = path.join(projectsRoot, "P2", "newer.jsonl");
  writeJsonl(a, [makeUserRecord({ text: "old" })]);
  writeJsonl(b, [makeUserRecord({ text: "new" })]);
  fs.utimesSync(a, new Date("2026-01-01"), new Date("2026-01-01"));
  fs.utimesSync(b, new Date("2026-04-01"), new Date("2026-04-01"));

  const sessions = findSessions({ homeDir: home, scope: "global" });
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].sessionId, "newer");
  assert.equal(sessions[1].sessionId, "older");
});

test("findSessionById resolves by uuid across all projects", () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  const target = path.join(projectsRoot, "P1", "0e53c229-2ce5-4189-827d-b57ddd265fd3.jsonl");
  writeJsonl(target, [makeUserRecord()]);

  const found = findSessionById("0e53c229-2ce5-4189-827d-b57ddd265fd3", { homeDir: home });
  assert.ok(found);
  assert.equal(path.resolve(found.path), path.resolve(target));
});

test("findSessionById accepts an explicit file path", () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  const target = path.join(projectsRoot, "P1", "abcd.jsonl");
  writeJsonl(target, [makeUserRecord()]);

  const found = findSessionById(target, { homeDir: home });
  assert.ok(found);
  assert.equal(path.resolve(found.path), path.resolve(target));
});

test("selectSession with --session resolves explicit ids", async () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  writeJsonl(path.join(projectsRoot, "P1", "11111111-1111-1111-1111-111111111111.jsonl"), [makeUserRecord()]);

  const session = await selectSession({
    options: { session: "11111111-1111-1111-1111-111111111111", homeDir: home }
  });
  assert.equal(session.sessionId, "11111111-1111-1111-1111-111111111111");
});

test("selectSession with --session and unknown id throws with suggestions", async () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  writeJsonl(path.join(projectsRoot, "P1", "11111111-1111-1111-1111-111111111111.jsonl"), [makeUserRecord()]);

  await assert.rejects(
    () => selectSession({ options: { session: "deadbeef", homeDir: home } }),
    (err) => /No Claude Code session found for "deadbeef"/.test(err.message)
  );
});

test("selectSession with --pick uses provided picker", async () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  writeJsonl(path.join(projectsRoot, "P1", "alpha.jsonl"), [makeUserRecord({ text: "alpha first" })]);
  writeJsonl(path.join(projectsRoot, "P2", "beta.jsonl"), [makeUserRecord({ text: "beta first" })]);

  const session = await selectSession(
    { options: { pick: true, homeDir: home } },
    { pickSession: (sessions) => sessions.find((s) => s.sessionId === "beta") }
  );
  assert.equal(session.sessionId, "beta");
});

test("selectSession defaults to most recent in cwd", async () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  const cwd = makeTempDir();
  const encoded = encodeProjectDir(cwd);
  const older = path.join(projectsRoot, encoded, "older.jsonl");
  const newer = path.join(projectsRoot, encoded, "newer.jsonl");
  writeJsonl(older, [makeUserRecord({ text: "old" })]);
  writeJsonl(newer, [makeUserRecord({ text: "new" })]);
  fs.utimesSync(older, new Date("2026-01-01"), new Date("2026-01-01"));
  fs.utimesSync(newer, new Date("2026-04-01"), new Date("2026-04-01"));

  const session = await selectSession({ cwd, options: { homeDir: home, cwd } });
  assert.equal(session.sessionId, "newer");
});

test("selectSession errors with suggestions when cwd has no sessions", async () => {
  const home = makeTempDir();
  const projectsRoot = writeFakeClaudeHome(home);
  writeJsonl(path.join(projectsRoot, "OTHER", "abcd.jsonl"), [makeUserRecord()]);
  const cwd = makeTempDir();

  await assert.rejects(
    () => selectSession({ cwd, options: { homeDir: home, cwd } }),
    (err) => /No Claude Code session found for the current cwd/.test(err.message)
  );
});

test("readSession streams events, captures summaries, and skips malformed lines", () => {
  const dir = makeTempDir();
  const file = path.join(dir, "x.jsonl");
  const lines = [
    JSON.stringify(makeUserRecord({ text: "first user message" })),
    "{not json",
    JSON.stringify(makeAssistantText({ text: "assistant says hello" })),
    JSON.stringify({ type: "summary", summary: "previously, on this session..." }),
    JSON.stringify(makeUserRecord({ text: "follow up" }))
  ].join("\n");
  fs.writeFileSync(file, lines + "\n");

  const session = readSession(file);
  assert.equal(session.parseFailures, 1);
  assert.equal(session.summaries.length, 1);
  assert.match(session.summaries[0].summary, /previously/);
  assert.equal(session.turns.filter((t) => t.role === "user").length, 2);
  assert.equal(session.turns.filter((t) => t.role === "assistant").length, 1);
});

test("readSession ignores tool_result-only user records when extracting turns", () => {
  const dir = makeTempDir();
  const file = path.join(dir, "x.jsonl");
  fs.writeFileSync(
    file,
    [
      JSON.stringify(makeUserRecord({ text: "real user message" })),
      JSON.stringify(makeToolResult()),
      JSON.stringify(makeAssistantText({ text: "ok" }))
    ].join("\n") + "\n"
  );

  const session = readSession(file);
  const userTurns = session.turns.filter((t) => t.role === "user");
  assert.equal(userTurns.length, 1);
  assert.equal(userTurns[0].text, "real user message");
});

test("extractToolUses returns latest TodoWrite and Edit tool uses", () => {
  const dir = makeTempDir();
  const file = path.join(dir, "x.jsonl");
  fs.writeFileSync(
    file,
    [
      JSON.stringify(makeToolUse({ name: "TodoWrite", input: { todos: [{ content: "first", status: "completed" }] } })),
      JSON.stringify(makeToolUse({ name: "Edit", input: { file_path: "/a.txt" } })),
      JSON.stringify(makeToolUse({ name: "TodoWrite", input: { todos: [{ content: "latest", status: "in_progress" }] } }))
    ].join("\n") + "\n"
  );

  const session = readSession(file);
  const todos = extractToolUses(session.events, ["TodoWrite"]);
  assert.equal(todos.length, 2);
  assert.equal(todos[1].input.todos[0].content, "latest");

  const edits = extractToolUses(session.events, ["Edit"]);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].input.file_path, "/a.txt");
});
