import {
  inferStructuredLanguage,
  extractUnifiedDiffPayload,
  renderHighlightedCodeBlock,
} from "@/components/hermes/chat/highlight";

export type TranslateFn = (key: string, named?: Record<string, unknown>) => string;

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const TOOL_PAYLOAD_DISPLAY_LIMIT = 1000;
const JSON_STRING_DISPLAY_LIMIT = 200;
const JSON_MAX_DEPTH = 6;
const JSON_MAX_NODES = 1000;
const JSON_MAX_KEYS_PER_OBJECT = 50;
const JSON_MAX_ITEMS_PER_ARRAY = 50;
const JSON_TRUNCATED_KEY = "__truncated__";

export type ToolPayload = {
  full: string;
  display: string;
  language?: string;
};

function truncateLongString(value: string, marker: string): string {
  return value.length > JSON_STRING_DISPLAY_LIMIT
    ? value.slice(0, JSON_STRING_DISPLAY_LIMIT) + "\n" + marker
    : value;
}

function truncateJsonValue(value: unknown, marker: string): JsonValue {
  let nodeCount = 0;
  const seen = new WeakSet<object>();

  function stringifyLength(candidate: unknown): number {
    return JSON.stringify(candidate, null, 2).length;
  }

  function visit(current: unknown, depth: number): JsonValue {
    nodeCount += 1;
    if (nodeCount > JSON_MAX_NODES) {
      return marker;
    }

    if (typeof current === "string") return truncateLongString(current, marker);
    if (current === null || typeof current !== "object") {
      return (current ?? null) as JsonValue;
    }

    if (seen.has(current)) return `[Circular ${marker}]`;
    if (depth >= JSON_MAX_DEPTH) {
      return Array.isArray(current) ? `[Array ${marker}]` : `[Object ${marker}]`;
    }

    seen.add(current);

    if (Array.isArray(current)) {
      const result: JsonValue[] = [];
      const maxItems = Math.min(current.length, JSON_MAX_ITEMS_PER_ARRAY);
      for (let i = 0; i < maxItems; i += 1) {
        const remaining = current.length - i;
        result.push(visit(current[i], depth + 1));
        if (stringifyLength(result) > TOOL_PAYLOAD_DISPLAY_LIMIT) {
          result.pop();
          result.push(`${marker}: ${remaining} more items`);
          seen.delete(current);
          return result;
        }
      }
      if (current.length > maxItems) {
        result.push(`${marker}: ${current.length - maxItems} more items`);
      }
      seen.delete(current);
      return result;
    }

    const entries = Object.entries(current as Record<string, unknown>);
    const result: Record<string, JsonValue> = {};
    const maxKeys = Math.min(entries.length, JSON_MAX_KEYS_PER_OBJECT);
    for (let i = 0; i < maxKeys; i += 1) {
      const [key, val] = entries[i];
      const remaining = entries.length - i;
      result[key] = visit(val, depth + 1);
      if (stringifyLength(result) > TOOL_PAYLOAD_DISPLAY_LIMIT) {
        delete result[key];
        result[JSON_TRUNCATED_KEY] = `${marker}: ${remaining} more keys`;
        seen.delete(current);
        return result;
      }
    }
    if (entries.length > maxKeys) {
      result[JSON_TRUNCATED_KEY] = `${marker}: ${entries.length - maxKeys} more keys`;
    }
    seen.delete(current);
    return result;
  }

  const truncated = visit(value, 0);
  if (stringifyLength(truncated) <= TOOL_PAYLOAD_DISPLAY_LIMIT) return truncated;
  return { [JSON_TRUNCATED_KEY]: marker };
}

function normalizeToolPayload(raw: unknown): string {
  if (raw === null || raw === undefined || raw === "") return "";
  if (typeof raw === "string") return raw;
  try {
    const serialized = JSON.stringify(raw);
    if (serialized !== undefined) return serialized;
  } catch {
    // Fall through to String(raw) for non-serializable runtime payloads.
  }
  return String(raw);
}

export function formatToolPayload(raw?: unknown, extractDiff = false, t?: TranslateFn): ToolPayload {
  const truncatedMarker = t ? t("chat.truncated") : "…truncated";
  const text = normalizeToolPayload(raw);
  if (!text) {
    return { full: "", display: "" };
  }

  const shouldParseJson = typeof raw !== "string" || /^[\[{]/.test(text.trim());
  if (shouldParseJson) {
    try {
      const parsed = JSON.parse(text);
      const full = JSON.stringify(parsed, null, 2);
      const extractedDiff = extractDiff ? extractUnifiedDiffPayload(parsed) : null;
      if (extractedDiff) {
        return {
          full,
          display: extractedDiff,
          language: "diff",
        };
      }
      const display = full.length > TOOL_PAYLOAD_DISPLAY_LIMIT
        ? JSON.stringify(truncateJsonValue(parsed, truncatedMarker), null, 2)
        : full;
      return {
        full,
        display,
        language: "json",
      };
    } catch {
      // Fall through to text rendering for non-JSON strings.
    }
  }

  const language = inferStructuredLanguage(text);
  return {
    full: text,
    display:
      language === "diff" || text.length <= TOOL_PAYLOAD_DISPLAY_LIMIT
        ? text
        : text.slice(0, TOOL_PAYLOAD_DISPLAY_LIMIT) + "\n" + truncatedMarker,
    language,
  };
}

export function renderToolPayload(
  content: string,
  language?: string,
  options: {
    showCopyButton?: boolean;
    t?: TranslateFn;
  } = {},
): string {
  const t = options.t;
  return renderHighlightedCodeBlock(content, language, t ? t("common.copy") : "Copy", {
    maxHighlightLength: TOOL_PAYLOAD_DISPLAY_LIMIT,
    formatDiffFoldLabel: (hiddenCount: number) =>
      t ? t("chat.unchangedLines", { count: hiddenCount }) : `+${hiddenCount}`,
    showCopyButton: options.showCopyButton,
  });
}
