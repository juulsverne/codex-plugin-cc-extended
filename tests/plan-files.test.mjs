import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import {
  defaultPlanPath,
  resolvePlanOutputPath,
  shortIdForTask,
  slugFromTask,
  writePlanFile
} from "../plugins/codex/scripts/lib/plan-files.mjs";
import { makeTempDir } from "./helpers.mjs";

test("slug generation handles long task strings and special characters", () => {
  assert.equal(
    slugFromTask("Migrate the auth module to JWTs with rollback safety!", { maxLength: 80 }),
    "migrate-the-auth-module-to-jwts-with-rollback-safety"
  );
  assert.equal(slugFromTask("  ***  "), "plan");
  assert.ok(slugFromTask("x ".repeat(100)).length <= 48);
});

test("short plan ids are stable for the same task and salt", () => {
  const first = shortIdForTask("migrate auth", "salt");
  const second = shortIdForTask("migrate auth", "salt");
  assert.equal(first, second);
  assert.notEqual(first, shortIdForTask("migrate auth", "other"));
});

test("default output, explicit output, and overwrite behavior", () => {
  const repo = makeTempDir();
  const planPath = defaultPlanPath(repo, "Migrate auth", { id: "abc123" });
  assert.equal(planPath, path.join(repo, ".codex", "plans", "migrate-auth-abc123.md"));

  const explicit = resolvePlanOutputPath(repo, "docs/plan.md");
  assert.equal(explicit, path.join(repo, "docs", "plan.md"));

  writePlanFile(explicit, "first\n");
  writePlanFile(explicit, "second\n");
  assert.equal(fs.readFileSync(explicit, "utf8"), "second\n");
});
