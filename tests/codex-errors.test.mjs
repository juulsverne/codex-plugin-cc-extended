import test from "node:test";
import assert from "node:assert/strict";

import {
  formatCodexError,
  formatCodexErrorFrom,
  parseCodexErrorEnvelope
} from "../plugins/codex/scripts/lib/codex-errors.mjs";
import {
  renderNativeReviewResult,
  renderReviewResult,
  renderTaskResult
} from "../plugins/codex/scripts/lib/render.mjs";

const STALE_CLI_ENVELOPE = {
  type: "error",
  status: 400,
  error: {
    type: "invalid_request_error",
    message: "The 'gpt-5.5' model requires a newer version of Codex. Please upgrade to the latest app or CLI and try again."
  }
};

const CHATGPT_AUTH_ENVELOPE = {
  type: "error",
  status: 400,
  error: {
    type: "invalid_request_error",
    message: "The 'gpt-5.5' model is not supported when using Codex with a ChatGPT account."
  }
};

test("parseCodexErrorEnvelope reads a plain object envelope", () => {
  const parsed = parseCodexErrorEnvelope(STALE_CLI_ENVELOPE);
  assert.ok(parsed);
  assert.equal(parsed.message, STALE_CLI_ENVELOPE.error.message);
  assert.equal(parsed.type, "invalid_request_error");
  assert.equal(parsed.status, 400);
  assert.match(parsed.hint, /npm install -g @openai\/codex@latest/);
});

test("parseCodexErrorEnvelope parses a JSON string envelope", () => {
  const parsed = parseCodexErrorEnvelope(JSON.stringify(STALE_CLI_ENVELOPE));
  assert.ok(parsed);
  assert.equal(parsed.status, 400);
  assert.match(parsed.hint, /npm install/);
});

test("parseCodexErrorEnvelope extracts an embedded envelope from a longer string", () => {
  const wrapped = `Codex error: ${JSON.stringify(STALE_CLI_ENVELOPE)} -- additional broker noise`;
  const parsed = parseCodexErrorEnvelope(wrapped);
  assert.ok(parsed);
  assert.equal(parsed.type, "invalid_request_error");
});

test("parseCodexErrorEnvelope picks the ChatGPT-auth hint", () => {
  const parsed = parseCodexErrorEnvelope(CHATGPT_AUTH_ENVELOPE);
  assert.ok(parsed);
  assert.match(parsed.hint, /codex login --with-api-key/);
});

test("parseCodexErrorEnvelope returns null for unrelated text", () => {
  assert.equal(parseCodexErrorEnvelope("everything is fine"), null);
  assert.equal(parseCodexErrorEnvelope(null), null);
  assert.equal(parseCodexErrorEnvelope({}), null);
  assert.equal(parseCodexErrorEnvelope({ type: "error" }), null);
  assert.equal(parseCodexErrorEnvelope({ type: "error", error: {} }), null);
  // Plain JSON object that is not an error envelope.
  assert.equal(parseCodexErrorEnvelope('{"verdict":"approve","summary":"ok"}'), null);
});

test("formatCodexError renders a headline, indented detail, and hint", () => {
  const formatted = formatCodexErrorFrom(STALE_CLI_ENVELOPE);
  assert.ok(formatted);
  const lines = formatted.split("\n");
  assert.equal(lines[0], "Codex error (HTTP 400 invalid_request_error):");
  assert.match(lines[1], /^ {2}The 'gpt-5\.5' model requires/);
  assert.match(lines[2], /^Hint: .*npm install/);
});

test("formatCodexError omits the hint when none matches", () => {
  const parsed = parseCodexErrorEnvelope({
    type: "error",
    status: 500,
    error: { type: "server_error", message: "transient failure" }
  });
  const formatted = formatCodexError(parsed);
  assert.match(formatted, /^Codex error \(HTTP 500 server_error\):/);
  assert.match(formatted, /^ {2}transient failure$/m);
  assert.doesNotMatch(formatted, /^Hint:/m);
});

test("renderTaskResult formats a Codex envelope failureMessage", () => {
  const output = renderTaskResult(
    {
      rawOutput: "",
      failureMessage: JSON.stringify(STALE_CLI_ENVELOPE)
    },
    { title: "Codex Task", jobId: "task-1", write: false }
  );

  assert.match(output, /^Codex error \(HTTP 400 invalid_request_error\):/);
  assert.match(output, /requires a newer version of Codex/);
  assert.match(output, /Hint: .*npm install -g @openai\/codex@latest/);
  // The raw JSON blob should be replaced by the friendly block.
  assert.doesNotMatch(output, /^\{"type":"error"/);
});

test("renderTaskResult prefers the pre-parsed codexError when provided", () => {
  const codexError = parseCodexErrorEnvelope(CHATGPT_AUTH_ENVELOPE);
  const output = renderTaskResult(
    {
      rawOutput: "",
      failureMessage: "Codex error: something went wrong",
      codexError
    },
    { title: "Codex Task", jobId: "task-1", write: false }
  );

  assert.match(output, /not supported when using Codex with a ChatGPT account/);
  assert.match(output, /Hint: .*codex login --with-api-key/);
});

test("renderTaskResult falls back to the raw failure text when not an envelope", () => {
  const output = renderTaskResult(
    {
      rawOutput: "",
      failureMessage: "Codex CLI is not installed"
    },
    { title: "Codex Task", jobId: "task-1", write: false }
  );

  assert.match(output, /Codex CLI is not installed/);
  assert.doesNotMatch(output, /Codex error \(HTTP/);
});

test("renderNativeReviewResult surfaces a Codex error envelope from stderr", () => {
  const output = renderNativeReviewResult(
    {
      status: 1,
      stdout: "",
      stderr: JSON.stringify(STALE_CLI_ENVELOPE)
    },
    { reviewLabel: "Review", targetLabel: "working tree diff" }
  );

  assert.match(output, /Codex error \(HTTP 400 invalid_request_error\):/);
  assert.match(output, /Hint: .*npm install/);
  // The raw JSON envelope should NOT be re-printed in a stderr code fence.
  assert.doesNotMatch(output, /```text[\s\S]*"type":"error"/);
});

test("renderReviewResult surfaces a Codex error envelope when JSON parsing failed", () => {
  const output = renderReviewResult(
    {
      parsed: null,
      parseError: "Unexpected token",
      rawOutput: "",
      failureMessage: JSON.stringify(CHATGPT_AUTH_ENVELOPE)
    },
    {
      reviewLabel: "Adversarial Review",
      targetLabel: "working tree diff"
    }
  );

  assert.match(output, /^# Codex Adversarial Review/);
  assert.match(output, /not supported when using Codex with a ChatGPT account/);
  assert.match(output, /Hint: .*codex login --with-api-key/);
  // Should not print the raw JSON envelope as a fallback "Raw final message".
  assert.doesNotMatch(output, /Raw final message:/);
});
