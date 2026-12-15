/**
 * .kvks (Keyman Visual Keyboard) XML parser.
 *
 * The package has no XML parser dependency, so we use a minimal hand-rolled
 * tag tokenizer. It is limited to the KVKS schema subset Keyman Developer
 * writes. Everything the emitter needs to reproduce the file byte for byte
 * (BOM, line endings, encoding attributes, bitmaps, odd whitespace, unknown
 * attributes) is kept on the IR; see `emit-kvks.ts`.
 *
 * Not preserved: XML comments (their text survives only when they sit between
 * keys/layers, as part of the recorded whitespace), CDATA, processing
 * instructions other than the standard declaration, and unknown *elements*.
 *
 * Schema extract (from basic_kbdfr.kvks):
 *   <visualkeyboard>
 *     <header>
 *       <flags>
 *         <usealtgr/>           -- optional flag
 *       </flags>
 *     </header>
 *     <encoding name="unicode" ...>
 *       <layer shift="S">       -- shift state (empty string = unshifted)
 *         <key vkey="K_A">a</key>
 *       </layer>
 *     </encoding>
 *   </visualkeyboard>
 */

import type { KvksIR, IRNodeRef, KvksTrivia, KvksLayerTrivia, KvksKeyTrivia } from "@keyboard-studio/contracts";
import { NodeIdMinter } from "../shared/node-ids.js";

/** Unescape the five standard XML entities. */
export function unescapeXml(s: string): string {
  // One pass, so "&amp;lt;" decodes to "&lt;" (not "<").
  return s.replace(/&(amp|lt|gt|quot|apos);/g, (_m, name: string) =>
    name === "amp" ? "&" : name === "lt" ? "<" : name === "gt" ? ">" : name === "quot" ? '"' : "'",
  );
}

interface Tag {
  close: boolean;
  /** Lower-cased element name. */
  name: string;
  attrs: string;
  selfClose: boolean;
  /** Raw text between the previous tag and this one. */
  pre: string;
}

const TAG_RE = /<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
const ATTR_RE = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function tokenize(xml: string): { tags: Tag[]; tail: string } {
  const tags: Tag[] = [];
  let last = 0;
  TAG_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAG_RE.exec(xml)) !== null) {
    tags.push({
      close: m[1] === "/",
      name: (m[2] ?? "").toLowerCase(),
      attrs: m[3] ?? "",
      selfClose: m[4] === "/",
      pre: xml.slice(last, m.index),
    });
    last = m.index + m[0].length;
  }
  return { tags, tail: xml.slice(last) };
}

/** Attributes in source order, values unescaped. */
function readAttrs(raw: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(raw)) !== null) {
    out.push([m[1] ?? "", unescapeXml((m[2] ?? m[3]) ?? "")]);
  }
  return out;
}

/** Split attributes into the named (lower-cased) ones and the rest, order kept. */
function splitAttrs(
  raw: string,
  known: readonly string[],
): { known: Map<string, string>; extra: Array<[string, string]> } {
  const map = new Map<string, string>();
  const extra: Array<[string, string]> = [];
  for (const [k, v] of readAttrs(raw)) {
    const lk = k.toLowerCase();
    if (known.includes(lk) && !map.has(lk)) map.set(lk, v);
    else extra.push([k, v]);
  }
  return { known: map, extra };
}

function hasKeys(o: object): boolean {
  return Object.keys(o).length > 0;
}

type Layer = KvksIR["layers"][number];
type Key = Layer["keys"][number];
type ExtraEncoding = NonNullable<KvksIR["extraEncodings"]>[number];

/**
 * Parse a .kvks XML string and return a KvksIR.
 *
 * Reading loses nothing `emitKvks` needs: `emitKvks(parseKvks(x)) === x` for
 * every Developer-written file (see the corpus test).
 *
 * @param input  Contents of a .kvks file (a leading BOM is recorded, not kept in the text).
 */
export function parseKvks(input: string): KvksIR {
  const minter = new NodeIdMinter();

  const bom = input.charCodeAt(0) === 0xfeff;
  const xml = bom ? input.slice(1) : input;
  const eolMatch = /\r\n|\n/.exec(xml);
  const eol = eolMatch?.[0] === "\r\n" ? "\r\n" : "\n";
  const canon = (depth: number): string => eol + "  ".repeat(depth);

  const { tags, tail } = tokenize(xml);

  const layers: KvksIR["layers"] = [];
  const nodeIds: Array<[string, IRNodeRef]> = [];

  let kvksVersion: string | undefined;
  let kbdname: string | undefined;
  let fontFamily: string | undefined;
  let usealtgr = false;
  let key102 = false;
  let displayUnderlying = false;
  let useUnderlying = false;
  let flagsSeen = false;
  let encodingSeen = false;
  let encodingName: string | undefined;
  let fontSize: string | undefined;
  let encodingExtra: Array<[string, string]> = [];
  let headerCloseWs: string | undefined;
  let curLayer: Layer | undefined;
  const extraEncodings: ExtraEncoding[] = [];
  let target: Layer[] = layers;
  let primary = true;

  for (let i = 0; i < tags.length; i++) {
    const t = tags[i];
    if (!t) continue;

    if (t.close) {
      if (t.name === "header" && t.pre !== canon(1)) headerCloseWs = t.pre;
      continue;
    }

    switch (t.name) {
      case "version":
      case "kbdname": {
        const next = tags[i + 1];
        if (next?.close && next.name === t.name) {
          const text = unescapeXml(next.pre.trim());
          if (t.name === "version") kvksVersion = text;
          else kbdname = text;
        }
        break;
      }
      case "flags":
        flagsSeen = true;
        break;
      case "usealtgr":
        usealtgr = true;
        break;
      case "key102":
        key102 = true;
        break;
      case "displayunderlying":
        displayUnderlying = true;
        break;
      case "useunderlying":
        useUnderlying = true;
        break;
      case "encoding": {
        const a = splitAttrs(t.attrs, ["name", "fontname", "fontsize"]);
        if (!encodingSeen) {
          encodingSeen = true;
          encodingName = a.known.get("name");
          fontFamily = a.known.get("fontname")?.trim();
          fontSize = a.known.get("fontsize");
          encodingExtra = a.extra;
        } else {
          const extra: ExtraEncoding = { name: a.known.get("name") ?? "unicode", layers: [] };
          const fn = a.known.get("fontname")?.trim();
          if (fn) extra.fontFamily = fn;
          const fs = a.known.get("fontsize");
          if (fs !== undefined) extra.fontSize = fs;
          if (a.extra.length > 0) extra.extraAttrs = a.extra;
          extraEncodings.push(extra);
          target = extra.layers;
          primary = false;
        }
        curLayer = undefined;
        break;
      }
      case "layer": {
        const a = splitAttrs(t.attrs, ["shift"]);
        curLayer = { shift: a.known.get("shift") ?? "", keys: [] };
        const lt: KvksLayerTrivia = {};
        if (t.pre !== canon(2)) lt.leadingWs = t.pre;
        if (a.extra.length > 0) lt.extraAttrs = a.extra;
        if (hasKeys(lt)) curLayer.trivia = lt;
        target.push(curLayer);
        break;
      }
      case "key": {
        if (!curLayer) break;
        const a = splitAttrs(t.attrs, ["vkey", "chars"]);
        const vkey = a.known.get("vkey") ?? "";
        const chars = a.known.get("chars");

        let text = "";
        let bitmap: string | undefined;
        let prefix: string | undefined;
        let suffix: string | undefined;
        let end = i;
        if (!t.selfClose) {
          const n1 = tags[i + 1];
          const n2 = tags[i + 2];
          const n3 = tags[i + 3];
          if (n1?.close && n1.name === "key") {
            text = n1.pre;
            end = i + 1;
          } else if (
            n1 && !n1.close && n1.name === "bitmap" &&
            n2?.close && n2.name === "bitmap" &&
            n3?.close && n3.name === "key"
          ) {
            prefix = n1.pre;
            bitmap = n2.pre;
            suffix = n3.pre;
            end = i + 3;
          }
        }
        i = end;
        if (!vkey) break;

        const key: Key = { vkey, label: "" };
        if (bitmap === undefined) {
          const trimmed = text.trim();
          key.label = unescapeXml(trimmed);
          if (trimmed === "") {
            if (text !== "") prefix = text;
          } else {
            const lead = text.length - text.trimStart().length;
            if (lead > 0) prefix = text.slice(0, lead);
            const trailAt = text.trimEnd().length;
            if (trailAt < text.length) suffix = text.slice(trailAt);
          }
        } else {
          key.bitmap = bitmap;
        }
        if (chars !== undefined) key.chars = chars;
        const kt: KvksKeyTrivia = {};
        if (prefix) kt.labelPrefix = prefix;
        if (suffix) kt.labelSuffix = suffix;
        if (t.selfClose) kt.selfClosing = true;
        if (t.pre !== canon(3)) kt.leadingWs = t.pre;
        if (a.extra.length > 0) kt.extraAttrs = a.extra;
        if (hasKeys(kt)) key.trivia = kt;

        curLayer.keys.push(key);
        if (primary) {
          nodeIds.push([`${curLayer.shift}:${vkey}`, { kind: "kvksKey", nodeId: minter.mint("kvksKey") }]);
        }
        break;
      }
      default:
        break;
    }
  }

  const result: KvksIR = { layers, usealtgr, nodeIds };
  // Present-but-empty (`<kbdname></kbdname>`) is kept as "" so it is written back.
  if (kvksVersion !== undefined) result.kvksVersion = kvksVersion;
  if (kbdname !== undefined) result.kbdname = kbdname;
  if (extraEncodings.length > 0) result.extraEncodings = extraEncodings;
  if (fontFamily) result.fontFamily = fontFamily;
  if (key102) result.key102 = true;
  if (displayUnderlying) result.displayUnderlying = true;
  if (useUnderlying) result.useUnderlying = true;
  // LF and name="unicode" are the emitter's defaults, so they stay implicit:
  // a KvksIR built from scratch then round-trips through parse unchanged.
  if (encodingName !== undefined && encodingName !== "unicode") result.encodingName = encodingName;
  if (fontSize !== undefined) result.fontSize = fontSize;
  const trivia: KvksTrivia = {};
  if (bom) trivia.bom = true;
  if (eolMatch && eol === "\r\n") trivia.lineEnding = "crlf";
  if (tail === "") trivia.noFinalNewline = true;
  if (!encodingSeen) trivia.noEncoding = true;
  if (encodingExtra.length > 0) trivia.encodingExtraAttrs = encodingExtra;
  if (!flagsSeen) trivia.noFlagsElement = true;
  if (headerCloseWs !== undefined) trivia.headerCloseWs = headerCloseWs;
  if (hasKeys(trivia)) result.trivia = trivia;
  return result;
}

