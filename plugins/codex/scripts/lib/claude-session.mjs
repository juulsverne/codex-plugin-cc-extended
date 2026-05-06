import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const PROJECTS_SUBDIR = path.join(".claude", "projects");

export function encodeProjectDir(cwd) {
  return String(cwd ?? "").replace(/[:\\/ ]/g, "-");
}

function resolveClaudeHome(options = {}) {
  return options.claudeHome ?? path.join(options.homeDir ?? os.homedir(), ".claude");
}

function projectsRoot(options = {}) {
  return options.projectsRoot ?? path.join(resolveClaudeHome(options), "projects");
}

function statSafe(filePath) {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

function readDirSafe(dirPath) {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

function isJsonlFile(entry) {
  return entry.isFile() && entry.name.toLowerCase().endsWith(".jsonl");
}

function sessionIdFromFile(filePath) {
  return path.basename(filePath, ".jsonl");
}

function projectFromDir(dirName) {
  return dirName;
}

function readFirstUserMessage(filePath) {
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const buffer = Buffer.alloc(64 * 1024);
      const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, 0);
      const text = buffer.subarray(0, bytesRead).toString("utf8");
      const lines = text.split("\n");
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const record = JSON.parse(line);
          if (record.type === "queue-operation" && typeof record.content === "string") {
            return record.content;
          }
          if (record.type === "user" && typeof record.message?.content === "string") {
            return record.message.content;
          }
          if (record.type === "user" && Array.isArray(record.message?.content)) {
            const textBlock = record.message.content.find((block) => block?.type === "text" && typeof block.text === "string");
            if (textBlock) return textBlock.text;
          }
        } catch {
          // ignore malformed line
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // ignore unreadable file
  }
  return "";
}

function buildSessionMeta(filePath, dirName) {
  const stat = statSafe(filePath);
  if (!stat) return null;
  return {
    path: filePath,
    sessionId: sessionIdFromFile(filePath),
    project: projectFromDir(dirName),
    mtime: stat.mtimeMs,
    mtimeIso: new Date(stat.mtimeMs).toISOString(),
    size: stat.size,
    firstUserMessage: readFirstUserMessage(filePath)
  };
}

function listSessionsInProject(projectDir) {
  const entries = readDirSafe(projectDir);
  const dirName = path.basename(projectDir);
  const sessions = [];
  for (const entry of entries) {
    if (!isJsonlFile(entry)) continue;
    const meta = buildSessionMeta(path.join(projectDir, entry.name), dirName);
    if (meta) sessions.push(meta);
  }
  return sessions;
}

export function findSessions(options = {}) {
  const root = projectsRoot(options);
  const limit = Number.isFinite(options.limit) ? Math.max(1, Math.floor(options.limit)) : 50;

  if (!statSafe(root)) {
    return [];
  }

  const scope = options.scope ?? "cwd";
  const cwd = options.cwd ?? process.cwd();
  const projects = readDirSafe(root).filter((entry) => entry.isDirectory());

  let sessions = [];
  if (scope === "cwd") {
    const targetDir = encodeProjectDir(path.resolve(cwd));
    const match = projects.find((entry) => entry.name === targetDir);
    if (match) {
      sessions = listSessionsInProject(path.join(root, match.name));
    }
  } else {
    for (const entry of projects) {
      sessions.push(...listSessionsInProject(path.join(root, entry.name)));
    }
  }

  sessions.sort((left, right) => right.mtime - left.mtime);
  return sessions.slice(0, limit);
}

function looksLikeUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value ?? "").trim());
}

export function findSessionById(sessionId, options = {}) {
  const root = projectsRoot(options);
  if (!statSafe(root)) return null;

  if (!looksLikeUuid(sessionId) && fs.existsSync(sessionId) && statSafe(sessionId)?.isFile()) {
    return buildSessionMeta(path.resolve(sessionId), path.basename(path.dirname(path.resolve(sessionId))));
  }

  const projects = readDirSafe(root).filter((entry) => entry.isDirectory());
  for (const entry of projects) {
    const candidate = path.join(root, entry.name, `${sessionId}.jsonl`);
    if (statSafe(candidate)?.isFile()) {
      return buildSessionMeta(candidate, entry.name);
    }
  }
  return null;
}

export async function selectSession(args = {}, deps = {}) {
  const opts = args.options ?? {};
  const cwd = args.cwd ?? process.cwd();

  if (opts.session) {
    const explicit = findSessionById(opts.session, opts);
    if (!explicit) {
      const nearest = findSessions({ ...opts, scope: "global", limit: 5 });
      const suggestions = nearest.length
        ? `\nNearest recent sessions:\n${nearest.map((s) => `  - ${s.sessionId} (${s.project})`).join("\n")}`
        : "";
      throw new Error(`No Claude Code session found for "${opts.session}".${suggestions}`);
    }
    return explicit;
  }

  if (opts.pick) {
    const sessions = findSessions({ ...opts, scope: "global", limit: 20 });
    if (sessions.length === 0) {
      throw new Error("No Claude Code sessions found on this machine.");
    }
    const picker = deps.pickSession ?? defaultPickSession;
    return picker(sessions);
  }

  const cwdSessions = findSessions({ ...opts, cwd, scope: "cwd", limit: 1 });
  if (cwdSessions.length > 0) {
    return cwdSessions[0];
  }

  const globalSessions = findSessions({ ...opts, scope: "global", limit: 5 });
  if (globalSessions.length === 0) {
    throw new Error("No Claude Code sessions found. Have you used Claude Code on this machine?");
  }
  const lines = globalSessions.map((s) => `  - ${s.sessionId} in ${s.project} (${s.mtimeIso})`);
  throw new Error(
    `No Claude Code session found for the current cwd (${cwd}).\nUse --pick to choose interactively, or --session <id>.\nRecent sessions:\n${lines.join("\n")}`
  );
}

async function defaultPickSession(sessions) {
  process.stderr.write("Select a Claude Code session to resume:\n");
  sessions.forEach((session, index) => {
    const preview = session.firstUserMessage ? session.firstUserMessage.replace(/\s+/g, " ").trim().slice(0, 80) : "(no first message)";
    process.stderr.write(`  ${index + 1}. ${session.sessionId.slice(0, 8)} ${session.project} ${session.mtimeIso}\n     ${preview}\n`);
  });
  process.stderr.write("Enter selection [1]: ");

  const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: false });
  const answer = await new Promise((resolve) => {
    rl.once("line", (line) => {
      rl.close();
      resolve(String(line ?? "").trim());
    });
  });
  const index = answer === "" ? 0 : Number.parseInt(answer, 10) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= sessions.length) {
    throw new Error(`Invalid selection: ${answer || "(none)"}`);
  }
  return sessions[index];
}

export function readSession(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const events = [];
  const summaries = [];
  let parseFailures = 0;

  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      parseFailures += 1;
      continue;
    }
    events.push(record);
    if (record.type === "summary" && typeof record.summary === "string") {
      summaries.push(record);
    }
  }

  const turns = extractTurns(events);
  const sessionId = events.find((e) => e.sessionId)?.sessionId ?? sessionIdFromFile(filePath);
  const cwd = events.find((e) => e.cwd)?.cwd ?? null;

  return {
    path: filePath,
    sessionId,
    cwd,
    events,
    summaries,
    turns,
    parseFailures
  };
}

function blockText(block) {
  if (!block || typeof block !== "object") return "";
  if (block.type === "text" && typeof block.text === "string") return block.text;
  return "";
}

function extractTurns(events) {
  const turns = [];
  for (const record of events) {
    if (record.type === "user") {
      const content = record.message?.content;
      if (typeof content === "string" && content.trim()) {
        turns.push({ role: "user", text: content, timestamp: record.timestamp ?? null, kind: "user-message" });
        continue;
      }
      if (Array.isArray(content)) {
        const onlyToolResults = content.every((block) => block?.type === "tool_result");
        if (onlyToolResults) continue;
        const text = content.map(blockText).filter(Boolean).join("\n").trim();
        if (text) turns.push({ role: "user", text, timestamp: record.timestamp ?? null, kind: "user-message" });
      }
      continue;
    }
    if (record.type === "assistant") {
      const content = record.message?.content;
      if (Array.isArray(content)) {
        const text = content.map(blockText).filter(Boolean).join("\n").trim();
        if (text) turns.push({ role: "assistant", text, timestamp: record.timestamp ?? null, kind: "assistant-message" });
      }
    }
  }
  return turns;
}

export function extractToolUses(events, toolNames) {
  const wanted = new Set(toolNames);
  const found = [];
  for (const record of events) {
    if (record.type !== "assistant") continue;
    const content = record.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type === "tool_use" && wanted.has(block.name)) {
        found.push({
          name: block.name,
          input: block.input ?? {},
          timestamp: record.timestamp ?? null,
          uuid: record.uuid ?? null
        });
      }
    }
  }
  return found;
}

export const __test__ = {
  defaultPickSession,
  buildSessionMeta,
  extractTurns
};
