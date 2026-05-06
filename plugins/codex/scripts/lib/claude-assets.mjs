import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_SKILL_BUNDLE_LIMIT_BYTES = 200 * 1024;
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

function readJsonIfExists(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) {
      return fallback;
    }
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function fileExists(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function directoryExists(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function normalizePath(filePath) {
  return filePath.split(path.sep).join("/");
}

function normalizeName(value) {
  return String(value ?? "")
    .trim()
    .replace(/\.md$/i, "")
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-zA-Z0-9:-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function parseScalar(rawValue) {
  const value = String(rawValue ?? "").trim();
  if (!value) {
    return "";
  }
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  if (value.startsWith("[") && value.endsWith("]")) {
    const inner = value.slice(1, -1).trim();
    if (!inner) {
      return [];
    }
    return inner
      .split(",")
      .map((entry) => parseScalar(entry))
      .filter((entry) => String(entry).trim());
  }
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return value;
}

export function parseFrontmatter(source) {
  const match = FRONTMATTER_RE.exec(String(source ?? ""));
  if (!match) {
    return {
      raw: "",
      data: {},
      body: String(source ?? "")
    };
  }

  const raw = match[1];
  const data = {};
  const lines = raw.split(/\r?\n/);
  let activeListKey = null;

  for (const line of lines) {
    const listMatch = /^\s*-\s+(.+?)\s*$/.exec(line);
    if (activeListKey && listMatch) {
      data[activeListKey].push(parseScalar(listMatch[1]));
      continue;
    }

    activeListKey = null;
    const keyMatch = /^([A-Za-z0-9_-]+):(?:\s*(.*))?$/.exec(line);
    if (!keyMatch) {
      continue;
    }

    const key = keyMatch[1];
    const rawValue = keyMatch[2] ?? "";
    if (!rawValue.trim()) {
      data[key] = [];
      activeListKey = key;
      continue;
    }
    data[key] = parseScalar(rawValue);
  }

  return {
    raw,
    data,
    body: String(source ?? "").slice(match[0].length)
  };
}

function walkFiles(rootDir) {
  if (!directoryExists(rootDir)) {
    return [];
  }

  const results = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
  }

  return results.sort((left, right) => normalizePath(left).localeCompare(normalizePath(right)));
}

function readMarkdownAsset(filePath) {
  const source = fs.readFileSync(filePath, "utf8");
  return {
    filePath,
    ...parseFrontmatter(source)
  };
}

function createAgentCandidate(filePath, source) {
  const parsed = readMarkdownAsset(filePath);
  const basename = path.basename(filePath, ".md");
  const frontmatterName = typeof parsed.data.name === "string" ? parsed.data.name : "";
  return {
    kind: "agent",
    source: source.label,
    sourceRank: source.rank,
    pluginId: source.pluginId ?? null,
    qualifiedName: source.pluginId ? `${source.pluginId}:${basename}` : basename,
    names: [basename, frontmatterName].filter(Boolean),
    displayName: frontmatterName || basename,
    path: filePath,
    frontmatter: parsed.data,
    frontmatterRaw: parsed.raw,
    body: parsed.body
  };
}

function createSkillCandidate(skillFile, source) {
  const parsed = readMarkdownAsset(skillFile);
  const dir = path.dirname(skillFile);
  const dirname = path.basename(dir);
  const frontmatterName = typeof parsed.data.name === "string" ? parsed.data.name : "";
  return {
    kind: "skill",
    source: source.label,
    sourceRank: source.rank,
    pluginId: source.pluginId ?? null,
    qualifiedName: source.pluginId ? `${source.pluginId}:${dirname}` : dirname,
    names: [dirname, frontmatterName].filter(Boolean),
    displayName: frontmatterName || dirname,
    path: skillFile,
    dir,
    frontmatter: parsed.data,
    frontmatterRaw: parsed.raw,
    body: parsed.body
  };
}

function collectAgents(agentRoot, source) {
  return walkFiles(agentRoot)
    .filter((filePath) => filePath.toLowerCase().endsWith(".md"))
    .map((filePath) => createAgentCandidate(filePath, source));
}

function collectSkills(skillsRoot, source) {
  return walkFiles(skillsRoot)
    .filter((filePath) => path.basename(filePath).toLowerCase() === "skill.md")
    .map((filePath) => createSkillCandidate(filePath, source));
}

function parseNamespacedName(name) {
  const value = String(name ?? "").trim();
  const separator = value.indexOf(":");
  if (separator <= 0) {
    return { namespace: null, assetName: value };
  }
  return {
    namespace: value.slice(0, separator),
    assetName: value.slice(separator + 1)
  };
}

function resolveHomeDir(options = {}) {
  return options.homeDir ?? path.join(os.homedir(), ".claude");
}

function collectLocalSources(cwd, options = {}) {
  const projectClaudeDir = path.join(cwd, ".claude");
  const userClaudeDir = resolveHomeDir(options);
  return [
    {
      label: "project",
      rank: 0,
      agentsRoot: path.join(projectClaudeDir, "agents"),
      skillsRoot: path.join(projectClaudeDir, "skills")
    },
    {
      label: "user",
      rank: 1,
      agentsRoot: path.join(userClaudeDir, "agents"),
      skillsRoot: path.join(userClaudeDir, "skills")
    }
  ];
}

export function loadEnabledPlugins(options = {}) {
  const claudeDir = resolveHomeDir(options);
  const settings = readJsonIfExists(path.join(claudeDir, "settings.json"), {});
  const installed = readJsonIfExists(path.join(claudeDir, "plugins", "installed_plugins.json"), {});
  const enabled = settings?.enabledPlugins && typeof settings.enabledPlugins === "object" ? settings.enabledPlugins : {};
  const installedPlugins = installed?.plugins && typeof installed.plugins === "object" ? installed.plugins : {};
  const results = [];

  for (const [key, enabledValue] of Object.entries(enabled)) {
    if (enabledValue !== true) {
      continue;
    }
    const installs = Array.isArray(installedPlugins[key]) ? installedPlugins[key] : [];
    const activeInstall = installs
      .filter((entry) => entry && typeof entry.installPath === "string" && directoryExists(entry.installPath))
      .sort((left, right) =>
        String(right.lastUpdated ?? right.installedAt ?? "").localeCompare(String(left.lastUpdated ?? left.installedAt ?? ""))
      )[0];
    if (!activeInstall) {
      continue;
    }
    const pluginId = key.split("@")[0];
    results.push({
      key,
      pluginId,
      installPath: activeInstall.installPath,
      version: activeInstall.version ?? null
    });
  }

  return results.sort((left, right) => left.key.localeCompare(right.key));
}

function collectPluginSources(options = {}) {
  return loadEnabledPlugins(options).map((plugin, index) => ({
    label: `plugin:${plugin.pluginId}`,
    rank: 2 + index,
    pluginId: plugin.pluginId,
    agentsRoot: path.join(plugin.installPath, "agents"),
    skillsRoot: path.join(plugin.installPath, "skills")
  }));
}

function collectCandidates(kind, cwd, options = {}) {
  const sources = [...collectLocalSources(cwd, options), ...collectPluginSources(options)];
  return sources.flatMap((source) => {
    if (kind === "agent") {
      return collectAgents(source.agentsRoot, source);
    }
    if (kind === "skill") {
      return collectSkills(source.skillsRoot, source);
    }
    throw new Error(`Unsupported asset kind "${kind}". Use "agent" or "skill".`);
  });
}

function candidateMatches(candidate, assetName) {
  const normalized = normalizeName(assetName);
  return candidate.names.some((name) => normalizeName(name) === normalized);
}

function formatCandidate(candidate) {
  return `${candidate.qualifiedName} (${candidate.source}, ${candidate.path})`;
}

function levenshtein(left, right) {
  const a = normalizeName(left);
  const b = normalizeName(right);
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  let current = previous.slice();

  for (let row = 1; row <= a.length; row += 1) {
    current = [row];
    for (let column = 1; column <= b.length; column += 1) {
      const substitution = previous[column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1);
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, substitution);
    }
    previous.splice(0, previous.length, ...current);
  }

  return previous[b.length];
}

function nearestCandidates(candidates, query, limit = 3) {
  const seen = new Set();
  return candidates
    .flatMap((candidate) =>
      candidate.names.map((name) => ({
        name,
        candidate,
        distance: levenshtein(query, name)
      }))
    )
    .sort((left, right) => left.distance - right.distance || left.name.localeCompare(right.name))
    .filter((entry) => {
      const key = entry.candidate.qualifiedName;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map((entry) => entry.candidate);
}

function resolveCandidate({ kind, name, cwd, options = {} }) {
  const { namespace, assetName } = parseNamespacedName(name);
  if (!assetName) {
    throw new Error(`Missing ${kind} name.`);
  }

  const candidates = collectCandidates(kind, cwd, options);
  const matchingNamespace = namespace
    ? candidates.filter((candidate) => candidate.pluginId === namespace)
    : candidates;
  const matches = matchingNamespace.filter((candidate) => candidateMatches(candidate, assetName));

  if (matches.length === 0) {
    const suggestions = nearestCandidates(matchingNamespace, assetName);
    const suggestionText = suggestions.length
      ? ` Did you mean: ${suggestions.map((candidate) => candidate.qualifiedName).join(", ")}?`
      : "";
    const scopeText = namespace ? ` in plugin "${namespace}"` : "";
    throw new Error(`No Claude ${kind} found for "${assetName}"${scopeText}.${suggestionText}`);
  }

  const localMatches = namespace ? matches : matches.filter((candidate) => candidate.sourceRank < 2);
  if (localMatches.length > 0) {
    const bestRank = Math.min(...localMatches.map((candidate) => candidate.sourceRank));
    const bestMatches = localMatches.filter((candidate) => candidate.sourceRank === bestRank);
    if (bestMatches.length === 1) {
      return bestMatches[0];
    }
    throw new Error(
      `Claude ${kind} "${assetName}" is ambiguous. Candidates:\n${bestMatches.map((candidate) => `- ${formatCandidate(candidate)}`).join("\n")}`
    );
  }

  if (!namespace) {
    const pluginQualifiedNames = new Set(matches.map((candidate) => candidate.qualifiedName));
    if (pluginQualifiedNames.size > 1) {
      throw new Error(
        `Claude ${kind} "${assetName}" is ambiguous across enabled plugins. Use a namespaced name.\n${matches
          .map((candidate) => `- ${formatCandidate(candidate)}`)
          .join("\n")}`
      );
    }
  }

  if (matches.length === 1) {
    return matches[0];
  }

  return matches[0];
}

export function bundleSkill(skillDir, options = {}) {
  const limitBytes = options.limitBytes ?? DEFAULT_SKILL_BUNDLE_LIMIT_BYTES;
  const warningSink = options.warningSink ?? process.stderr;
  const skillFile = path.join(skillDir, "SKILL.md");
  if (!fileExists(skillFile)) {
    throw new Error(`Skill directory is missing SKILL.md: ${skillDir}`);
  }

  const allFiles = walkFiles(skillDir).filter((filePath) => fileExists(filePath));
  const sortedFiles = [
    skillFile,
    ...allFiles.filter((filePath) => path.resolve(filePath) !== path.resolve(skillFile))
  ];

  let usedBytes = 0;
  let truncated = false;
  const sections = [];
  const manifest = sortedFiles.map((filePath) => normalizePath(path.relative(skillDir, filePath)));

  for (const filePath of sortedFiles) {
    const relativePath = normalizePath(path.relative(skillDir, filePath));
    const content = fs.readFileSync(filePath, "utf8");
    const header = `## ${relativePath}\n\n`;
    const footer = "\n";
    const contentBytes = Buffer.byteLength(content, "utf8");
    const wrapperBytes = Buffer.byteLength(header + footer, "utf8");

    if (relativePath === "SKILL.md") {
      sections.push(`${header}${content}${footer}`);
      usedBytes += contentBytes + wrapperBytes;
      continue;
    }

    const remaining = Math.max(0, limitBytes - usedBytes - wrapperBytes);
    if (remaining <= 0) {
      truncated = true;
      sections.push(`${header}... [truncated, ${contentBytes} bytes]\n`);
      continue;
    }

    if (contentBytes > remaining) {
      truncated = true;
      const buffer = Buffer.from(content, "utf8");
      const clipped = buffer.subarray(0, remaining).toString("utf8").replace(/\uFFFD$/, "");
      sections.push(`${header}${clipped}\n... [truncated, ${contentBytes - Buffer.byteLength(clipped, "utf8")} bytes]\n`);
      usedBytes = limitBytes;
      continue;
    }

    sections.push(`${header}${content}${footer}`);
    usedBytes += contentBytes + wrapperBytes;
  }

  if (truncated) {
    warningSink?.write?.(`[codex] Claude skill bundle exceeded ${limitBytes} bytes and was truncated.\n`);
  }

  return {
    manifest,
    body: sections.join("\n").trimEnd(),
    truncated,
    bytes: usedBytes
  };
}

export function resolveAsset({ kind, name, cwd = process.cwd(), homeDir, skillBundleLimitBytes, warningSink } = {}) {
  const candidate = resolveCandidate({
    kind,
    name,
    cwd,
    options: { homeDir }
  });

  if (kind === "skill") {
    const bundle = bundleSkill(candidate.dir, {
      limitBytes: skillBundleLimitBytes,
      warningSink
    });
    return {
      ...candidate,
      body: bundle.body,
      manifest: bundle.manifest,
      truncated: bundle.truncated
    };
  }

  return candidate;
}

