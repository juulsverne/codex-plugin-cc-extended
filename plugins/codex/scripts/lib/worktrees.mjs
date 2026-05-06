import fs from "node:fs";
import path from "node:path";

import { getWorkingTreeState } from "./git.mjs";
import { formatCommandFailure, runCommand, runCommandChecked } from "./process.mjs";
import { resolveStateDir } from "./state.mjs";
import { slugFromTask } from "./plan-files.mjs";

const FANOUTS_DIR_NAME = "fanouts";

function git(cwd, args, options = {}) {
  return runCommand("git", args, { cwd, ...options });
}

function gitChecked(cwd, args, options = {}) {
  return runCommandChecked("git", args, { cwd, ...options });
}

function fanoutsDir(cwd) {
  return path.join(resolveStateDir(cwd), FANOUTS_DIR_NAME);
}

function fanoutStatePath(cwd, id) {
  return path.join(fanoutsDir(cwd), `${id}.json`);
}

function ensureFanoutsDir(cwd) {
  fs.mkdirSync(fanoutsDir(cwd), { recursive: true });
}

export function generateFanoutId() {
  return `fan-${Math.random().toString(16).slice(2, 6).padEnd(4, "0")}`;
}

export function getRepoRoot(cwd) {
  return gitChecked(cwd, ["rev-parse", "--show-toplevel"]).stdout.trim();
}

export function getHeadSha(cwd) {
  return gitChecked(cwd, ["rev-parse", "--verify", "HEAD"]).stdout.trim();
}

export function getFanoutWorktreeBase(cwd, id) {
  const commonDirRaw = gitChecked(cwd, ["rev-parse", "--git-common-dir"]).stdout.trim();
  const commonDir = path.isAbsolute(commonDirRaw) ? commonDirRaw : path.resolve(cwd, commonDirRaw);
  return path.join(commonDir, "codex-fanouts", id);
}

export function createFanoutWorktrees({ cwd, task, id = generateFanoutId(), allowDirty = false } = {}) {
  const repoRoot = getRepoRoot(cwd);
  const state = getWorkingTreeState(repoRoot);
  if (state.isDirty && !allowDirty) {
    throw new Error("Refusing to start fanout with a dirty working tree. Commit/stash changes or pass --allow-dirty.");
  }

  const baseSha = getHeadSha(repoRoot);
  const slug = slugFromTask(task, { maxLength: 36 });
  const root = getFanoutWorktreeBase(repoRoot, id);
  const codexWorktree = path.join(root, "codex");
  const claudeWorktree = path.join(root, "claude");
  const codexBranch = `codex-fanout/${slug}-${id}-codex`;
  const claudeBranch = `codex-fanout/${slug}-${id}-claude`;

  fs.mkdirSync(root, { recursive: true });

  const created = [];
  try {
    gitChecked(repoRoot, ["worktree", "add", "-b", codexBranch, codexWorktree, baseSha]);
    created.push(codexWorktree);
    gitChecked(repoRoot, ["worktree", "add", "-b", claudeBranch, claudeWorktree, baseSha]);
    created.push(claudeWorktree);
  } catch (error) {
    for (const worktree of created.reverse()) {
      git(repoRoot, ["worktree", "remove", "--force", worktree]);
    }
    throw error;
  }

  return {
    id,
    slug,
    task,
    baseSha,
    codexBranch,
    codexWorktree,
    claudeBranch,
    claudeWorktree,
    createdAt: new Date().toISOString()
  };
}

export function saveFanout(cwd, record) {
  ensureFanoutsDir(cwd);
  fs.writeFileSync(fanoutStatePath(cwd, record.id), `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return record;
}

export function loadFanout(cwd, id = null) {
  const records = listFanouts(cwd);
  if (id) {
    const exact = records.find((record) => record.id === id);
    if (!exact) {
      throw new Error(`No fanout found for ${id}.`);
    }
    return exact;
  }
  const latest = records[0] ?? null;
  if (!latest) {
    throw new Error("No fanout records found.");
  }
  return latest;
}

export function listFanouts(cwd) {
  const dir = fanoutsDir(cwd);
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((left, right) => String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? "")));
}

function branchExists(cwd, branch) {
  return git(cwd, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).status === 0;
}

function removeBranch(cwd, branch, force) {
  if (!branchExists(cwd, branch)) {
    return { branch, removed: false, skipped: true, message: "branch not found" };
  }

  const args = ["branch", force ? "-D" : "-d", branch];
  const result = git(cwd, args);
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    return { branch, removed: false, skipped: false, message: formatCommandFailure(result) };
  }
  return { branch, removed: true, skipped: false, message: result.stdout.trim() || result.stderr.trim() };
}

function removeWorktree(cwd, worktreePath) {
  if (!worktreePath || !fs.existsSync(worktreePath)) {
    return { path: worktreePath, removed: false, skipped: true, message: "worktree not found" };
  }
  let result = git(cwd, ["worktree", "remove", "--force", worktreePath]);
  if (result.status !== 0 && /permission denied|being used by another process/i.test(`${result.stderr}\n${result.stdout}`)) {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && result.status !== 0) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      result = git(cwd, ["worktree", "remove", "--force", worktreePath]);
    }
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(formatCommandFailure(result));
  }
  return { path: worktreePath, removed: true, skipped: false, message: result.stdout.trim() || result.stderr.trim() };
}

export function removeFanoutWorktrees(cwd, record, options = {}) {
  const repoRoot = getRepoRoot(cwd);
  const force = Boolean(options.force);
  const worktrees = [
    removeWorktree(repoRoot, record.codexWorktree),
    removeWorktree(repoRoot, record.claudeWorktree)
  ];
  const branches = [
    removeBranch(repoRoot, record.codexBranch, force),
    removeBranch(repoRoot, record.claudeBranch, force)
  ];
  const stateFile = fanoutStatePath(repoRoot, record.id);
  if (fs.existsSync(stateFile)) {
    fs.unlinkSync(stateFile);
  }
  return { id: record.id, worktrees, branches };
}

export function collectFanoutDiff(cwd, record, role, options = {}) {
  const repoRoot = getRepoRoot(cwd);
  const branch = role === "claude" ? record.claudeBranch : record.codexBranch;
  const range = `${record.baseSha}..${branch}`;
  const maxPatchBytes = options.maxPatchBytes ?? 196000;
  const fileList = gitChecked(repoRoot, ["diff", "--name-only", range]).stdout.trim().split(/\r?\n/).filter(Boolean);
  const diffstat = gitChecked(repoRoot, ["diff", "--stat", range]).stdout.trim();
  let patch = gitChecked(repoRoot, ["diff", "--binary", "--no-ext-diff", "--submodule=diff", range], {
    maxBuffer: maxPatchBytes + 1
  }).stdout;
  let truncated = false;
  if (Buffer.byteLength(patch, "utf8") > maxPatchBytes) {
    patch = patch.slice(0, maxPatchBytes);
    truncated = true;
  }
  return {
    role,
    branch,
    range,
    fileList,
    diffstat,
    patch,
    truncated
  };
}
