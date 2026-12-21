// Check 7.27 — KM_LINT_DEPRECATED_HEADER_OR_UNUSED_STORE. (a) Bare
// headers must be store(&...) (kmc KM0209D); &ETHNOLOGUECODE/&LANGUAGE/
// &WINDOWSLANGUAGES must go (KM020A5) — #4161/#4160/#4151. (b) Unused
// non-system stores are dead weight (#4163); text fallback covers
// references the IR left in raw fragments.

import {
  ruleConditions,
  ruleExtraKeystrokeElements,
  ruleKeystrokeLoose,
  rulePreContext,
  type KeyboardIR,
} from "@keyboard-studio/contracts";
import { checkPassed, failOne, kmnPath, type CheckResult } from "./_shared.js";

// Bare headers (help.keyman.com); `begin`/`store(` excluded.
const BARE_HEADER = /^\s*(BITMAPS?|COPYRIGHT|HOTKEY|LANGUAGE|LAYOUT|MESSAGE|NAME|VERSION)\b/i;
const BEGIN_LINE = /^\s*begin\b/i;
const STORE_LINE = /^\s*store\s*\(/i;
const DEPRECATED_SYS_STORE = /store\s*\(\s*&(ETHNOLOGUECODE|LANGUAGE|WINDOWSLANGUAGES)\s*\)/i;

// Strip trailing `c` comment (standalone token, outside strings).
function stripComment(line: string): string {
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote !== null) {
      if (ch === quote && line[i + 1] !== quote) quote = null;
      else if (ch === quote) i += 1;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (
      (ch === "c" || ch === "C") &&
      (i === 0 || /\s/.test(line[i - 1]!)) &&
      (i + 1 >= line.length || /\s/.test(line[i + 1]!))
    )
      return line.slice(0, i);
  }
  return line;
}

function deprecatedHeaders(kmnText: string): string[] {
  const hits: string[] = [];
  for (const raw of kmnText.split(/\r?\n/)) {
    const line = stripComment(raw);
    if (BEGIN_LINE.test(line)) break;
    const store = STORE_LINE.test(line);
    const m = line.match(store ? DEPRECATED_SYS_STORE : BARE_HEADER);
    if (m)
      hits.push(store ? `deprecated system store &${m[1]!.toUpperCase()}`
        : `deprecated header statement ${m[1]!.toUpperCase()}`);
  }
  return [...new Set(hits)];
}

function unusedStores(ir: KeyboardIR, kmnText: string | undefined): string[] {
  const referenced = new Set<string>();
  const note = (name: string) => referenced.add(name.replace(/^&/, "").toLowerCase());
  for (const group of ir.groups)
    for (const rule of group.rules) {
      const keystroke = ruleKeystrokeLoose(rule);
      const elements = [
        ...ruleConditions(rule),
        ...rulePreContext(rule, { usingKeys: true }),
        ...(keystroke !== undefined ? [keystroke] : []),
        ...ruleExtraKeystrokeElements(rule, { usingKeys: true }),
        ...rule.output,
      ];
      for (const el of elements) {
        if (el.kind === "if") note(el.store);
        // Covers set/save/reset/call as well as any/index/outs.
        else if ("storeRef" in el && typeof el.storeRef === "string") note(el.storeRef);
        // A set() value can expand another store with outs().
        if (el.kind === "set") for (const v of el.value) if (v.kind === "outs") note(v.storeRef);
      }
    }
  // A store body that expands another store with outs() uses it.
  for (const store of ir.stores)
    for (const item of store.items) if (item.kind === "outs") note(item.storeRef);

  const unused: string[] = [];
  for (const store of ir.stores) {
    if (store.isSystem || referenced.has(store.name.replace(/^&/, "").toLowerCase())) continue;
    // Text fallback: a reference inside a raw fragment still counts as a
    // use — the name as a word outside its own declaration line.
    if (kmnText !== undefined) {
      const escaped = store.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const body = kmnText.replace(new RegExp(`^\\s*store\\s*\\(\\s*${escaped}\\s*\\)`, "im"), "");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(body)) continue;
    }
    unused.push(store.name);
  }
  return unused;
}

// 7.27 — aggregated finding; a half is skipped when its input is absent.
export function checkDeprecatedHeaders(
  kmnText: string | undefined,
  ir: KeyboardIR | undefined,
  keyboardId: string,
): CheckResult {
  const problems: string[] = [];
  const checked: string[] = [];
  if (kmnText !== undefined) {
    problems.push(...deprecatedHeaders(kmnText));
    checked.push("header statements");
  }
  if (ir !== undefined) {
    problems.push(...unusedStores(ir, kmnText).map((s) => `unused store ${s}`));
    checked.push("store references");
  }
  if (problems.length > 0)
    return failOne({ code: "KM_LINT_DEPRECATED_HEADER_OR_UNUSED_STORE",
      file: kmnPath(keyboardId),
      message: `Deprecated or dead header/store constructs: ${[...new Set(problems)].join("; ")}.`,
      hint: "Rewrite bare headers as store(&...) system stores, drop " +
      "&ETHNOLOGUECODE/&LANGUAGE/&WINDOWSLANGUAGES, and delete stores no rule references.",
    });
  return checkPassed("KM_LINT_DEPRECATED_HEADER_OR_UNUSED_STORE", [
    `Checked ${checked.join(" and ") || "nothing (no inputs)"}: no deprecated headers or unused stores.`,
  ]);
}
