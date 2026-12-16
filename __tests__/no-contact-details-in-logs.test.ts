/** @jest-environment node */
// Server logs are read in terminals, support tools and AI sessions. A console call must not put an
// email address, phone number or person's name into its message; log an id or a count instead.
// `log-redaction.ts` removes emails and phones at run time. It cannot recognise a name inside a
// sentence, so for names this check is the protection.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "__tests__" || e.name === "node_modules" ? [] : files(join(d, e.name)))
    : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(d, e.name)] : []);
// `${x.email}`, `${phone}`, `${a?.phone_e164}`, but not `${emailPromises.length}`.
const NAME = "(?:full|first|last|agent|client|contact|buyer|seller|owner|recipient|customer|lead|broker|display|legal|signer|caller)_?[nN]ame";
const LEAK = new RegExp(String.raw`console\.(?:log|warn|error|info|debug)\(\s*\x60[^\x60]*\$\{(?:[\w$]+(?:\[[^\]]*\])?\??\.)*(?:email|phone|phone_e164|phoneNumber|${NAME})\b(?!\.length)[^}]*\}`, "g");

it("recognises a leak and ignores a count", () => {
  expect("console.log(`to ${agent.email}`)".match(LEAK)).toHaveLength(1);
  expect("console.error(`to ${list[i]?.email}:`, e)".match(LEAK)).toHaveLength(1);
  expect("console.log(`for ${agentName}: ok`)".match(LEAK)).toHaveLength(1);
  expect("console.log(`for ${p.first_name || \"\"}`)".match(LEAK)).toHaveLength(1);
  expect("console.log(`sent ${emailPromises.length}`)".match(LEAK)).toBeNull();
});
it("no console message carries an email address, phone number or name", () => {
  expect(["app", "lib", "src", "components"].filter((d) => existsSync(d)).flatMap(files).flatMap((f) => (readFileSync(f, "utf8").match(LEAK) ?? []).map((m) => `${f}: ${m.slice(0, 90)}`))).toEqual([]);
}, 60_000);
