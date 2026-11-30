import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DEFAULT_SLUG_MAX_LENGTH = 48;

export function slugFromTask(task, options = {}) {
  const maxLength = options.maxLength ?? DEFAULT_SLUG_MAX_LENGTH;
  const normalized = String(task ?? "")
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

  const slug = normalized || "plan";
  if (slug.length <= maxLength) {
    return slug;
  }

  return slug.slice(0, maxLength).replace(/-+$/g, "") || "plan";
}

export function shortIdForTask(task, salt = "") {
  const hash = createHash("sha256").update(`${task}\n${salt}`).digest("hex").slice(0, 6);
  return hash || randomBytes(3).toString("hex");
}

export function defaultPlanPath(cwd, task, options = {}) {
  const slug = slugFromTask(task);
  const id = options.id ?? shortIdForTask(task, options.salt ?? String(Date.now()));
  return path.join(cwd, ".codex", "plans", `${slug}-${id}.md`);
}

export function resolvePlanOutputPath(cwd, outputPath) {
  return path.resolve(cwd, outputPath);
}

export function writePlanFile(planPath, body) {
  fs.mkdirSync(path.dirname(planPath), { recursive: true });
  const output = String(body ?? "").trimEnd();
  fs.writeFileSync(planPath, `${output}\n`, "utf8");
  return planPath;
}

export function readPlanFile(planPath) {
  return fs.readFileSync(planPath, "utf8");
}
