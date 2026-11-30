import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const KNOWN_API_KEY_ONLY_MODELS = [/^gpt-5(?:-codex)?$/i, /^gpt-5\.1(?:-codex)?$/i];

export function defaultCodexConfigPath() {
  return path.join(os.homedir(), ".codex", "config.toml");
}

export function extractTopLevelStringField(text, fieldName) {
  if (typeof text !== "string" || !text) {
    return null;
  }

  const fieldPattern = new RegExp(`^\\s*${fieldName}\\s*=\\s*(.+?)\\s*(?:#.*)?$`);
  const sectionPattern = /^\s*\[/;

  for (const rawLine of text.split(/\r?\n/)) {
    if (sectionPattern.test(rawLine)) {
      return null;
    }
    const match = rawLine.match(fieldPattern);
    if (!match) {
      continue;
    }
    return stripTomlString(match[1]);
  }

  return null;
}

function stripTomlString(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

export function readCodexConfigSnapshot({ configPath = defaultCodexConfigPath(), readFile = fs.readFileSync } = {}) {
  const snapshot = {
    configPath,
    configExists: false,
    pinnedModel: null,
    pinnedReasoningEffort: null,
    raw: null
  };

  let contents = "";
  try {
    contents = readFile(configPath, "utf8");
    snapshot.configExists = true;
    snapshot.raw = contents;
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return snapshot;
    }
    snapshot.error = error instanceof Error ? error.message : String(error);
    return snapshot;
  }

  snapshot.pinnedModel = extractTopLevelStringField(contents, "model");
  snapshot.pinnedReasoningEffort = extractTopLevelStringField(contents, "model_reasoning_effort");
  return snapshot;
}

export function parseCodexVersion(detail) {
  if (typeof detail !== "string" || !detail) {
    return null;
  }
  const match = detail.match(/(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) {
    return null;
  }
  return {
    raw: match[0],
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null
  };
}

function isApiKeyOnlyModel(model) {
  return KNOWN_API_KEY_ONLY_MODELS.some((pattern) => pattern.test(model));
}

function looksLikeBleedingEdgeModel(model) {
  return /gpt-5\.5/i.test(model) || /next$/i.test(model) || /preview$/i.test(model);
}

export function evaluateModelCompatibility({ pinnedModel, authMethod = null } = {}) {
  const warnings = [];
  if (!pinnedModel) {
    return { warnings, pinnedModel: null };
  }

  if (isApiKeyOnlyModel(pinnedModel) && authMethod === "chatgpt") {
    warnings.push({
      severity: "error",
      label: "auth-method-mismatch",
      message:
        `Your ~/.codex/config.toml pins model "${pinnedModel}", but this model requires API-key auth and Codex is signed in via ChatGPT. ` +
        "Switch with `codex login --with-api-key`, change the pinned model, or override per command with `--model`."
    });
  }

  if (looksLikeBleedingEdgeModel(pinnedModel)) {
    warnings.push({
      severity: "warning",
      label: "bleeding-edge-model",
      message:
        `Your ~/.codex/config.toml pins model "${pinnedModel}", which may not be supported by every published Codex CLI version. ` +
        "If `/codex:*` commands fail, run `npm install -g @openai/codex@latest` (or `@alpha`), or comment out the `model` line."
    });
  }

  return { warnings, pinnedModel };
}

export function buildModelInheritanceNote(pinnedModel) {
  if (!pinnedModel) {
    return null;
  }
  return `Codex commands inherit model "${pinnedModel}" from ~/.codex/config.toml. Override per call with \`--model <name>\`.`;
}
