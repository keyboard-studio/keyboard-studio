// AttachmentStation — S1 of the marks series (spec 071, FR-006/007/008/009).
//
// One row per mark, asking which of the confirmed base letters may carry it:
// attested bases come PRE-CHECKED, plausible bases (mark-class heuristics)
// come proposed-but-unchecked, everything else unchecked — and unchecked MEANS
// blocked on the finished keyboard, stated in the row's help text (FR-007).
// A mark with exactly one attested base and no plausible additions renders as
// an already-confirmed summary the designer can open and edit (FR-008).
// Case pairs are derived from the alphabet's case data, never asked (FR-009).
// Each row also has a "space" box, unticked by default: ticked, the mark may
// follow a space too (spec 106 FR-013) — and a "start of line" box, unticked
// by default: ticked, the mark may appear with no letter before it (issue
// #2374). Unticked, the mark is blocked at line start (types nothing there).

import { Trans, useLingui } from "@lingui/react/macro";
import { plural } from "@lingui/core/macro";
import type { AttachmentProposal } from "@keyboard-studio/engine";
import { toUPlusNotation } from "@keyboard-studio/contracts";
import { prefixCombiningMark } from "../../lib/keyDisplayLabels.ts";
import { ATTACHMENT_SPACE, ATTACHMENT_START_OF_LINE } from "./marksViews.ts";
import {
  ACCENT,
  BORDER,
  TEXT_DIM,
  TEXT_MAIN,
  mutedParaFlush,
  sectionHeading,
} from "../surveyStyles.ts";

export interface AttachmentStationProps {
  proposals: AttachmentProposal[];
  /** Confirmed base letters, in inventory order. */
  bases: string[];
  /** Current designer state: checked = the base may carry the mark. */
  checked: Record<string, Record<string, boolean>>;
  onToggle: (mark: string, base: string, next: boolean) => void;
  /** Count of derived capital/lowercase pairs (FR-009) — display-only. */
  casePairCount: number;
}

function markLabel(mark: string): string {
  return `${prefixCombiningMark(mark, true)} (${toUPlusNotation(mark)})`;
}

function AttachmentRow({
  proposal,
  bases,
  checked,
  onToggle,
}: {
  proposal: AttachmentProposal;
  bases: string[];
  checked: Record<string, boolean>;
  onToggle: (base: string, next: boolean) => void;
}) {
  const { t } = useLingui();
  // Derive from the checked map's own keys, not the (folded) display `bases`
  // list: a mark attested only on an uppercase base is still confirmed on that
  // base even though the base is folded out of the displayed lowercase choices
  // (spec 049). Filtering the display list would render a blank "confirmed on"
  // summary for such a mark. The worklist is unaffected either way.
  // The two symbolic column keys (space, start of line) are not bases and
  // must not leak into the FR-008 "confirmed on" summary — load-bearing.
  const checkedBases = Object.keys(checked).filter(
    (b) => b !== ATTACHMENT_SPACE && b !== ATTACHMENT_START_OF_LINE && checked[b] === true,
  );
  const spaceChecked = checked[ATTACHMENT_SPACE] === true;
  const startOfLineChecked = checked[ATTACHMENT_START_OF_LINE] === true;
  const body = (
    <>
      <p style={{ ...mutedParaFlush, margin: "6px 0" }}>
        <Trans id="survey.marks.attachment.rowHelpText">
          Tick every letter this mark can sit on. Letters left unticked will not
          take this mark on your finished keyboard.
        </Trans>
      </p>
      <div
        role="group"
        aria-label={t({
          id: "survey.marks.attachment.rowGroupAriaLabel",
          message: `Letters that can carry ${{ mark: markLabel(proposal.mark) }}`,
        })}
        style={{ display: "flex", flexWrap: "wrap", gap: 10 }}
      >
        {bases.map((base) => {
          const state = proposal.states[base] ?? "blocked";
          const isChecked = checked[base] === true;
          return (
            <label
              key={base}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 8px",
                border: `1px solid ${state === "plausible" && !isChecked ? ACCENT : BORDER}`,
                borderStyle: state === "plausible" && !isChecked ? "dashed" : "solid",
                borderRadius: 6,
                fontSize: 14,
                color: TEXT_MAIN,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={isChecked}
                onChange={(e) => onToggle(base, e.target.checked)}
                aria-label={t({
                  id: "survey.marks.attachment.checkboxAriaLabel",
                  message: `${{ base }} can carry ${{ mark: markLabel(proposal.mark) }}`,
                })}
              />
              <span>{(base + proposal.mark).normalize("NFC")}</span>
              {state === "plausible" && !isChecked && (
                <span style={{ fontSize: 10, color: ACCENT }}>
                  <Trans id="survey.marks.attachment.suggestedTag">suggested</Trans>
                </span>
              )}
            </label>
          );
        })}
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 8px",
            border: `1px solid ${BORDER}`,
            borderRadius: 6,
            fontSize: 14,
            color: TEXT_MAIN,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={spaceChecked}
            onChange={(e) => onToggle(ATTACHMENT_SPACE, e.target.checked)}
            aria-label={t({
              id: "survey.marks.attachment.spaceAriaLabel",
              message: `${{ mark: markLabel(proposal.mark) }} can follow a space`,
            })}
          />
          <span>
            <Trans id="survey.marks.attachment.spaceLabel">after a space</Trans>
          </span>
        </label>
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 8px",
            border: `1px solid ${BORDER}`,
            borderRadius: 6,
            fontSize: 14,
            color: TEXT_MAIN,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={startOfLineChecked}
            onChange={(e) => onToggle(ATTACHMENT_START_OF_LINE, e.target.checked)}
            aria-label={t({
              id: "survey.marks.attachment.startOfLineAriaLabel",
              message: `${{ mark: markLabel(proposal.mark) }} can appear at the start of a line`,
            })}
          />
          <span>
            <Trans id="survey.marks.attachment.startOfLineLabel">at the start of a line</Trans>
          </span>
        </label>
      </div>
      <p style={{ ...mutedParaFlush, margin: "6px 0", fontSize: 12 }}>
        <Trans id="survey.marks.attachment.startOfLineHelp">
          Leave “at the start of a line” unticked and this mark is blocked with
          no letter before it — at the start of a line it types nothing.
        </Trans>
      </p>
    </>
  );

  if (proposal.autoConfirmed) {
    // FR-008: already-confirmed summary — no action required, still editable.
    return (
      <details data-testid={`attachment-row-${toUPlusNotation(proposal.mark)}`}>
        <summary style={{ fontSize: 14, color: TEXT_MAIN, cursor: "pointer" }}>
          {markLabel(proposal.mark)}{" "}
          <Trans id="survey.marks.attachment.confirmedOnPrefix">— confirmed on</Trans>{" "}
          <strong>{checkedBases.map((b) => (b + proposal.mark).normalize("NFC")).join(", ")}</strong>{" "}
          <span style={{ color: TEXT_DIM, fontSize: 12 }}>
            <Trans id="survey.marks.attachment.openToEdit">(open to edit)</Trans>
          </span>
        </summary>
        {body}
      </details>
    );
  }

  return (
    <div data-testid={`attachment-row-${toUPlusNotation(proposal.mark)}`}>
      <p style={{ margin: "0 0 2px 0", fontSize: 14, fontWeight: 600, color: TEXT_MAIN }}>
        {markLabel(proposal.mark)}
      </p>
      {body}
    </div>
  );
}

export function AttachmentStation({
  proposals,
  bases,
  checked,
  onToggle,
  casePairCount,
}: AttachmentStationProps) {
  const { t } = useLingui();
  return (
    <section
      data-testid="marks-attachment"
      aria-label={t({
        id: "survey.marks.attachment.sectionAriaLabel",
        message: "Which letters carry each mark",
      })}
    >
      <h3 style={sectionHeading}>
        <Trans id="survey.marks.attachment.heading">Which letters take each mark?</Trans>
      </h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {proposals.map((proposal) => (
          <AttachmentRow
            key={proposal.mark}
            proposal={proposal}
            bases={bases}
            checked={checked[proposal.mark] ?? {}}
            onToggle={(base, next) => onToggle(proposal.mark, base, next)}
          />
        ))}
      </div>
      {casePairCount > 0 && (
        <p style={{ ...mutedParaFlush, marginTop: 12, fontSize: 12 }}>
          {t({
            id: "survey.marks.attachment.casePairsNote",
            message: plural(casePairCount, {
              one: "Capital letters follow automatically — # capital/lowercase pair in your alphabet carry the same marks.",
              other: "Capital letters follow automatically — # capital/lowercase pairs in your alphabet carry the same marks.",
            }),
          })}
        </p>
      )}
    </section>
  );
}
