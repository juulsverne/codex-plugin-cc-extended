import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { makeTempDir } from "./helpers.mjs";
import {
  buildShimContents,
  defaultBinDir,
  installShim,
  isOnPath,
  shimFileName
} from "../plugins/codex/scripts/lib/relief-shim.mjs";

test("shimFileName picks .cmd on Windows and bare on Unix", () => {
  assert.equal(shimFileName({ platform: "win32" }), "codex-relief.cmd");
  assert.equal(shimFileName({ platform: "linux" }), "codex-relief");
  assert.equal(shimFileName({ platform: "darwin" }), "codex-relief");
});

test("defaultBinDir returns ~/.local/bin on Unix and ~/bin on Windows", () => {
  assert.equal(defaultBinDir({ platform: "linux", homeDir: "/home/x" }), "/home/x/.local/bin");
  assert.equal(defaultBinDir({ platform: "darwin", homeDir: "/Users/x" }), "/Users/x/.local/bin");
  const win = defaultBinDir({ platform: "win32", homeDir: "C:\\Users\\x" });
  assert.match(win, /[\\/]bin$/);
});

test("buildShimContents emits a bash exec line with quoting on Unix", () => {
  const contents = buildShimContents({
    companionPath: "/plugins/codex/scripts/codex-companion.mjs",
    platform: "linux",
    nodePath: "/usr/bin/node"
  });
  assert.match(contents, /^#!\/usr\/bin\/env bash/);
  assert.match(contents, /exec "\/usr\/bin\/node" "\/plugins\/codex\/scripts\/codex-companion.mjs" relief "\$@"/);
});

test("buildShimContents emits a .cmd file with relief subcommand on Windows", () => {
  const contents = buildShimContents({
    companionPath: "C:\\plugins\\codex\\scripts\\codex-companion.mjs",
    platform: "win32",
    nodePath: "C:\\Program Files\\nodejs\\node.exe"
  });
  assert.match(contents, /^@echo off/);
  assert.match(contents, /"C:\\Program Files\\nodejs\\node.exe" "C:\\plugins\\codex\\scripts\\codex-companion.mjs" relief %\*/);
});

test("buildShimContents requires companionPath", () => {
  assert.throws(() => buildShimContents({}), /companionPath/);
});

test("isOnPath splits PATH on the platform separator and matches resolved dirs", () => {
  // Use synthetic absolute paths so the assertion is platform-agnostic on the host.
  assert.equal(isOnPath("/usr/local/bin", { env: { PATH: "/usr/local/bin" }, platform: "linux" }), true);
  assert.equal(isOnPath("/usr/local/bin", { env: { PATH: "/somewhere/else" }, platform: "linux" }), false);
  assert.equal(
    isOnPath("C:\\Users\\me\\bin", { env: { PATH: "C:\\Users\\me\\bin;C:\\windows" }, platform: "win32" }),
    true
  );
  assert.equal(
    isOnPath("C:\\Users\\me\\bin", { env: { PATH: "/usr/local/bin:/usr/bin" }, platform: "linux" }),
    false
  );
});

test("installShim writes the shim and reports the on-path state", () => {
  const tmp = makeTempDir();
  const binDir = path.join(tmp, "bin");
  const companionPath = path.join(tmp, "scripts", "codex-companion.mjs");

  const report = installShim({
    companionPath,
    binDir,
    platform: process.platform,
    env: { PATH: binDir }
  });

  assert.equal(report.installed, true);
  assert.equal(report.replaced, false);
  assert.equal(report.onPath, true);
  assert.ok(fs.existsSync(report.targetPath));
  const written = fs.readFileSync(report.targetPath, "utf8");
  assert.match(written, /codex-companion\.mjs/);
});

test("installShim --dry-run does not write the file", () => {
  const tmp = makeTempDir();
  const binDir = path.join(tmp, "bin");
  const companionPath = path.join(tmp, "scripts", "codex-companion.mjs");

  const report = installShim({
    companionPath,
    binDir,
    dryRun: true,
    platform: process.platform
  });

  assert.equal(report.installed, false);
  assert.equal(report.dryRun, true);
  assert.equal(fs.existsSync(report.targetPath), false);
});

test("installShim overwrites an existing shim and reports replaced=true", () => {
  const tmp = makeTempDir();
  const binDir = path.join(tmp, "bin");
  const companionPath = path.join(tmp, "scripts", "codex-companion.mjs");

  const first = installShim({ companionPath, binDir, platform: process.platform });
  const second = installShim({ companionPath, binDir, platform: process.platform });
  assert.equal(first.replaced, false);
  assert.equal(second.replaced, true);
  assert.ok(fs.existsSync(second.targetPath));
});
