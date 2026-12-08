// CapsHandlingRenderer — the `caps-handling` module's renderer (spec 112).
//
// A radio group on the layout screen: cased keys / explicit rules / none. The
// derived key set is shown, never stored: "also covers" lists the keys beyond
// the layout family's floor that the store will declare, and conflicts name
// keys left out because a plane types a different, non-case pair (research
// R1). A caseless alphabet is not asked: nothing renders and the step is
// recorded as not asked.
//
// CapsHandlingView is the pure presentation (props in, onChange out);
// CapsHandlingRenderer binds it to the stores the way the other hosted
// renderers do.

import { useEffect, useMemo, type ComponentType } from "react";
import { useLingui } from "@lingui/react/macro";
import type { KeyboardIR } from "@keyboard-studio/contracts";
import type { CapsHandlingValue, DecisionRendererProps } from "../../decisions/decisionTypes.ts";
import { RadioGroup, type RadioOption } from "../../ui/RadioGroup.tsx";
import { TEXT_DIM, TEXT_MAIN, FONT } from "../surveyStyles.ts";
import { useWorkingCopyStore } from "../../stores/workingCopyStore.ts";
import { useDecisionStore } from "../../stores/decisionStore.ts";
import { useSurveyAnswerStore } from "../../stores/surveyAnswerStore.ts";
import { deriveSurveyContext } from "../../decisions/identitySelectors.ts";
import { useOpenUndoStore } from "../../stores/openUndoStore.ts";
import { isLiveOpen } from "../../lib/openMode.ts";
import { deriveCasedKeys, capsFloorFor } from "../../lib/casedKeysDerivation.ts";
import {
  alphabetOf,
  capsModesOffered,
  hasCapsRules,
  isCasedAlphabet,
  isMnemonicLayout,
} from "./capsLogic.ts";

/** The status slot the caseless pass is recorded under (the step is a section of the layout screen). */
export const CAPS_STATUS_STEP_ID = "caps";
export const CAPS_REASON_CASELESS = { code: "caps-caseless" } as const;
export const CAPS_REASON_MNEMONIC = { code: "caps-mnemonic" } as const;

export interface CapsHandlingViewProps {
  value: CapsHandlingValue | undefined;
  onChange: (value: CapsHandlingValue) => void;
  /** The working copy; null before instantiation. */
  ir: KeyboardIR | null;
  /** The confirmed alphabet's characters. */
  alphabet: readonly string[];
  bcp47?: string;
  /** The layout family's floor for the derived set. */
  floor: readonly string[];
  /** True while the shown value is the studio's default, not an author answer. */
  isDefault?: boolean;
  /** Open only: an earlier answer wrote rules this session and the shown answer is `explicit-rules`. */
  keptWrittenRules?: boolean;
}

const KEYS_STYLE = { fontFamily: "monospace", color: TEXT_MAIN } as const;
const NOTE_STYLE = { fontSize: 12, color: TEXT_DIM, margin: "4px 0 0 24px", fontFamily: FONT } as const;

export function CapsHandlingView({
  value,
  onChange,
  ir,
  alphabet,
  bcp47,
  floor,
  isDefault = false,
  keptWrittenRules = false,
}: CapsHandlingViewProps) {
  const { t } = useLingui();
  const set = useMemo(
    () => (ir === null ? null : deriveCasedKeys(ir, { ...(bcp47 !== undefined ? { bcp47 } : {}), floor })),
    [ir, bcp47, floor],
  );
  if (!isCasedAlphabet(alphabet, bcp47)) return null;

  // Mnemonic layouts cannot declare &CasedKeys: the mode is not offered.
  // With no CAPS rules to keep and no standing answer there is nothing to
  // ask (the renderer records the pass as not asked). A standing cased-keys
  // answer is never deleted or overwritten — it is shown retained beside a
  // conflict notice and the remaining modes are re-proposed.
  const mnemonic = isMnemonicLayout(ir);
  const conflict = mnemonic && value?.mode === "cased-keys";
  if (mnemonic && value === undefined && (ir === null || !hasCapsRules(ir))) return null;

  const modes = capsModesOffered(ir);
  const labels: Record<CapsHandlingValue["mode"], { label: string; note: string }> = {
    "cased-keys": {
      label:
        isDefault
          ? t({ id: "survey.caps.mode.casedKeys.default", message: "Cased keys (default)" })
          : t({ id: "survey.caps.mode.casedKeys", message: "Cased keys" }),
      note: t({
        id: "survey.caps.mode.casedKeys.note",
        message: "Caps Lock upper-cases every key that has a lowercase and uppercase pair. Recommended.",
      }),
    },
    "explicit-rules": {
      label: t({ id: "survey.caps.mode.explicit", message: "Explicit rules" }),
      note: t({
        id: "survey.caps.mode.explicit.note",
        message: "Keep the Caps Lock rules the copied keyboard already has. New keys follow Shift only.",
      }),
    },
    none: {
      label: t({ id: "survey.caps.mode.none", message: "No Caps Lock handling" }),
      // On a mnemonic layout Caps Lock is not inert: the host layout
      // upper-cases the character each key sends before Keyman sees it.
      note: mnemonic
        ? t({
            id: "survey.caps.mode.none.note.mnemonic",
            message:
              "No Caps Lock rules are added. Caps Lock still upper-cases the character the host layout sends for each key.",
          })
        : t({
            id: "survey.caps.mode.none.note",
            message: "Caps Lock does nothing on this keyboard.",
          }),
    },
  };
  const options: RadioOption[] = [
    // The retained answer, shown but not selectable, while it conflicts.
    ...(conflict ? [{ value: "cased-keys", ...labels["cased-keys"], disabled: true }] : []),
    ...modes.map((m) => ({ value: m, ...labels[m] })),
  ];
  const extra = set?.extra ?? [];
  const conflicts = set?.conflicts ?? [];

  return (
    <section aria-labelledby="caps-handling-heading" data-testid="caps-handling">
      <h3 id="caps-handling-heading" style={{ fontSize: 15, color: TEXT_MAIN, fontFamily: FONT }}>
        {t({ id: "survey.caps.heading", message: "Caps Lock" })}
      </h3>
      <RadioGroup
        name="caps-handling"
        value={value?.mode ?? null}
        options={options}
        ariaLabelledby="caps-handling-heading"
        onChange={(m) => onChange({ mode: m as CapsHandlingValue["mode"] })}
      />
      {conflict && (
        <p role="status" data-testid="caps-mnemonic-conflict" style={NOTE_STYLE}>
          {t({
            id: "survey.caps.mnemonic.conflict",
            message:
              "This answer cannot be applied: cased keys are not supported with mnemonic layouts. It is kept as recorded — pick another option to change it.",
          })}
        </p>
      )}
      {mnemonic && !conflict && (
        <p data-testid="caps-mnemonic-note" style={NOTE_STYLE}>
          {t({
            id: "survey.caps.mnemonic.note",
            message:
              "Cased keys are not supported with mnemonic layouts, so that option is not offered.",
          })}
        </p>
      )}
      {/* Always mounted so a screen reader announces the text when it appears. */}
      <p role="status" data-testid="caps-kept-rules" style={keptWrittenRules ? NOTE_STYLE : undefined}>
        {keptWrittenRules
          ? t({
              id: "survey.caps.keptWrittenRules",
              message: "The rules already written stay in the keyboard. Use Undo to take them out.",
            })
          : ""}
      </p>
      {!mnemonic && (value === undefined || value.mode === "cased-keys") && extra.length > 0 && (
        <p data-testid="caps-also-covers" style={NOTE_STYLE}>
          {t({ id: "survey.caps.alsoCovers", message: "Also covers these keys:" })}{" "}
          <span style={KEYS_STYLE}>{extra.join(", ")}</span>
        </p>
      )}
      {!mnemonic && (value === undefined || value.mode === "cased-keys") && conflicts.length > 0 && (
        <p data-testid="caps-conflicts" style={NOTE_STYLE}>
          {t({
            id: "survey.caps.conflicts",
            message: "Left out, because another layer types a different character there:",
          })}{" "}
          <span style={KEYS_STYLE}>{conflicts.map((c) => c.vkey).join(", ")}</span>
        </p>
      )}
    </section>
  );
}

export const CapsHandlingRenderer: ComponentType<DecisionRendererProps<CapsHandlingValue>> = ({
  value,
  onChange,
  provenance,
}: DecisionRendererProps<CapsHandlingValue>) => {
  const ir = useWorkingCopyStore((s) => s.ir);
  const inventory = useDecisionStore((s) => s.decisions["character-inventory"]?.value);
  const bcp47 = useDecisionStore((s) => deriveSurveyContext(s.decisions).bcp47_tag);
  const alphabet = useMemo(() => alphabetOf(inventory), [inventory]);
  const floor = useMemo(() => (ir === null ? [] : capsFloorFor(ir)), [ir]);
  const cased = isCasedAlphabet(alphabet, bcp47);
  // Open: the earlier answer is already in the files (written when answered).
  const startKeyboardId = useWorkingCopyStore((s) => s.startKeyboard?.id);
  const liveOpen = useWorkingCopyStore((s) => isLiveOpen(s));
  const undoRecords = useOpenUndoStore((s) => s.records);
  const keptWrittenRules =
    liveOpen &&
    value?.mode === "explicit-rules" &&
    undoRecords.some((r) => r.labelKey === "caps" && r.keyboardId === startKeyboardId);

  // A caseless alphabet is not asked (FR-004): the pass is recorded once, so
  // a later alphabet that gains case reads as a shape change, not silence.
  // A mnemonic layout with no CAPS rules to keep and no standing answer is
  // likewise not asked: cased keys cannot be offered there, and no other
  // mode may be decided silently. A standing answer is never overwritten —
  // the view re-proposes beside it instead.
  const mnemonicNotAsked =
    cased &&
    value === undefined &&
    isMnemonicLayout(ir) &&
    (ir === null || !hasCapsRules(ir));
  useEffect(() => {
    if (inventory === undefined) return;
    if (!cased) {
      useSurveyAnswerStore.getState().setStatus(CAPS_STATUS_STEP_ID, {
        kind: "not-asked",
        reason: CAPS_REASON_CASELESS,
        evidenceKey: `caseless|${alphabet.join("")}`,
      });
    } else if (mnemonicNotAsked) {
      useSurveyAnswerStore.getState().setStatus(CAPS_STATUS_STEP_ID, {
        kind: "not-asked",
        reason: CAPS_REASON_MNEMONIC,
        evidenceKey: `mnemonic|${alphabet.join("")}`,
      });
    }
  }, [cased, inventory, alphabet, mnemonicNotAsked]);

  return (
    <CapsHandlingView
      value={value}
      onChange={onChange}
      ir={ir}
      alphabet={alphabet}
      {...(bcp47 !== undefined ? { bcp47 } : {})}
      floor={floor}
      isDefault={provenance === "default"}
      keptWrittenRules={keptWrittenRules}
    />
  );
};
