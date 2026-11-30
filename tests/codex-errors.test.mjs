import test from "node:test";
import assert from "node:assert/strict";

import {
  formatCodexErrorBlock,
  isCodexErrorString,
  parseCodexErrorEnvelope,
  tryParseEmbeddedCodexError
} from "../plugins/codex/scripts/lib/codex-errors.mjs";

const STALE_CLI_ENVELOPE = JSON.stringify({
  type: "error",
  status: 400,
  error: {
    type: "invalid_request_error",
    message: "The 'gpt-5.5' model requires a newer version of Codex. Please upgrade to the latest app or CLI and try again."
  }
});

const AUTH_MISMATCH_ENVELOPE = JSON.stringify({
  type: "error",
  status: 400,
  error: {
    type: "invalid_request_error",
    message: "The 'gpt-5-codex' model is not supported when using Codex with a ChatGPT account."
  }
});

const CONTEXT_WINDOW_ENVELOPE = JSON.stringify({
  error: {
    message: "Your input exceeds the context window of this model. Please adjust your input and try again.",
    type: "invalid_request_error",
    code: "context_length_exceeded"
  }
});

test("parseCodexErrorEnvelope extracts message, status, and stale-CLI hint", () => {
  const parsed = parseCodexErrorEnvelope(STALE_CLI_ENVELOPE);
  assert.ok(parsed);
  assert.equal(parsed.status, 400);
  assert.equal(parsed.type, "invalid_request_error");
  assert.match(parsed.message, /requires a newer version of Codex/);
  assert.equal(parsed.hintLabel, "stale-cli");
  assert.match(parsed.hint, /npm install -g @openai\/codex@latest/);
});

test("parseCodexErrorEnvelope detects auth-method mismatch", () => {
  const parsed = parseCodexErrorEnvelope(AUTH_MISMATCH_ENVELOPE);
  assert.ok(parsed);
  assert.equal(parsed.hintLabel, "auth-method-mismatch");
  assert.match(parsed.hint, /codex login --with-api-key/);
});

test("parseCodexErrorEnvelope detects context-window exhaustion", () => {
  const parsed = parseCodexErrorEnvelope(CONTEXT_WINDOW_ENVELOPE);
  assert.ok(parsed);
  assert.equal(parsed.hintLabel, "context-window");
  assert.equal(parsed.code, "context_length_exceeded");
});

test("parseCodexErrorEnvelope accepts a parsed object as input", () => {
  const parsed = parseCodexErrorEnvelope(JSON.parse(STALE_CLI_ENVELOPE));
  assert.ok(parsed);
  assert.equal(parsed.status, 400);
});

test("parseCodexErrorEnvelope returns null for plain text", () => {
  assert.equal(parseCodexErrorEnvelope("just a plain message"), null);
  assert.equal(parseCodexErrorEnvelope(""), null);
  assert.equal(parseCodexErrorEnvelope(null), null);
  assert.equal(parseCodexErrorEnvelope(undefined), null);
});

test("parseCodexErrorEnvelope returns null when no message field is present", () => {
  assert.equal(parseCodexErrorEnvelope(JSON.stringify({ ok: true })), null);
  assert.equal(parseCodexErrorEnvelope(JSON.stringify({ error: { type: "x" } })), null);
});

test("tryParseEmbeddedCodexError handles a JSON envelope embedded in surrounding text", () => {
  const wrapped = `Codex error: ${STALE_CLI_ENVELOPE}\nTurn failed.`;
  const parsed = tryParseEmbeddedCodexError(wrapped);
  assert.ok(parsed);
  assert.equal(parsed.hintLabel, "stale-cli");
});

test("tryParseEmbeddedCodexError returns null when no JSON object is present", () => {
  assert.equal(tryParseEmbeddedCodexError("plain failure text"), null);
});

test("formatCodexErrorBlock includes status, message, and hint", () => {
  const parsed = parseCodexErrorEnvelope(STALE_CLI_ENVELOPE);
  const formatted = formatCodexErrorBlock(parsed);
  assert.match(formatted, /^Codex error \(400\) \[invalid_request_error\]:/);
  assert.match(formatted, /requires a newer version of Codex/);
  assert.match(formatted, /npm install -g @openai\/codex@latest/);
});

test("formatCodexErrorBlock handles missing status and type gracefully", () => {
  const parsed = parseCodexErrorEnvelope(JSON.stringify({ error: { message: "boom" } }));
  const formatted = formatCodexErrorBlock(parsed);
  assert.match(formatted, /^Codex error:/);
  assert.match(formatted, /boom/);
});

test("isCodexErrorString matches recognized envelopes only", () => {
  assert.equal(isCodexErrorString(STALE_CLI_ENVELOPE), true);
  assert.equal(isCodexErrorString("plain text"), false);
});
