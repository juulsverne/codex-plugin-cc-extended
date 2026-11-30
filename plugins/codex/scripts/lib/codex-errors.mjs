const HINT_PATTERNS = [
  {
    test: (text) => /requires a newer version of Codex/i.test(text),
    label: "stale-cli",
    hint: [
      "Your installed Codex CLI is older than the model your config requests.",
      "Try one of:",
      "  npm install -g @openai/codex@latest    # upgrade the released CLI",
      "  npm install -g @openai/codex@alpha     # opt into the pre-release CLI",
      "  edit ~/.codex/config.toml              # remove or change the pinned `model`"
    ].join("\n")
  },
  {
    test: (text) => /not supported when using Codex with a ChatGPT account/i.test(text),
    label: "auth-method-mismatch",
    hint: [
      "The requested model requires API-key auth, but Codex is signed in via ChatGPT.",
      "Try one of:",
      "  codex login --with-api-key             # switch to API-key auth",
      "  pass --model <chatgpt-supported>       # override per command",
      "  edit ~/.codex/config.toml              # change the pinned `model`"
    ].join("\n")
  },
  {
    test: (text) => /context_length_exceeded|exceeds the context window/i.test(text),
    label: "context-window",
    hint: [
      "Codex hit the model's context window. Either narrow the task or use a model with a larger window."
    ].join("\n")
  }
];

function tryParseJson(value) {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function readEnvelopeFields(envelope) {
  if (!envelope || typeof envelope !== "object") {
    return null;
  }

  const inner = envelope.error && typeof envelope.error === "object" ? envelope.error : envelope;
  const message = typeof inner.message === "string" ? inner.message.trim() : "";
  if (!message) {
    return null;
  }

  const status =
    typeof envelope.status === "number"
      ? envelope.status
      : typeof inner.status === "number"
        ? inner.status
        : null;
  const type = typeof inner.type === "string" ? inner.type : null;
  const code = typeof inner.code === "string" ? inner.code : null;
  return { message, status, type, code };
}

function findHint(message) {
  for (const candidate of HINT_PATTERNS) {
    if (candidate.test(message)) {
      return { hint: candidate.hint, hintLabel: candidate.label };
    }
  }
  return { hint: null, hintLabel: null };
}

export function parseCodexErrorEnvelope(value) {
  if (value == null) {
    return null;
  }

  let candidate = value;
  let raw = "";

  if (typeof value === "string") {
    raw = value.trim();
    if (!raw) {
      return null;
    }
    candidate = tryParseJson(raw);
    if (candidate == null) {
      return null;
    }
  } else if (typeof value === "object") {
    raw = (() => {
      try {
        return JSON.stringify(value);
      } catch {
        return "";
      }
    })();
  }

  const fields = readEnvelopeFields(candidate);
  if (!fields) {
    return null;
  }

  return {
    raw,
    ...fields,
    ...findHint(fields.message)
  };
}

export function tryParseEmbeddedCodexError(value) {
  const direct = parseCodexErrorEnvelope(value);
  if (direct) {
    return direct;
  }

  if (typeof value !== "string") {
    return null;
  }

  const match = value.match(/\{[\s\S]*\}/);
  if (!match) {
    return null;
  }
  return parseCodexErrorEnvelope(match[0]);
}

export function formatCodexErrorBlock(parsed) {
  if (!parsed) {
    return "";
  }

  const headlineParts = ["Codex error"];
  if (parsed.status != null) {
    headlineParts.push(`(${parsed.status})`);
  }
  if (parsed.type) {
    headlineParts.push(`[${parsed.type}]`);
  }

  const lines = [headlineParts.join(" ") + ":", `  ${parsed.message}`];
  if (parsed.hint) {
    lines.push("", parsed.hint);
  }
  return lines.join("\n");
}

export function isCodexErrorString(value) {
  return parseCodexErrorEnvelope(value) != null;
}
