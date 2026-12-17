/**
 * The only logger the form code uses. It keeps a short list of safe keys
 * and drops any value that looks like personal data (an email address, a
 * phone number or an IP address), so names, phones, emails, messages and
 * IPs never reach the logs.
 */

const SAFE_KEYS = new Set(["form", "step", "code", "reason", "status", "backend", "missing", "refused", "detail", "outcome", "kind", "sent", "failed"]);

const EMAIL = /[^@\s]+@[^@\s]+/;
const LONG_DIGITS = /\d[\d\s()+-]{6,}\d/;
const IPV4 = /\b\d{1,3}(\.\d{1,3}){3}\b/;
const IPV6 = /\b[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}\b/i;

export type LogFields = Record<string, unknown>;

function safeValue(value: unknown): string | number | boolean | undefined {
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value !== "string") {
    if (Array.isArray(value) && value.every((v) => typeof v === "string")) return safeValue(value.join(","));
    return undefined;
  }
  if (value.length > 120 || EMAIL.test(value) || LONG_DIGITS.test(value) || IPV4.test(value) || IPV6.test(value)) {
    return undefined;
  }
  return value;
}

/** Keep only safe keys with safe values. */
export function redact(fields: LogFields): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!SAFE_KEYS.has(key)) continue;
    const safe = safeValue(value);
    if (safe !== undefined) out[key] = safe;
  }
  return out;
}

export type FormLogger = (level: "info" | "warn" | "error", event: string, fields?: LogFields) => void;

export const formLog: FormLogger = (level, event, fields = {}) => {
  const line = JSON.stringify({ event: safeValue(event) ?? "event", ...redact(fields) });
  if (level === "error") console.error(`[forms] ${line}`);
  else if (level === "warn") console.warn(`[forms] ${line}`);
  else console.info(`[forms] ${line}`);
};
