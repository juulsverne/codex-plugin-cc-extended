import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { makeTempDir } from "./helpers.mjs";
import { loadEnabledPlugins, resolveAsset } from "../plugins/codex/scripts/lib/claude-assets.mjs";

function writeFile(filePath, source) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, source, "utf8");
}

function writeSkill(root, name, body = "Primary skill body.", references = {}) {
  const skillDir = path.join(root, "skills", name);
  writeFile(
    path.join(skillDir, "SKILL.md"),
    `---\nname: ${name}\ndescription: Test skill\n---\n\n${body}\n`
  );
  for (const [relativePath, source] of Object.entries(references)) {
    writeFile(path.join(skillDir, relativePath), source);
  }
  return skillDir;
}

function writeAgent(root, relativePath, frontmatterName = null) {
  writeFile(
    path.join(root, "agents", relativePath),
    `---\nname: ${frontmatterName ?? path.basename(relativePath, ".md")}\ndescription: Test agent\n---\n\nAgent body.\n`
  );
}

function writePluginInstall(homeDir, key, installPath) {
  writeFile(
    path.join(homeDir, "settings.json"),
    `${JSON.stringify({ enabledPlugins: { [key]: true } }, null, 2)}\n`
  );
  writeFile(
    path.join(homeDir, "plugins", "installed_plugins.json"),
    `${JSON.stringify(
      {
        version: 2,
        plugins: {
          [key]: [
            {
              scope: "user",
              installPath,
              version: "1.0.0",
              installedAt: "2026-01-01T00:00:00.000Z",
              lastUpdated: "2026-01-01T00:00:00.000Z"
            }
          ]
        }
      },
      null,
      2
    )}\n`
  );
}

test("Claude asset resolution prefers project over user over plugin", () => {
  const repo = makeTempDir();
  const homeDir = makeTempDir();
  const pluginRoot = makeTempDir();

  writeSkill(path.join(repo, ".claude"), "frontend-design", "Project skill.");
  writeSkill(homeDir, "frontend-design", "User skill.");
  writeSkill(pluginRoot, "frontend-design", "Plugin skill.");
  writePluginInstall(homeDir, "superpowers@claude-plugins-official", pluginRoot);

  const asset = resolveAsset({ kind: "skill", name: "frontend-design", cwd: repo, homeDir });
  assert.equal(asset.source, "project");
  assert.match(asset.body, /Project skill/);
});

test("recursive agent lookup matches basename and frontmatter name", () => {
  const repo = makeTempDir();
  const homeDir = makeTempDir();
  writeAgent(homeDir, path.join("engineering", "engineering-code-reviewer.md"), "Code Reviewer");

  const byBasename = resolveAsset({ kind: "agent", name: "engineering-code-reviewer", cwd: repo, homeDir });
  assert.equal(byBasename.source, "user");
  assert.equal(byBasename.displayName, "Code Reviewer");

  const byFrontmatter = resolveAsset({ kind: "agent", name: "Code Reviewer", cwd: repo, homeDir });
  assert.equal(byFrontmatter.path, byBasename.path);
});

test("skill bundles references in stable order", () => {
  const repo = makeTempDir();
  const homeDir = makeTempDir();
  writeSkill(homeDir, "frontend-design", "Primary body.", {
    "reference/z.md": "Z reference.",
    "reference/a.md": "A reference."
  });

  const asset = resolveAsset({ kind: "skill", name: "frontend-design", cwd: repo, homeDir });
  assert.deepEqual(asset.manifest, ["SKILL.md", "reference/a.md", "reference/z.md"]);
  assert.match(asset.body, /## SKILL\.md/);
  assert.ok(asset.body.indexOf("reference/a.md") < asset.body.indexOf("reference/z.md"));
});

test("plugin namespace resolves through installed_plugins manifest installPath", () => {
  const repo = makeTempDir();
  const homeDir = makeTempDir();
  const pluginRoot = makeTempDir();
  writeSkill(pluginRoot, "brainstorm", "Plugin brainstorm skill.");
  writePluginInstall(homeDir, "superpowers@claude-plugins-official", pluginRoot);

  const enabled = loadEnabledPlugins({ homeDir });
  assert.equal(enabled[0].installPath, pluginRoot);

  const asset = resolveAsset({ kind: "skill", name: "superpowers:brainstorm", cwd: repo, homeDir });
  assert.equal(asset.source, "plugin:superpowers");
  assert.match(asset.body, /Plugin brainstorm skill/);
});

test("bare plugin duplicate names require a namespace", () => {
  const repo = makeTempDir();
  const homeDir = makeTempDir();
  const firstPlugin = makeTempDir();
  const secondPlugin = makeTempDir();
  writeSkill(firstPlugin, "brainstorm", "First.");
  writeSkill(secondPlugin, "brainstorm", "Second.");
  writeFile(
    path.join(homeDir, "settings.json"),
    `${JSON.stringify(
      {
        enabledPlugins: {
          "alpha@example": true,
          "beta@example": true
        }
      },
      null,
      2
    )}\n`
  );
  writeFile(
    path.join(homeDir, "plugins", "installed_plugins.json"),
    `${JSON.stringify(
      {
        version: 2,
        plugins: {
          "alpha@example": [{ installPath: firstPlugin, lastUpdated: "2026-01-01T00:00:00.000Z" }],
          "beta@example": [{ installPath: secondPlugin, lastUpdated: "2026-01-01T00:00:00.000Z" }]
        }
      },
      null,
      2
    )}\n`
  );

  assert.throws(
    () => resolveAsset({ kind: "skill", name: "brainstorm", cwd: repo, homeDir }),
    /ambiguous across enabled plugins[\s\S]*alpha:brainstorm[\s\S]*beta:brainstorm/
  );
});

test("missing assets report nearest candidates", () => {
  const repo = makeTempDir();
  const homeDir = makeTempDir();
  writeSkill(homeDir, "frontend-design");
  writeSkill(homeDir, "frontend-build");
  writeSkill(homeDir, "backend-design");

  assert.throws(
    () => resolveAsset({ kind: "skill", name: "front-design", cwd: repo, homeDir }),
    /Did you mean:/
  );
});

test("oversized skill references are truncated with a warning", () => {
  const repo = makeTempDir();
  const homeDir = makeTempDir();
  let warning = "";
  const warningSink = {
    write(value) {
      warning += value;
    }
  };
  writeSkill(homeDir, "large-skill", "Primary.", {
    "reference/huge.md": "x".repeat(1024)
  });

  const asset = resolveAsset({
    kind: "skill",
    name: "large-skill",
    cwd: repo,
    homeDir,
    skillBundleLimitBytes: 160,
    warningSink
  });

  assert.equal(asset.truncated, true);
  assert.match(asset.body, /\[truncated,/);
  assert.match(warning, /bundle exceeded 160 bytes/);
});

