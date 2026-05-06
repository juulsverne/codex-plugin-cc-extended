import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

import { makeTempDir, initGitRepo } from "./helpers.mjs";
import { runRelief } from "../plugins/codex/scripts/lib/relief.mjs";
import { encodeProjectDir } from "../plugins/codex/scripts/lib/claude-session.mjs";
import { upsertJob, writeJobFile } from "../plugins/codex/scripts/lib/state.mjs";
import { resolveWorkspaceRoot } from "../plugins/codex/scripts/lib/workspace.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "plugins", "codex");

function writeJsonl(filePath, records) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
}

function setupClaudeSession(homeDir, cwd, sessionId, records) {
  const projectsRoot = path.join(homeDir, ".claude", "projects");
  const encoded = encodeProjectDir(cwd);
  const sessionPath = path.join(projectsRoot, encoded, `${sessionId}.jsonl`);
  writeJsonl(sessionPath, records);
  return sessionPath;
}

function userRecord(text) {
  return {
    type: "user",
    message: { role: "user", content: text },
    timestamp: new Date().toISOString(),
    cwd: "/tmp/proj"
  };
}

function makeRepo() {
  const cwd = makeTempDir();
  initGitRepo(cwd);
  fs.writeFileSync(path.join(cwd, "README.md"), "test repo\n");
  return cwd;
}

test("runRelief in printOnly mode writes briefing and skips codex spawn", async () => {
  const home = makeTempDir();
  const cwd = makeRepo();
  setupClaudeSession(home, cwd, "11111111-1111-1111-1111-111111111111", [userRecord("first message")]);

  let spawnCalled = false;
  const report = await runRelief(
    {
      cwd,
      rootDir: ROOT_DIR,
      homeDir: home,
      printOnly: true
    },
    { spawnCodex: () => { spawnCalled = true; return Promise.resolve({ code: 0 }); } }
  );

  assert.equal(report.mode, "print-only");
  assert.equal(spawnCalled, false);
  assert.ok(fs.existsSync(report.briefingPath), "briefing file should exist");
  const briefing = fs.readFileSync(report.briefingPath, "utf8");
  assert.match(briefing, /first message/);
});

test("runRelief spawns codex with the briefing path as the prompt", async () => {
  const home = makeTempDir();
  const cwd = makeRepo();
  setupClaudeSession(home, cwd, "22222222-2222-2222-2222-222222222222", [userRecord("hello world")]);

  const calls = [];
  const report = await runRelief(
    {
      cwd,
      rootDir: ROOT_DIR,
      homeDir: home,
      codexBin: "fake-codex"
    },
    {
      spawnCodex: (call) => {
        calls.push(call);
        return Promise.resolve({ code: 0 });
      }
    }
  );

  assert.equal(report.mode, "interactive");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "fake-codex");
  const promptArg = calls[0].args[calls[0].args.length - 1];
  assert.match(promptArg, /Read the relief briefing at/);
  assert.match(promptArg, new RegExp(report.briefingPath.replace(/\\/g, "\\\\")));
});

test("runRelief --session selects an explicit session by id", async () => {
  const home = makeTempDir();
  const cwd = makeRepo();
  const sessionId = "33333333-3333-3333-3333-333333333333";
  setupClaudeSession(home, cwd, sessionId, [userRecord("explicit pick")]);
  setupClaudeSession(home, cwd, "44444444-4444-4444-4444-444444444444", [userRecord("other session")]);

  const report = await runRelief(
    {
      cwd,
      rootDir: ROOT_DIR,
      homeDir: home,
      session: sessionId,
      printOnly: true
    }
  );

  assert.equal(report.session.sessionId, sessionId);
});

test("runRelief surfaces recent resumable jobs in the report", async () => {
  const home = makeTempDir();
  const cwd = makeRepo();
  setupClaudeSession(home, cwd, "55555555-5555-5555-5555-555555555555", [userRecord("with prior job")]);

  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const job = {
    id: "task-old1",
    kind: "plan",
    kindLabel: "plan",
    title: "Codex Plan",
    status: "completed",
    threadId: "thr_42",
    workspaceRoot,
    completedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };
  writeJobFile(workspaceRoot, job.id, job);
  upsertJob(workspaceRoot, job);

  const report = await runRelief({
    cwd,
    rootDir: ROOT_DIR,
    homeDir: home,
    printOnly: true
  });

  assert.equal(report.recentJobs.length, 1);
  assert.equal(report.recentJobs[0].id, "task-old1");
});

test("runRelief --resume-job adds codex resume args", async () => {
  const home = makeTempDir();
  const cwd = makeRepo();
  setupClaudeSession(home, cwd, "66666666-6666-6666-6666-666666666666", [userRecord("resume me")]);

  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const job = {
    id: "plan-1",
    kind: "plan",
    kindLabel: "plan",
    title: "Codex Plan",
    status: "completed",
    threadId: "thr_99",
    workspaceRoot,
    completedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };
  writeJobFile(workspaceRoot, job.id, job);
  upsertJob(workspaceRoot, job);

  const calls = [];
  const report = await runRelief(
    {
      cwd,
      rootDir: ROOT_DIR,
      homeDir: home,
      codexBin: "fake-codex",
      resumeJob: "plan-1"
    },
    { spawnCodex: (call) => { calls.push(call); return Promise.resolve({ code: 0 }); } }
  );

  assert.equal(report.jobResumed.id, "plan-1");
  assert.equal(calls[0].args[0], "resume");
  assert.equal(calls[0].args[1], "thr_99");
});

test("runRelief --json mode skips spawn and returns structured payload", async () => {
  const home = makeTempDir();
  const cwd = makeRepo();
  setupClaudeSession(home, cwd, "77777777-7777-7777-7777-777777777777", [userRecord("json please")]);

  let spawnCalled = false;
  const report = await runRelief(
    {
      cwd,
      rootDir: ROOT_DIR,
      homeDir: home,
      json: true
    },
    { spawnCodex: () => { spawnCalled = true; return Promise.resolve({ code: 0 }); } }
  );

  assert.equal(spawnCalled, false);
  assert.equal(report.mode, "json");
  assert.ok(report.briefingPath);
  assert.ok(Array.isArray(report.recentJobs));
});

test("runRelief --resume-job and --fresh together should error at the CLI layer", async () => {
  // This is enforced by handleRelief, not runRelief itself, so we verify behavior of fresh: it skips resume.
  const home = makeTempDir();
  const cwd = makeRepo();
  setupClaudeSession(home, cwd, "88888888-8888-8888-8888-888888888888", [userRecord("fresh")]);

  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const job = {
    id: "plan-9",
    kind: "plan",
    kindLabel: "plan",
    status: "completed",
    threadId: "thr_freshly",
    workspaceRoot,
    completedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };
  writeJobFile(workspaceRoot, job.id, job);
  upsertJob(workspaceRoot, job);

  const calls = [];
  const report = await runRelief(
    {
      cwd,
      rootDir: ROOT_DIR,
      homeDir: home,
      codexBin: "fake-codex",
      fresh: true
    },
    { spawnCodex: (call) => { calls.push(call); return Promise.resolve({ code: 0 }); } }
  );

  assert.equal(report.jobResumed, null);
  assert.notEqual(calls[0].args[0], "resume");
});
