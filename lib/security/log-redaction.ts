// ============================================================================
// Automatic log redaction
// ============================================================================
// Server logs are read in terminals, support tools and AI sessions. Every
// console call in this app passes through here first, so a person's name, email,
// phone, address, government id or credential is removed even when the code that
// logged it forgot to. Installed once at start-up by `instrumentation.ts`.
//
// Text can be recognised by shape (emails, phones, tokens) but a NAME inside a
// sentence cannot. Names are removed by field name in objects and JSON, and the
// guard test stops them from being written into messages. Log an id instead.
//
// No imports: it must load in both the Node and the edge runtime. Vault
// carries the same file; change both.
// ============================================================================
const HIDDEN = "[redacted]";
const PERSON = "(?:full|first|last|middle|maiden|display|legal|preferred|given|family|nick|agent|client|contact|buyer|seller|owner|recipient|customer|lead|broker|tenant|landlord|signer|caller|sender|user|profile|prospect|borrower|member|employee|applicant)";
// Compared after lower-casing and dropping _ and -. Keys ending in id, count, type or status are never hidden.
const KEY = new RegExp([
  `^${PERSON}+names?$`,
  "(?:^|e)mail(?:address|addr|s)?$|email(?:to|from)?$", "(?:phone|mobile|cell|fax)(?:number|numbers|e164|s)?\\d*$", "^e164$",
  "(?:^|street|mailing|home|property|billing|shipping|full)address(?:line)?\\d*$|^street$",
  "^(?:ssn|itin|ein|taxid|socialsecurity(?:number)?|dob|dateofbirth|birthdate|birthday|passport|driverslicense|licensenumber)$",
  "(?:account|routing|card)number$",
  "password|passphrase|secret|apikey|accesskey|privatekey|servicerole|authorization|cookie|signature$|jwt|(?:^|access|refresh|id|session|auth|setup|bearer|hashed|api|csrf)token(?:hash)?$|^otp$",
].join("|"));
const norm = (k: string) => k.toLowerCase().replace(/[_\-\s.]/g, "");
export const isPrivateKey = (k: string) => KEY.test(norm(k));

const EMAIL = /[A-Z0-9._%+'-]+(?:@|%40)[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/gi;
const PHONE = /(?<![\w.-])(?:\+?1[-. ]?)?(?:\([2-9]\d{2}\) ?|[2-9]\d{2}[-. ]?)[2-9]\d{2}[-. ]?\d{4}(?![\w-]|\.\d)/g;
const INTL = /(?<![\w+])\+[1-9]\d{7,14}(?!\w)/g;
const SSN = /(?<![\w-])\d{3}-\d{2}-\d{4}(?![\w-])/g;
const JWT = /\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g;
const CREDENTIAL = /\b(?:Bearer\s+[\w.~+/-]{12,}=*|(?:sk|pk|rk|re|whsec|sbp|sb_secret|ghp|gho|xox[abp])[_-][\w-]{12,})/g;
const PARAM = /([?&](?:token_hash|token|access_token|refresh_token|code|key|signature|sig|password|email|phone|name)=)[^&\s"'#]+/gi;
const JSON_FIELD = /("([\w-]{2,40})"\s*:\s*)"(?:[^"\\]|\\.)*"/g;
// Postgres repeats the row in its errors: `Key (email)=(a@b.c) already exists`, `Failing row contains (…)`.
const PG_KEY = /(Key \([^)]*\)=)\(.*?\)(?= (?:already|is not|conflicts|is still)|$)/gm;
const PG_ROW = /(Failing row contains )\([\s\S]*\)/g;

export function redactText(s: string): string {
  return s
    .replace(PG_ROW, `$1(${HIDDEN})`).replace(PG_KEY, `$1(${HIDDEN})`)
    .replace(JSON_FIELD, (all, head: string, key: string) => (isPrivateKey(key) ? `${head}"${HIDDEN}"` : all))
    .replace(PARAM, `$1${HIDDEN}`).replace(JWT, HIDDEN).replace(CREDENTIAL, HIDDEN)
    .replace(EMAIL, "[email]").replace(SSN, HIDDEN).replace(PHONE, "[phone]").replace(INTL, "[phone]");
}

export function redact(value: unknown, depth = 0, seen: WeakMap<object, unknown> = new WeakMap()): unknown {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  if (value instanceof Date) return value;
  if (value instanceof URL) return redactText(value.href);
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return `[${value.byteLength} bytes]`;
  if (depth > 6) return "[nested]";
  const walk = (v: unknown) => redact(v, depth + 1, seen);

  if (value instanceof Error) {
    const out = new Error(redactText(value.message));
    seen.set(value, out);
    out.name = value.name;
    out.stack = value.stack && redactText(value.stack);
    copyFields(value, out as unknown as Record<string, unknown>, walk);
    if (value.cause !== undefined) out.cause = walk(value.cause);
    return out;
  }
  if (Array.isArray(value) || value instanceof Set) {
    const out: unknown[] = [];
    seen.set(value, out);
    for (const v of value) out.push(walk(v));
    return out;
  }
  const out: Record<string, unknown> = {};
  seen.set(value, out);
  const pairs = value instanceof Map || (typeof Headers !== "undefined" && value instanceof Headers);
  copyFields(pairs ? Object.fromEntries(value as unknown as Iterable<[string, unknown]>) : value, out, walk);
  return out;
}

function copyFields(from: object, to: Record<string, unknown>, walk: (v: unknown) => unknown) {
  const keys = Object.keys(from);
  // A bare `name` may be a file or a step. Next to contact details it is a person.
  const person = keys.some((k) => /mail|phone|mobile/.test(norm(k)));
  for (const k of keys) {
    const v = (from as Record<string, unknown>)[k];
    const hide = isPrivateKey(k) || (person && norm(k) === "name");
    to[k] = hide && v !== null && v !== undefined && typeof v !== "boolean" ? HIDDEN : walk(v);
  }
}

const INSTALLED = Symbol.for("hartfelt.log-redaction");
const LEVELS = ["log", "info", "warn", "error", "debug", "trace"] as const;

/** Route every console call through `redact`. Safe to call more than once. */
export function installLogRedaction(target: Console = console): void {
  const t = target as Console & { [INSTALLED]?: true };
  if (t[INSTALLED]) return;
  for (const level of LEVELS) {
    const original = target[level].bind(target);
    target[level] = (...args: unknown[]) => {
      let safe: unknown[];
      // Never let logging break a request, and never fall back to the unfiltered text.
      try { safe = args.map((a) => redact(a)); } catch { safe = ["[log withheld: redaction failed]"]; }
      original(...safe);
    };
  }
  t[INSTALLED] = true;
}
