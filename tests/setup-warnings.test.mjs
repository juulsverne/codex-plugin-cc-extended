import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { buildEnv, installFakeCodex } from "./fake-codex-fixture.mjs";
import { makeTempDir, run } from "./helpers.mjs";
import {
  buildModelCompatibilityWarnings,
  compareCodexVersions,
  defaultCodexConfigPath,
  extractTopLevelModel,
  findChatgptIncompatibleModel,
  findModelVersionRequirement,
  getLatestCodexNpmVersion,
  parseCodexVersion,
  readPinnedCodexModel
} from "../plugins/codex/scripts/lib/codex.mjs";
import { renderSetupReport } from "../plugins/codex/scripts/lib/render.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "plugins", "codex", "scripts", "codex-companion.mjs");

function writeCodexConfig(homeDir, body) {
  const codexDir = path.join(homeDir, ".codex");
  fs.mkdirSync(codexDir, { recursive: true });
  fs.writeFileSync(path.join(codexDir, "config.toml"), body);
  return path.join(codexDir, "config.toml");
}

test("parseCodexVersion handles the typical `codex-cli 0.120.0` format", () => {
  assert.deepEqual(parseCodexVersion("codex-cli 0.120.0"), {
    major: 0,
    minor: 120,
    patch: 0,
    raw: "0.120.0"
  });
  assert.deepEqual(parseCodexVersion("codex 0.125.3-rc.1"), {
    major: 0,
    minor: 125,
    patch: 3,
    raw: "0.125.3-rc.1"
  });
  assert.equal(parseCodexVersion("codex-cli test"), null);
  assert.equal(parseCodexVersion(""), null);
  assert.equal(parseCodexVersion(undefined), null);
});

test("compareCodexVersions sorts numerically across major/minor/patch", () => {
  assert.ok(compareCodexVersions("0.120.0", "0.125.0") < 0);
  assert.ok(compareCodexVersions("0.125.0", "0.125.0") === 0);
  assert.ok(compareCodexVersions("0.130.0", "0.125.9") > 0);
  assert.ok(compareCodexVersions("1.0.0", "0.999.999") > 0);
  // unparseable inputs sort before parseable ones
  assert.ok(compareCodexVersions("not-a-version", "0.1.0") < 0);
});

test("extractTopLevelModel pulls the top-level model line and ignores tables", () => {
  const config = `
# top of file
model = "gpt-5.5"
approval_policy = "never"

[profiles.work]
model = "gpt-5-codex"
`.trimStart();
  assert.equal(extractTopLevelModel(config), "gpt-5.5");
});

test("extractTopLevelModel handles single quotes and trailing comments", () => {
  assert.equal(extractTopLevelModel(`model = 'gpt-5-codex' # legacy`), "gpt-5-codex");
  assert.equal(extractTopLevelModel(`# nothing here\n[other]\nmodel = "ignored"`), null);
  assert.equal(extractTopLevelModel(""), null);
});

test("readPinnedCodexModel honors CODEX_HOME via defaultCodexConfigPath", () => {
  const home = makeTempDir("codex-config-");
  writeCodexConfig(home, `model = "gpt-5.5"\n`);
  assert.equal(defaultCodexConfigPath({ CODEX_HOME: path.join(home, ".codex") }), path.join(home, ".codex", "config.toml"));
  assert.equal(
    readPinnedCodexModel({ env: { CODEX_HOME: path.join(home, ".codex") } }),
    "gpt-5.5"
  );
});

test("readPinnedCodexModel returns null when the config file is missing", () => {
  const home = makeTempDir("codex-config-missing-");
  assert.equal(
    readPinnedCodexModel({ configPath: path.join(home, "does-not-exist.toml") }),
    null
  );
});

test("findModelVersionRequirement flags gpt-5.5 and gpt-5-5 variants", () => {
  assert.equal(findModelVersionRequirement("gpt-5.5").label, "gpt-5.5");
  assert.equal(findModelVersionRequirement("gpt-5-5").label, "gpt-5.5");
  assert.equal(findModelVersionRequirement("gpt-5-codex"), null);
  assert.equal(findModelVersionRequirement("gpt-5.4"), null);
  assert.equal(findModelVersionRequirement(null), null);
});

test("findChatgptIncompatibleModel flags gpt-5-codex", () => {
  assert.equal(findChatgptIncompatibleModel("gpt-5-codex").label, "gpt-5-codex");
  assert.equal(findChatgptIncompatibleModel("gpt-5.5"), null);
  assert.equal(findChatgptIncompatibleModel(""), null);
});

test("buildModelCompatibilityWarnings warns when CLI is older than the model needs", () => {
  const warnings = buildModelCompatibilityWarnings({
    pinnedModel: "gpt-5.5",
    installedVersion: parseCodexVersion("codex-cli 0.120.0"),
    authMethod: "chatgpt"
  });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, "model-needs-newer-cli");
  assert.equal(warnings[0].pinnedModel, "gpt-5.5");
  assert.equal(warnings[0].requiredVersion, "0.125.0");
  assert.match(warnings[0].message, /requires Codex CLI >= 0\.125\.0/);
  assert.match(warnings[0].message, /npm install -g @openai\/codex@latest/);
});

test("buildModelCompatibilityWarnings stays quiet when CLI is fresh enough", () => {
  const warnings = buildModelCompatibilityWarnings({
    pinnedModel: "gpt-5.5",
    installedVersion: parseCodexVersion("codex-cli 0.130.0"),
    authMethod: "chatgpt"
  });
  assert.deepEqual(warnings, []);
});

test("buildModelCompatibilityWarnings warns when ChatGPT auth is paired with an API-key-only model", () => {
  const warnings = buildModelCompatibilityWarnings({
    pinnedModel: "gpt-5-codex",
    installedVersion: parseCodexVersion("codex-cli 0.130.0"),
    authMethod: "chatgpt"
  });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, "model-requires-api-key");
  assert.match(warnings[0].message, /not supported when Codex is signed in with a ChatGPT account/);
});

test("buildModelCompatibilityWarnings stays quiet for gpt-5-codex under API-key auth", () => {
  const warnings = buildModelCompatibilityWarnings({
    pinnedModel: "gpt-5-codex",
    installedVersion: parseCodexVersion("codex-cli 0.130.0"),
    authMethod: "apiKey"
  });
  assert.deepEqual(warnings, []);
});

test("buildModelCompatibilityWarnings warns when CLI is older than latest published", () => {
  const warnings = buildModelCompatibilityWarnings({
    pinnedModel: null,
    installedVersion: parseCodexVersion("codex-cli 0.120.0"),
    authMethod: null,
    latestVersion: "0.130.0"
  });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, "codex-cli-outdated");
  assert.match(warnings[0].message, /older than the latest published @openai\/codex 0\.130\.0/);
});

test("getLatestCodexNpmVersion uses the injected runner and parses the printed version", () => {
  const result = getLatestCodexNpmVersion({
    runCommand() {
      return {
        command: "npm",
        args: ["view", "@openai/codex", "version"],
        status: 0,
        signal: null,
        stdout: "0.130.0\n",
        stderr: "",
        error: null
      };
    }
  });
  assert.deepEqual(result, { available: true, version: "0.130.0" });
});

test("getLatestCodexNpmVersion reports unavailable on non-zero exit", () => {
  const result = getLatestCodexNpmVersion({
    runCommand() {
      return {
        command: "npm",
        args: ["view", "@openai/codex", "version"],
        status: 1,
        signal: null,
        stdout: "",
        stderr: "npm ERR! offline\n",
        error: null
      };
    }
  });
  assert.equal(result.available, false);
  assert.match(result.detail, /offline/);
});

test("renderSetupReport surfaces model warnings under a Warnings section", () => {
  const output = renderSetupReport({
    ready: false,
    node: { available: true, detail: "v20.10.0" },
    npm: { available: true, detail: "10.2.3" },
    codex: { available: true, detail: "codex-cli 0.120.0; advanced runtime available", version: "0.120.0", versionRaw: "codex-cli 0.120.0" },
    auth: { available: true, loggedIn: true, detail: "ChatGPT login active", source: "app-server", authMethod: "chatgpt" },
    sessionRuntime: { mode: "direct", label: "direct startup", detail: "no shared runtime", endpoint: null },
    reviewGateEnabled: false,
    pinnedModel: "gpt-5.5",
    codexVersion: "0.120.0",
    latestCodexVersion: null,
    latestCodexVersionCheck: null,
    modelWarnings: [
      {
        type: "model-needs-newer-cli",
        pinnedModel: "gpt-5.5",
        installedVersion: "0.120.0",
        requiredVersion: "0.125.0",
        message: "Pinned model \"gpt-5.5\" requires Codex CLI >= 0.125.0, but 0.120.0 is installed. Run `npm install -g @openai/codex@latest` and rerun `/codex:setup`."
      }
    ],
    actionsTaken: [],
    nextSteps: ["Pinned model \"gpt-5.5\" requires Codex CLI >= 0.125.0, but 0.120.0 is installed. Run `npm install -g @openai/codex@latest` and rerun `/codex:setup`."]
  });
  assert.match(output, /Warnings:/);
  assert.match(output, /Pinned model "gpt-5\.5" requires Codex CLI >= 0\.125\.0/);
  assert.match(output, /pinned model \(~\/\.codex\/config\.toml\): gpt-5\.5/);
});

test("setup --json surfaces a model warning when the pinned model needs a newer CLI", () => {
  const binDir = makeTempDir("codex-bin-");
  installFakeCodex(binDir, "review-ok", { versionString: "codex-cli 0.120.0" });
  const home = makeTempDir("codex-home-");
  writeCodexConfig(home, `model = "gpt-5.5"\n`);

  const env = {
    ...buildEnv(binDir),
    CODEX_HOME: path.join(home, ".codex")
  };

  const result = run(process.execPath, [SCRIPT, "setup", "--json"], { cwd: ROOT, env });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);

  // backwards-compat: existing fields still present
  assert.equal(payload.codex.available, true);
  assert.match(payload.codex.detail, /advanced runtime available/);

  // new fields
  assert.equal(payload.pinnedModel, "gpt-5.5");
  assert.equal(payload.codexVersion, "0.120.0");
  assert.equal(payload.latestCodexVersion, null);
  assert.ok(Array.isArray(payload.modelWarnings));
  const warning = payload.modelWarnings.find((entry) => entry.type === "model-needs-newer-cli");
  assert.ok(warning, `expected model-needs-newer-cli warning, got ${JSON.stringify(payload.modelWarnings)}`);
  assert.equal(warning.pinnedModel, "gpt-5.5");
  assert.equal(warning.installedVersion, "0.120.0");
  assert.equal(warning.requiredVersion, "0.125.0");

  // surfaces in nextSteps
  assert.ok(
    payload.nextSteps.some((step) => /requires Codex CLI >= 0\.125\.0/.test(step)),
    `expected nextSteps to include the warning, got ${JSON.stringify(payload.nextSteps)}`
  );
});

test("setup --json stays quiet for unrelated models", () => {
  const binDir = makeTempDir("codex-bin-clean-");
  installFakeCodex(binDir, "review-ok", { versionString: "codex-cli 0.120.0" });
  const home = makeTempDir("codex-home-clean-");
  writeCodexConfig(home, `model = "gpt-5.4"\n`);

  const env = {
    ...buildEnv(binDir),
    CODEX_HOME: path.join(home, ".codex")
  };

  const result = run(process.execPath, [SCRIPT, "setup", "--json"], { cwd: ROOT, env });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.pinnedModel, "gpt-5.4");
  assert.deepEqual(payload.modelWarnings, []);
});
