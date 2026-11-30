import test from "node:test";
import assert from "node:assert/strict";

import {
  renderNativeReviewResult,
  renderPlanResult,
  renderReviewResult,
  renderStoredJobResult,
  renderTaskResult
} from "../plugins/codex/scripts/lib/render.mjs";

const STALE_CLI_ENVELOPE = JSON.stringify({
  type: "error",
  status: 400,
  error: {
    type: "invalid_request_error",
    message: "The 'gpt-5.5' model requires a newer version of Codex. Please upgrade to the latest app or CLI and try again."
  }
});

test("renderReviewResult degrades gracefully when JSON is missing required review fields", () => {
  const output = renderReviewResult(
    {
      parsed: {
        verdict: "approve",
        summary: "Looks fine."
      },
      rawOutput: JSON.stringify({
        verdict: "approve",
        summary: "Looks fine."
      }),
      parseError: null
    },
    {
      reviewLabel: "Adversarial Review",
      targetLabel: "working tree diff"
    }
  );

  assert.match(output, /Codex returned JSON with an unexpected review shape\./);
  assert.match(output, /Missing array `findings`\./);
  assert.match(output, /Raw final message:/);
});

test("renderStoredJobResult prefers rendered output for structured review jobs", () => {
  const output = renderStoredJobResult(
    {
      id: "review-123",
      status: "completed",
      title: "Codex Adversarial Review",
      jobClass: "review",
      threadId: "thr_123"
    },
    {
      threadId: "thr_123",
      rendered: "# Codex Adversarial Review\n\nTarget: working tree diff\nVerdict: needs-attention\n",
      result: {
        result: {
          verdict: "needs-attention",
          summary: "One issue.",
          findings: [],
          next_steps: []
        },
        rawOutput:
          '{"verdict":"needs-attention","summary":"One issue.","findings":[],"next_steps":[]}'
      }
    }
  );

  assert.match(output, /^# Codex Adversarial Review/);
  assert.doesNotMatch(output, /^\{/);
  assert.match(output, /Codex session ID: thr_123/);
  assert.match(output, /Resume in Codex: codex resume thr_123/);
});

test("renderTaskResult formats Codex error envelope with hint instead of dumping JSON", () => {
  const output = renderTaskResult(
    {
      rawOutput: "",
      failureMessage: STALE_CLI_ENVELOPE
    },
    { title: "Codex Ask" }
  );

  assert.doesNotMatch(output, /^\{/);
  assert.match(output, /^Codex error \(400\)/);
  assert.match(output, /requires a newer version of Codex/);
  assert.match(output, /npm install -g @openai\/codex@latest/);
});

test("renderTaskResult preserves rawOutput when Codex returned a final message", () => {
  const output = renderTaskResult(
    {
      rawOutput: "All good.",
      failureMessage: ""
    },
    { title: "Codex Ask" }
  );

  assert.equal(output, "All good.\n");
});

test("renderTaskResult falls back to plain failure message when not a Codex envelope", () => {
  const output = renderTaskResult(
    {
      rawOutput: "",
      failureMessage: "plain failure"
    },
    { title: "Codex Ask" }
  );

  assert.equal(output, "plain failure\n");
});

test("renderPlanResult shows formatted Codex error when no plan body returned", () => {
  const output = renderPlanResult(
    {
      rawOutput: "",
      failureMessage: STALE_CLI_ENVELOPE
    },
    { planPath: "/tmp/plan.md" }
  );

  assert.match(output, /^# Codex Plan/);
  assert.match(output, /Codex error \(400\)/);
  assert.match(output, /requires a newer version of Codex/);
});

test("renderNativeReviewResult formats Codex error from stderr instead of dumping JSON block", () => {
  const output = renderNativeReviewResult(
    {
      status: 1,
      stdout: "",
      stderr: STALE_CLI_ENVELOPE
    },
    { reviewLabel: "Review", targetLabel: "working tree diff" }
  );

  assert.match(output, /Codex error \(400\)/);
  assert.match(output, /requires a newer version of Codex/);
  assert.doesNotMatch(output, /```text/);
});

test("renderReviewResult uses Codex error block when parseError is an envelope", () => {
  const output = renderReviewResult(
    {
      parsed: null,
      parseError: STALE_CLI_ENVELOPE,
      rawOutput: ""
    },
    { reviewLabel: "Adversarial Review", targetLabel: "working tree diff" }
  );

  assert.match(output, /^# Codex Adversarial Review/);
  assert.match(output, /Codex error \(400\)/);
  assert.doesNotMatch(output, /Codex did not return valid structured JSON/);
});
