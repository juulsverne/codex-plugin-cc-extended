import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";

import { findSessions, readSession, selectSession } from "./claude-session.mjs";
import { assembleBriefing } from "./briefing.mjs";
import { listJobs } from "./state.mjs";
import { sortJobsNewestFirst } from "./job-control.mjs";
import { resolveWorkspaceRoot } from "./workspace.mjs";

const RECENT_JOB_WINDOW_MS = 30 * 60 * 1000;

function shortenPreview(text, max = 80) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max - 3)}...`;
}

export function listRecentResumableJobs(workspaceRoot, options = {}) {
  const now = options.now ?? Date.now();
  const windowMs = options.windowMs ?? RECENT_JOB_WINDOW_MS;
  const jobs = sortJobsNewestFirst(listJobs(workspaceRoot));
  return jobs.filter((job) => {
    if (!job.threadId) return false;
    if (job.status !== "completed" && job.status !== "failed" && job.status !== "cancelled") return false;
    const stamp = Date.parse(job.completedAt ?? job.updatedAt ?? job.createdAt ?? "");
    if (!Number.isFinite(stamp)) return false;
    return now - stamp <= windowMs;
  });
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function buildBriefingPath(claudeHome, sessionId) {
  const dir = path.join(claudeHome, "codex-relief-briefings");
  ensureDir(dir);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeSession = String(sessionId ?? "session").slice(0, 8);
  return path.join(dir, `relief-${stamp}-${safeSession}.md`);
}

function buildShortPrompt(briefingPath) {
  return `Read the relief briefing at ${briefingPath} and continue the work it describes. Verify the current state of the listed files before making changes.`;
}

function formatJobLine(job) {
  const elapsed = job.completedAt ?? job.updatedAt ?? job.createdAt ?? "(unknown)";
  return `${job.id} (${job.kindLabel ?? job.kind ?? "job"}, ${job.status}, ${elapsed})`;
}

function selectResumableJob(candidates, requestedId) {
  if (!requestedId) return null;
  const exact = candidates.find((job) => job.id === requestedId);
  if (exact) return exact;
  const prefix = candidates.filter((job) => job.id.startsWith(requestedId));
  if (prefix.length === 1) return prefix[0];
  if (prefix.length > 1) {
    throw new Error(`--resume-job "${requestedId}" is ambiguous. Candidates: ${prefix.map((job) => job.id).join(", ")}`);
  }
  throw new Error(`--resume-job "${requestedId}" did not match any recent resumable Codex job.`);
}

function defaultSpawnCodex({ command, args, env, cwd, stdio = "inherit" }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio,
      shell: process.platform === "win32",
      windowsHide: false
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      resolve({ code: code ?? (signal ? 128 : 0), signal });
    });
  });
}

function ensureCodexBin(options) {
  const fromOptions = options.codexBin && String(options.codexBin).trim();
  if (fromOptions) return fromOptions;
  return options.codexCommand ?? "codex";
}

function buildCodexArgs(opts, briefingPath, jobToResume) {
  const args = [];
  if (jobToResume?.threadId) {
    args.push("resume", jobToResume.threadId);
  }
  if (opts.model) {
    args.push("-m", opts.model);
  }
  args.push(buildShortPrompt(briefingPath));
  return args;
}

export async function runRelief(options = {}, deps = {}) {
  const cwd = options.cwd ?? process.cwd();
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const claudeHome = options.claudeHome ?? path.join(options.homeDir ?? os.homedir(), ".claude");

  const session = await selectSession(
    {
      cwd,
      options: {
        cwd,
        session: options.session,
        pick: options.pick,
        homeDir: options.homeDir,
        claudeHome
      }
    },
    deps
  );

  const parsed = readSession(session.path);
  const rootDir = options.rootDir;
  const briefingResult = assembleBriefing(parsed, {
    rootDir,
    maxRecentTurns: options.maxRecentTurns,
    maxBriefingChars: options.maxBriefingChars
  });

  const briefingPath = options.savePath ?? buildBriefingPath(claudeHome, session.sessionId);
  ensureDir(path.dirname(briefingPath));
  fs.writeFileSync(briefingPath, briefingResult.briefing, "utf8");

  const recentJobs = listRecentResumableJobs(workspaceRoot, { now: options.now });
  const jobToResume = options.fresh ? null : selectResumableJob(recentJobs, options.resumeJob);

  if (options.printOnly) {
    return {
      mode: "print-only",
      session,
      briefingPath,
      briefingTruncated: briefingResult.truncated,
      recentJobs,
      jobResumed: null,
      codexExitCode: null
    };
  }

  if (options.json) {
    return {
      mode: "json",
      session,
      briefingPath,
      briefingTruncated: briefingResult.truncated,
      recentJobs: recentJobs.map((job) => ({
        id: job.id,
        kindLabel: job.kindLabel ?? job.kind ?? null,
        status: job.status,
        title: job.title ?? null,
        threadId: job.threadId,
        updatedAt: job.updatedAt ?? null,
        completedAt: job.completedAt ?? null
      })),
      jobToResume: jobToResume ? { id: jobToResume.id, threadId: jobToResume.threadId } : null
    };
  }

  const codexCommand = ensureCodexBin(options);
  const codexArgs = buildCodexArgs(options, briefingPath, jobToResume);
  const env = options.env ?? process.env;

  const spawnImpl = deps.spawnCodex ?? defaultSpawnCodex;
  const result = await spawnImpl({
    command: codexCommand,
    args: codexArgs,
    env,
    cwd,
    stdio: options.stdio ?? "inherit"
  });

  return {
    mode: "interactive",
    session,
    briefingPath,
    briefingTruncated: briefingResult.truncated,
    recentJobs,
    jobResumed: jobToResume ? { id: jobToResume.id, threadId: jobToResume.threadId } : null,
    codexCommand,
    codexArgs,
    codexExitCode: result.code,
    codexSignal: result.signal ?? null
  };
}

export function renderReliefReport(report) {
  const lines = [];
  lines.push(`Source session: ${report.session.sessionId} (${report.session.project ?? "unknown project"})`);
  lines.push(`Briefing saved to ${report.briefingPath}`);
  if (report.briefingTruncated) {
    lines.push("Note: briefing was truncated; full transcript path is recorded in the briefing.");
  }
  if (report.recentJobs.length > 0) {
    lines.push("Recent resumable Codex jobs in this repo:");
    for (const job of report.recentJobs) {
      lines.push(`  - ${formatJobLine(job)}`);
    }
    if (report.jobResumed) {
      lines.push(`Resuming Codex thread for job ${report.jobResumed.id}.`);
    } else if (report.mode === "interactive") {
      lines.push("Pass --resume-job <id> to attach this briefing to one of those threads, or --fresh to opt out.");
    }
  }
  if (report.mode === "print-only") {
    lines.push("(--print-only) Did not launch Codex. Run `codex` manually with the briefing path above when ready.");
  } else if (report.mode === "interactive") {
    lines.push(`Codex exited with code ${report.codexExitCode ?? "?"}.`);
  }
  return `${lines.join("\n")}\n`;
}

export function findSessionsForCwd(options = {}) {
  return findSessions({ ...options, scope: options.scope ?? "cwd" });
}
