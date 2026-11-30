import path from "node:path";

import { extractToolUses } from "./claude-session.mjs";
import { interpolateTemplate, loadPromptTemplate } from "./prompts.mjs";

const DEFAULT_MAX_RECENT_TURNS = 8;
const DEFAULT_MAX_BRIEFING_CHARS = 12000;
const FILE_TOOL_NAMES = ["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"];

function clampString(value, max) {
  const text = String(value ?? "");
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 12))}\n... [clipped]`;
}

function summariesBlock(summaries) {
  if (!summaries || summaries.length === 0) return "(none captured)";
  return summaries
    .map((entry) => `- ${String(entry.summary ?? "").trim()}`)
    .filter((line) => line !== "- ")
    .join("\n");
}

function formatTodos(todos) {
  if (!Array.isArray(todos) || todos.length === 0) return "(none)";
  return todos
    .map((todo) => {
      const status = todo.status === "completed" ? "x" : todo.status === "in_progress" ? ">" : " ";
      const text = todo.content || todo.activeForm || "(unnamed)";
      return `[${status}] ${text}`;
    })
    .join("\n");
}

function formatPlan(planText) {
  const text = String(planText ?? "").trim();
  return text ? text : "(no approved plan recorded)";
}

function formatRecentTurns(turns, maxTurns) {
  if (!Array.isArray(turns) || turns.length === 0) return "(no recent dialogue captured)";
  const slice = turns.slice(-maxTurns);
  return slice
    .map((turn) => {
      const speaker = turn.role === "user" ? "User" : "Assistant";
      const body = clampString(turn.text, 1500);
      return `### ${speaker}\n${body}`;
    })
    .join("\n\n");
}

function formatFileManifest(events) {
  const reads = extractToolUses(events, FILE_TOOL_NAMES);
  const seen = new Map();
  for (const use of reads) {
    const filePath = use.input?.file_path || use.input?.notebook_path;
    if (!filePath) continue;
    const key = String(filePath);
    const tally = seen.get(key) ?? { tool: use.name, hits: 0, edited: false };
    tally.hits += 1;
    if (use.name !== "Read") tally.edited = true;
    seen.set(key, tally);
  }
  if (seen.size === 0) return "(no files touched in this session)";
  const entries = Array.from(seen.entries()).sort((a, b) => b[1].hits - a[1].hits);
  return entries
    .map(([filePath, tally]) => {
      const tag = tally.edited ? "edited" : "read";
      return `- ${filePath} (${tag}, ${tally.hits}×)`;
    })
    .join("\n");
}

function findLatestToolUseInput(events, toolName) {
  const uses = extractToolUses(events, [toolName]);
  return uses.length > 0 ? uses[uses.length - 1].input : null;
}

function buildHeaderInfo(session) {
  const project = session.cwd ? path.basename(session.cwd) : "(unknown project)";
  return {
    SOURCE_PROJECT: project,
    SOURCE_CWD: session.cwd ?? "(cwd not recorded)",
    SOURCE_SESSION_ID: session.sessionId ?? "(session id missing)",
    SOURCE_PATH: session.path
  };
}

export function assembleBriefing(session, options = {}) {
  const rootDir = options.rootDir;
  if (!rootDir) {
    throw new Error("assembleBriefing requires options.rootDir for prompt template lookup.");
  }
  const maxRecentTurns = Number.isFinite(options.maxRecentTurns) ? options.maxRecentTurns : DEFAULT_MAX_RECENT_TURNS;
  const maxBriefingChars = Number.isFinite(options.maxBriefingChars) ? options.maxBriefingChars : DEFAULT_MAX_BRIEFING_CHARS;

  const todoInput = findLatestToolUseInput(session.events, "TodoWrite");
  const planInput = findLatestToolUseInput(session.events, "ExitPlanMode");

  const variables = {
    ...buildHeaderInfo(session),
    COMPACT_SUMMARIES: summariesBlock(session.summaries),
    ACTIVE_PLAN: formatTodos(todoInput?.todos),
    APPROVED_PLAN: formatPlan(planInput?.plan),
    RECENT_DIALOGUE: formatRecentTurns(session.turns, maxRecentTurns),
    FILE_MANIFEST: formatFileManifest(session.events)
  };

  const template = loadPromptTemplate(rootDir, "relief-handoff");
  const briefing = interpolateTemplate(template, variables);

  if (briefing.length <= maxBriefingChars) {
    return { briefing, truncated: false, length: briefing.length };
  }

  const truncatedRecent = formatRecentTurns(session.turns, Math.max(2, Math.floor(maxRecentTurns / 2)));
  const truncatedVariables = { ...variables, RECENT_DIALOGUE: truncatedRecent };
  const reduced = interpolateTemplate(template, truncatedVariables);
  const finalBriefing = reduced.length <= maxBriefingChars
    ? reduced
    : `${reduced.slice(0, maxBriefingChars - 64)}\n\n[truncated, full session at ${session.path}]`;

  return { briefing: finalBriefing, truncated: true, length: finalBriefing.length };
}

export const __test__ = {
  formatTodos,
  formatRecentTurns,
  formatFileManifest,
  summariesBlock
};
