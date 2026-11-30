/**
 * Helpers for recognizing Codex app-server error envelopes and rendering
 * a friendly terminal-readable message for them.
 *
 * The Codex app-server returns errors as JSON envelopes shaped roughly like:
 *   {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"..."}}
 *
 * Without parsing, callers see the raw JSON blob and a generic
 * "Background shell failed" wrapper. parseCodexErrorEnvelope() recognises
 * the envelope and formatCodexError() renders a human-readable block
 * with an actionable hint when we know the error class.
 */

const KNOWN_HINTS = [
  {
    test: /requires a newer version of Codex/i,
    hint: "Update the Codex CLI: `npm install -g @openai/codex@latest`."
  },
  {
    test: /not supported when using Codex with a ChatGPT account/i,
    hint:
      "Either switch to API-key auth via `codex login --with-api-key`, or pick a different model in `~/.codex/config.toml`."
  }
];

function tryParseJson(text) {
  if (typeof text !== "string") {
    return null;
  }
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function findEnvelopeInText(text) {
  if (typeof text !== "string") {
    return null;
  }
  const direct = tryParseJson(text);
  if (direct) {
    return direct;
  }
  // Look for the first `{"type":"error"...}` blob embedded in a longer string
  // (e.g. when the error message is `Codex error: {...}` from the broker).
  const match = text.match(/\{"type":"error"[\s\S]*\}/);
  if (!match) {
    return null;
  }
  return tryParseJson(match[0]);
}

function pickHint(message) {
  if (!message) {
    return null;
  }
  for (const candidate of KNOWN_HINTS) {
    if (candidate.test.test(message)) {
      return candidate.hint;
    }
  }
  return null;
}

/**
 * Parse a Codex app-server error envelope from a string or object.
 *
 * @param {unknown} input - JSON string, parsed object, or any other value.
 * @returns {{ message: string, type: string | null, status: number | null, hint: string | null, raw: string } | null}
 *          Structured error info, or null when the input is not a recognisable
 *          Codex error envelope.
 */
export function parseCodexErrorEnvelope(input) {
  if (input == null) {
    return null;
  }

  let value;
  if (typeof input === "string") {
    value = findEnvelopeInText(input);
  } else if (typeof input === "object") {
    value = input;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  if (value.type !== "error") {
    return null;
  }
  const inner = value.error;
  if (!inner || typeof inner !== "object" || Array.isArray(inner)) {
    return null;
  }
  const message = typeof inner.message === "string" ? inner.message.trim() : "";
  if (!message) {
    return null;
  }
  const type = typeof inner.type === "string" && inner.type.trim() ? inner.type.trim() : null;
  const status = Number.isFinite(value.status) ? value.status : null;

  return {
    message,
    type,
    status,
    hint: pickHint(message),
    raw: typeof input === "string" ? input.trim() : JSON.stringify(value)
  };
}

/**
 * Render a parsed Codex error envelope as a human-readable terminal block.
 * Returns null if the input is not a parsed envelope.
 *
 * Format:
 *   Codex error (HTTP 400 invalid_request_error):
 *     <error message>
 *   Hint: <actionable hint>
 *
 * @param {ReturnType<typeof parseCodexErrorEnvelope> | null} parsed
 * @returns {string | null}
 */
export function formatCodexError(parsed) {
  if (!parsed) {
    return null;
  }

  const headlineSuffix = [];
  if (parsed.status != null) {
    headlineSuffix.push(`HTTP ${parsed.status}`);
  }
  if (parsed.type) {
    headlineSuffix.push(parsed.type);
  }
  const headline =
    headlineSuffix.length > 0
      ? `Codex error (${headlineSuffix.join(" ")}):`
      : "Codex error:";

  const lines = [headline, `  ${parsed.message}`];
  if (parsed.hint) {
    lines.push(`Hint: ${parsed.hint}`);
  }
  return lines.join("\n");
}

/**
 * Convenience: parse and format in one shot. Returns null when the input is
 * not a recognisable envelope (caller should fall back to the raw text).
 *
 * @param {unknown} input
 * @returns {string | null}
 */
export function formatCodexErrorFrom(input) {
  return formatCodexError(parseCodexErrorEnvelope(input));
}
