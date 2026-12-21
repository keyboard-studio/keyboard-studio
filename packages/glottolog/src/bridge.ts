import type { StartKeyboard } from "@keyboard-studio/contracts";
import { byIso639p3 } from "./catalog.js";
import { relatedIsoCodes } from "./index.js";
import { capResults } from "./relatedness.js";
import type { Iso639P3, KeyboardStartCandidate, Script } from "./types.js";

export type { KeyboardStartCandidate };

export interface BridgeTarget {
  bcp47: string;
}

export interface ResolvedLanguage {
  iso639p3?: Iso639P3;
  script?: Script;
}

export interface BridgeDeps {
  /** Called with the target's tag and with every tag in `languagesById`. */
  resolveLanguage(bcp47: string): ResolvedLanguage | null;
  /** Keyboard id to the BCP47 tags it declares. */
  languagesById: Readonly<Record<string, readonly string[]>>;
  /** Supplies the script-fallback tier; without it that tier is empty. */
  scriptFallback?(target: {
    script: string;
    bcp47?: string;
  }): ReadonlyArray<{ keyboardId: string }>;
  /** Fills `base` of each candidate. */
  getStart?(keyboardId: string): StartKeyboard | undefined;
}

export interface BridgeOptions {
  /** Opt-in cap on the number of results; default: no cap (spec 036 D9). */
  maxResults?: number;
}

type Tier = KeyboardStartCandidate["tier"];
type Relative = NonNullable<KeyboardStartCandidate["closestRelative"]>;

const TIER_RANK: Record<Tier, number> = {
  direct: 0,
  genealogical: 1,
  "script-fallback": 2,
};

const byLocale = (a: string, b: string) => a.localeCompare(b);

/**
 * One candidate per keyboard, direct before genealogical (nearest relative
 * first) before script-fallback, ties by keyboard id. Only tags that resolve
 * to the target's script count, and a target without a script yields [].
 */
export function findKeyboardStartCandidates(
  target: BridgeTarget,
  deps: BridgeDeps,
  opts: BridgeOptions = {},
): KeyboardStartCandidate[] {
  const resolved = deps.resolveLanguage(target.bcp47);
  if (!resolved?.script) return [];
  const script = resolved.script;
  const targetIso = resolved.iso639p3;

  // rank: position of the ISO code in closest-first order.
  const related = new Map<Iso639P3, { rank: number; relative: Relative }>();
  let own: Relative | null = null;
  if (targetIso !== undefined) {
    for (const { languoid, pathLength } of relatedIsoCodes(targetIso)) {
      const iso = languoid.iso639p3;
      if (iso !== undefined && iso !== targetIso && !related.has(iso))
        related.set(iso, {
          rank: related.size,
          relative: {
            iso639p3: iso,
            glottocode: languoid.glottocode,
            distance: pathLength,
          },
        });
    }
    own = {
      iso639p3: targetIso,
      glottocode: byIso639p3(targetIso)[0]?.glottocode ?? "",
      distance: 0,
    };
  }

  const found = new Map<string, KeyboardStartCandidate>();
  const add = (
    keyboardId: string,
    tier: Tier,
    closestRelative: Relative | null,
    others: Relative[] = [],
  ) => {
    const base = deps.getStart?.(keyboardId);
    found.set(keyboardId, {
      keyboardId,
      tier,
      script,
      closestRelative: closestRelative && { ...closestRelative },
      alsoSupports: others.map((r) => r.iso639p3).sort(byLocale),
      ...(base !== undefined ? { base } : {}),
    });
  };

  for (const keyboardId of Object.keys(deps.languagesById).sort(byLocale)) {
    let direct = false;
    const links = new Set<{ rank: number; relative: Relative }>();
    for (const tag of deps.languagesById[keyboardId] ?? []) {
      const lang = deps.resolveLanguage(tag);
      if (lang?.script !== script || lang.iso639p3 === undefined) continue;
      const link = related.get(lang.iso639p3);
      if (lang.iso639p3 === targetIso) direct = true;
      else if (link) links.add(link);
    }
    const ranked = [...links]
      .sort((a, b) => a.rank - b.rank)
      .map((link) => link.relative);
    if (direct) add(keyboardId, "direct", own, ranked);
    else if (ranked[0])
      add(keyboardId, "genealogical", ranked[0], ranked.slice(1));
  }

  if (deps.scriptFallback)
    for (const { keyboardId } of deps.scriptFallback({
      script,
      bcp47: target.bcp47,
    }))
      if (!found.has(keyboardId)) add(keyboardId, "script-fallback", null);

  return capResults(
    [...found.values()].sort(
      (a, b) =>
        TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
        (a.closestRelative?.distance ?? 0) -
          (b.closestRelative?.distance ?? 0) ||
        byLocale(a.keyboardId, b.keyboardId),
    ),
    opts.maxResults,
  );
}
