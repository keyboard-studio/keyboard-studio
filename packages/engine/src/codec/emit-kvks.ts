/**
 * .kvks (Keyman Visual Keyboard) XML emitter.
 *
 * Inverts `parse-kvks.ts`: renders a KvksIR back to .kvks XML text.
 *
 * Fidelity guarantee: `emitKvks(parseKvks(x)) === x` for every file Keyman
 * Developer wrote (checked against the whole keyboards corpus). The IR carries
 * what a plain structural read would lose: BOM, line ending, `<encoding>`
 * attributes, bitmap keys, per-key padding, non-canonical whitespace, key order.
 * Round-trip in the other direction: parseKvks(emitKvks(ir)) deep-equals ir
 * (modulo nodeIds, which are re-minted on parse).
 *
 * A KvksIR built from scratch (none of the fidelity fields set) emits
 * Developer style except the line ending: LF (the long-standing default;
 * set lineEnding "crlf" for Developer's CRLF), no BOM, two-space indent, a `<flags/>`
 * element even when empty, `<encoding name="unicode" ...>`, and a `chars`
 * attribute only on keys whose `chars` is set.
 *
 * XML shape (from TIKE's VisualKeyboardSaverXML.pas and real .kvks files):
 *   <?xml version="1.0" encoding="utf-8"?>
 *   <visualkeyboard>
 *     <header>
 *       <version>10.0</version>
 *       <kbdname>...</kbdname>
 *       <flags>
 *         <key102/>
 *         <displayunderlying/>
 *         <useunderlying/>
 *         <usealtgr/>
 *       </flags>
 *     </header>
 *     <encoding name="unicode" fontname="..." fontsize="-12">
 *       <layer shift="">
 *         <key vkey="K_A">a</key>
 *       </layer>
 *     </encoding>
 *   </visualkeyboard>
 */

import type { KvksIR } from "@keyboard-studio/contracts";

/** Escape element text the way Developer does: only `&`, `<`, `>`. */
function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Escape an attribute value (double-quoted). */
function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, "&quot;");
}

function attrs(pairs: ReadonlyArray<readonly [string, string]> | undefined): string {
  if (!pairs) return "";
  return pairs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join("");
}

/**
 * Render a KvksIR to .kvks XML text.
 *
 * @param ir  The parsed visual keyboard to serialize.
 */
export function emitKvks(ir: KvksIR): string {
  const tr = ir.trivia;
  const eol = tr?.lineEnding === "crlf" ? "\r\n" : "\n";
  const at = (depth: number): string => eol + "  ".repeat(depth);

  let out = tr?.bom ? "﻿" : "";
  out += '<?xml version="1.0" encoding="utf-8"?>' + eol + "<visualkeyboard>";
  out += at(1) + "<header>";

  if (ir.kvksVersion !== undefined) out += at(2) + `<version>${escapeText(ir.kvksVersion)}</version>`;
  if (ir.kbdname !== undefined) out += at(2) + `<kbdname>${escapeText(ir.kbdname)}</kbdname>`;

  const flags: string[] = [];
  if (ir.key102) flags.push("key102");
  if (ir.displayUnderlying) flags.push("displayunderlying");
  if (ir.useUnderlying) flags.push("useunderlying");
  if (ir.usealtgr) flags.push("usealtgr");
  if (flags.length > 0) {
    out += at(2) + "<flags>";
    for (const f of flags) out += at(3) + `<${f}/>`;
    out += at(2) + "</flags>";
  } else if (!tr?.noFlagsElement) {
    out += at(2) + "<flags/>";
  }

  out += (tr?.headerCloseWs ?? at(1)) + "</header>";

  const encoding = (
    name: string,
    fontFamily: string | undefined,
    fontSize: string | undefined,
    extraAttrs: Array<[string, string]> | undefined,
    layers: KvksIR["layers"],
  ): string => {
    const fontAttr = fontFamily ? ` fontname="${escapeAttr(fontFamily)}"` : "";
    const sizeAttr = fontSize !== undefined ? ` fontsize="${escapeAttr(fontSize)}"` : "";
    let s = at(1) + `<encoding name="${escapeAttr(name)}"${fontAttr}${sizeAttr}${attrs(extraAttrs)}>`;
    for (const layer of layers) {
      s += (layer.trivia?.leadingWs ?? at(2)) + `<layer shift="${escapeAttr(layer.shift)}"${attrs(layer.trivia?.extraAttrs)}>`;
      // A key with no recorded whitespace (hand-built, or added to the layer)
      // takes the layer's own convention: the indent the siblings use.
      const sibling = layer.keys.find((k) => k.trivia?.leadingWs !== undefined)?.trivia?.leadingWs;
      const keyLead = sibling === undefined ? at(3) : eol + sibling.slice(sibling.lastIndexOf("\n") + 1);
      for (const key of layer.keys) {
        const kt = key.trivia;
        s += kt?.leadingWs ?? keyLead;
        const head = `<key vkey="${escapeAttr(key.vkey)}"` +
          (key.chars !== undefined ? ` chars="${escapeAttr(key.chars)}"` : "") +
          attrs(kt?.extraAttrs);
        if (kt?.selfClosing && key.label === "" && key.bitmap === undefined && !kt.labelPrefix) {
          s += head + "/>";
        } else if (key.bitmap !== undefined) {
          s += head + ">" + (kt?.labelPrefix ?? at(4)) + `<bitmap>${key.bitmap}</bitmap>` +
            (kt?.labelSuffix ?? at(3)) + "</key>";
        } else {
          s += head + ">" + (kt?.labelPrefix ?? "") + escapeText(key.label) +
            (kt?.labelSuffix ?? "") + "</key>";
        }
      }
      s += at(2) + "</layer>";
    }
    return s + at(1) + "</encoding>";
  };

  if (!tr?.noEncoding || ir.layers.length > 0) {
    out += encoding(ir.encodingName ?? "unicode", ir.fontFamily, ir.fontSize, tr?.encodingExtraAttrs, ir.layers);
  }
  for (const e of ir.extraEncodings ?? []) {
    out += encoding(e.name, e.fontFamily, e.fontSize, e.extraAttrs, e.layers);
  }

  out += eol + "</visualkeyboard>";
  if (!tr?.noFinalNewline) out += eol;
  return out;
}
