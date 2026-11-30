import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import {
  createFanoutWorktrees,
  loadFanout,
  removeFanoutWorktrees,
  saveFanout
} from "../plugins/codex/scripts/lib/worktrees.mjs";
import { initGitRepo, makeTempDir, run } from "./helpers.mjs";

function createRepo() {
  const repo = makeTempDir();
  initGitRepo(repo);
  fs.writeFileSync(path.join(repo, "README.md"), "hello\n");
  run("git", ["add", "README.md"], { cwd: repo });
  run("git", ["commit", "-m", "init"], { cwd: repo });
  return repo;
}

test("createFanoutWorktrees rejects dirty working tree without allowDirty", () => {
  const repo = createRepo();
  fs.writeFileSync(path.join(repo, "README.md"), "dirty\n");

  assert.throws(
    () => createFanoutWorktrees({ cwd: repo, task: "refactor request pipeline", id: "fan-dead" }),
    /dirty working tree/i
  );
});

test("fanout worktrees, branches, cleanup, and state round-trip", () => {
  const repo = createRepo();
  const record = createFanoutWorktrees({ cwd: repo, task: "refactor request pipeline", id: "fan-beef" });
  assert.equal(record.codexBranch, "codex-fanout/refactor-request-pipeline-fan-beef-codex");
  assert.equal(record.claudeBranch, "codex-fanout/refactor-request-pipeline-fan-beef-claude");
  assert.equal(fs.existsSync(record.codexWorktree), true);
  assert.equal(fs.existsSync(record.claudeWorktree), true);

  saveFanout(repo, record);
  assert.equal(loadFanout(repo, "fan-beef").id, "fan-beef");

  const cleanup = removeFanoutWorktrees(repo, record, { force: true });
  assert.equal(cleanup.worktrees.every((entry) => entry.removed), true);
  assert.equal(cleanup.branches.every((entry) => entry.removed), true);
  assert.equal(fs.existsSync(record.codexWorktree), false);
  assert.equal(fs.existsSync(record.claudeWorktree), false);
});
