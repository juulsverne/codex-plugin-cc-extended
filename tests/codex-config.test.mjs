import test from "node:test";
import assert from "node:assert/strict";

import {
  buildModelInheritanceNote,
  evaluateModelCompatibility,
  extractTopLevelStringField,
  parseCodexVersion,
  readCodexConfigSnapshot
} from "../plugins/codex/scripts/lib/codex-config.mjs";

const SAMPLE_CONFIG = `model = "gpt-5.5"
model_reasoning_effort = "high"
personality = "pragmatic"

[mcp_servers.example]
command = "/usr/bin/example"

[projects.'/tmp/whatever']
trust_level = "trusted"
`;

const CONFIG_WITHOUT_MODEL = `model_reasoning_effort = "low"

[features]
multi_agent = true
`;

const CONFIG_WITH_QUOTED_MODEL_INSIDE_SECTION = `[features]
model = "ignored-because-this-is-in-section"
`;

test("extractTopLevelStringField pulls the first occurrence before a section header", () => {
  assert.equal(extractTopLevelStringField(SAMPLE_CONFIG, "model"), "gpt-5.5");
  assert.equal(extractTopLevelStringField(SAMPLE_CONFIG, "model_reasoning_effort"), "high");
});

test("extractTopLevelStringField returns null when field is only inside a section", () => {
  assert.equal(extractTopLevelStringField(CONFIG_WITH_QUOTED_MODEL_INSIDE_SECTION, "model"), null);
});

test("extractTopLevelStringField returns null when field is absent", () => {
  assert.equal(extractTopLevelStringField(CONFIG_WITHOUT_MODEL, "model"), null);
});

test("readCodexConfigSnapshot accepts an injected reader and config path", () => {
  const snapshot = readCodexConfigSnapshot({
    configPath: "/fake/config.toml",
    readFile: (p) => {
      assert.equal(p, "/fake/config.toml");
      return SAMPLE_CONFIG;
    }
  });

  assert.equal(snapshot.configExists, true);
  assert.equal(snapshot.pinnedModel, "gpt-5.5");
  assert.equal(snapshot.pinnedReasoningEffort, "high");
  assert.equal(snapshot.configPath, "/fake/config.toml");
});

test("readCodexConfigSnapshot reports configExists=false when reader throws ENOENT", () => {
  const snapshot = readCodexConfigSnapshot({
    configPath: "/fake/missing.toml",
    readFile: () => {
      const error = new Error("missing");
      error.code = "ENOENT";
      throw error;
    }
  });

  assert.equal(snapshot.configExists, false);
  assert.equal(snapshot.pinnedModel, null);
});

test("readCodexConfigSnapshot surfaces other read errors as snapshot.error", () => {
  const snapshot = readCodexConfigSnapshot({
    configPath: "/fake/permission.toml",
    readFile: () => {
      throw new Error("permission denied");
    }
  });

  assert.equal(snapshot.configExists, false);
  assert.equal(snapshot.pinnedModel, null);
  assert.match(snapshot.error, /permission denied/);
});

test("parseCodexVersion handles standard and pre-release version strings", () => {
  assert.deepEqual(parseCodexVersion("codex-cli 0.120.0"), {
    raw: "0.120.0",
    major: 0,
    minor: 120,
    patch: 0,
    prerelease: null
  });

  assert.deepEqual(parseCodexVersion("codex-cli 0.129.0-alpha.12"), {
    raw: "0.129.0-alpha.12",
    major: 0,
    minor: 129,
    patch: 0,
    prerelease: "alpha.12"
  });

  assert.equal(parseCodexVersion(""), null);
  assert.equal(parseCodexVersion(null), null);
  assert.equal(parseCodexVersion("not a version"), null);
});

test("evaluateModelCompatibility flags bleeding-edge model pins as warnings", () => {
  const result = evaluateModelCompatibility({
    pinnedModel: "gpt-5.5",
    authMethod: "chatgpt"
  });

  const labels = result.warnings.map((warning) => warning.label);
  assert.ok(labels.includes("bleeding-edge-model"));
});

test("evaluateModelCompatibility flags API-key-only models when on ChatGPT auth", () => {
  const result = evaluateModelCompatibility({
    pinnedModel: "gpt-5-codex",
    authMethod: "chatgpt"
  });

  const labels = result.warnings.map((warning) => warning.label);
  assert.ok(labels.includes("auth-method-mismatch"));
  assert.equal(
    result.warnings.find((warning) => warning.label === "auth-method-mismatch").severity,
    "error"
  );
});

test("evaluateModelCompatibility does not flag API-key models when on apiKey auth", () => {
  const result = evaluateModelCompatibility({
    pinnedModel: "gpt-5-codex",
    authMethod: "apiKey"
  });

  const labels = result.warnings.map((warning) => warning.label);
  assert.equal(labels.includes("auth-method-mismatch"), false);
});

test("evaluateModelCompatibility returns no warnings when no model is pinned", () => {
  const result = evaluateModelCompatibility({ pinnedModel: null, authMethod: "chatgpt" });
  assert.deepEqual(result.warnings, []);
});

test("buildModelInheritanceNote returns null when no model is pinned", () => {
  assert.equal(buildModelInheritanceNote(null), null);
});

test("buildModelInheritanceNote describes pinned-model inheritance", () => {
  const note = buildModelInheritanceNote("gpt-5.3-codex-spark");
  assert.match(note, /inherit model "gpt-5\.3-codex-spark"/);
  assert.match(note, /--model/);
});
