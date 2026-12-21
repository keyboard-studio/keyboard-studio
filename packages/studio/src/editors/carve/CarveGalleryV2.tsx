// CarveGalleryV2 — character-first carve gallery, rendered by carveAdapter.tsx.
// It replaced the former rule/node "Rail" view (v1), which has been removed.
//
// Shows every character the keyboard can type in one panel; the author
// discards CHARACTERS, not rules. Toggling a character resolves its
// contributors (irToCharacterView.ts, built on collectCharContributors) and
// cascades through the shared workingCopyStore actions
// (cascadeDelete/cascadeRestore) — no gallery-specific write path.

import { useState, useMemo, useCallback } from 'react';
import type { ReactNode, CSSProperties } from 'react';
import { Trans, Plural, useLingui } from "@lingui/react/macro";
import { msg } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import { useWorkingCopyStore } from '../../stores/workingCopyStore.ts';
import { useIsLiveOpen, useOpenRemovals, useRemovalActions } from './useRemovalActions.ts';
import { partitionRemovalKeys, suggestionFingerprintOf } from '../../survey/carve/carveValue.ts';
import {
  applyCarveSkip,
  applyCarveSuggestion,
  isMarkedCarveRow,
  isRowDiscarded,
  recommendedRowIds,
} from '../../survey/carve/carveContinue.ts';
import { resolveCarvedCombos } from '../../lib/carvedCombo.ts';
import { pairedCascadeChars } from '../../lib/carveCascadePreview.ts';
import { ReviewCarvedKeysDialog } from './ReviewCarvedKeys.tsx';
import { displayChar } from '../../lib/keyDisplayLabels.ts';
import { carveRecommendation } from '../../survey/carve/carveRecommendation.ts';
import type { RecommendedRemovalChar } from '../../lib/irToCarveNodes.ts';
import {
  irToCharacterView, groupCharacterCells, characterCellIds, characterCellIsToggleable,
  characterDisplayName, SOURCE_DETAIL_LABEL, classifyCharacterCategory,
} from '../../lib/irToCharacterView.ts';
import type { CharacterCell, CharacterGroup } from '../../lib/irToCharacterView.ts';
import { codepointLabel } from '../../survey/codepointLabel.ts';
import type { CharContributors } from '@keyboard-studio/engine';
import { KeySeq } from '../assignLoop/parts/KeySeq.tsx';
import { DiscardIcon, ChevronIcon } from '../assignLoop/parts/carveShared.tsx';
import { RemovedDropdown } from '../assignLoop/parts/StatusBar.tsx';
import type { RemovedItem } from '../assignLoop/parts/StatusBar.tsx';
import { useCarveNeededSet } from '../../hooks/useCarveNeededSet.ts';
import { useRemovalWarning } from '../../hooks/useRemovalWarning.ts';
import { RemovalWarningNotice } from '../../components/RemovalWarningNotice.tsx';
import { usePublishStepNav } from '../../hooks/usePublishStepNav.ts';
import { useIsNarrow } from '../../hooks/useViewport.ts';

interface CarveGalleryV2Props {
  onComplete: () => void;
  onBack?: (() => void) | undefined;
}

type GroupBy = 'category' | 'source';

/** Names the scrollable character-details region (see the aside below). */
const DETAILS_HEADING_ID = 'carve-details-heading';

const GROUP_HINTS: Record<string, MessageDescriptor> = {
  'basic-letter': msg({ id: "carve.gallery.groupHint.basicLetter", message: 'Plain A-Z letters, typed directly.' }),
  'special-letter': msg({ id: "carve.gallery.groupHint.specialLetter", message: 'Extra letters for this script, often reached via AltGr or a special layer.' }),
  'accented-letter': msg({ id: "carve.gallery.groupHint.accentedLetter", message: 'Letters built from a base letter plus a diacritic mark.' }),
  digit: msg({ id: "carve.gallery.groupHint.digit", message: 'Numbers and numerals.' }),
  'punctuation-symbol': msg({ id: "carve.gallery.groupHint.punctuationSymbol", message: 'Punctuation, currency, and other symbols.' }),
  'direct-key': msg({ id: "carve.gallery.groupHint.directKey", message: 'Typed with a single key press.' }),
  'deadkey-sequence': msg({ id: "carve.gallery.groupHint.deadkeySequence", message: 'Typed by pressing a dead key, then a base letter.' }),
  store: msg({ id: "carve.gallery.groupHint.store", message: 'Comes from a list of characters (called a store) rather than a single key.' }),
  'advanced-rule': msg({ id: "carve.gallery.groupHint.advancedRule", message: 'Produced by a complex rule that is kept exactly as written — the keystroke can\'t be shown.' }),
  // spec §8 / #1606. These characters ARE produced, and are still discardable
  // like any other rule-backed character — the set exists so they are not
  // filed under "typed with a single key press" when no hardware key types
  // them at all.
  'touch-only-key': msg({ id: "carve.gallery.groupHint.touchOnlyKey", message: 'Typed only from the on-screen touch keyboard — no hardware key produces it.' }),
};

// Decorative category-distinguishing dots — no --app-* semantic token exists
// for these hues (they aren't status colors); mapped to the nearest SIL brand
// tint (epic #533). Mirrors KindBadge.tsx's KIND_COLOR palette family.
const GROUP_DOT: Record<string, string> = {
  'basic-letter': 'var(--app-accent)',
  'special-letter': 'var(--app-warning)',
  'accented-letter': 'var(--sil-violet)',
  digit: 'var(--sil-light-blue)',
  'punctuation-symbol': 'var(--app-text-subtle)',
  'direct-key': 'var(--app-accent)',
  'deadkey-sequence': 'var(--sil-violet)',
  store: 'var(--app-warning)',
  'advanced-rule': 'var(--app-text-subtle)',
  'touch-only-key': 'var(--sil-light-blue)',
  'blocked-candidate': 'var(--app-text-subtle)',
};

// Code-point notation comes from the sanctioned `survey/codepointLabel.ts`
// helper rather than a local `codePointAt(0)` read: a base-plus-mark character
// that has no precomposed form stays multi-code-point through NFC, and naming
// only the first would label a blocked Devanagari consonant-plus-matra
// identically to the bare consonant. `.title` is the full space-separated
// stack; `base`/`extras` are the compact chip split.

// A block-candidate row (reason: 'blocked-combination') names a character
// that is, by definition, never actually produced — that's what "blocked"
// means — so it has no entry in cellsByCh (built from the IR's REAL
// producers, irToCharacterView.ts). Synthesizing a minimal cell from the
// row itself is what makes such a recommendation visible, hoverable, and
// actionable at all; `ch` is re-normalized to NFC here to match every other
// CharacterCell.ch producer's contract (irToCharacterView.ts), since a row's
// `ch` may still be in `carveNormalizationForm` (NFD on base-plus-mark
// keyboards).
function synthesizeFallbackCell(ch: string, contributors: CharContributors): CharacterCell {
  const normalized = ch.normalize('NFC');
  return {
    ch: normalized,
    keys: [],
    waysToType: [],
    category: classifyCharacterCategory(normalized),
    // Not 'advanced-rule'. This character is never produced at all, so
    // borrowing that source would tell the author "Produced by an advanced
    // rule kept verbatim" about a combination the keyboard specifically
    // blocks — a false statement on the one row this fallback exists to show.
    source: 'blocked-candidate',
    inAlpha: false,
    reco: true,
    contributors,
  };
}

/** True when every contributor id for this cell is currently deleted (or the cell has no toggleable ids at all — never "discarded", always kept). */
function isCellDiscarded(cell: CharacterCell, isItemDeleted: (id: string) => boolean): boolean {
  const ids = characterCellIds(cell);
  if (ids.length === 0) return false;
  return ids.every((id) => isItemDeleted(id));
}

// ---------------------------------------------------------------------------
// Suggested-to-discard groups (§7.2 handoff option 1b) — recommendedRemovalChars()
// rows rendered as the first group(s) of the gallery instead of a standing
// banner. A RecommendedRemovalChar row's `contributors` is ALREADY the
// case-group-merged set (see recommendedRemovalChars's doc — a folded
// case-pair row's contributors cascade BOTH members), which is why these
// cards toggle off `row.contributors` rather than the plain per-character
// CharacterCell.contributors a normal grid cell toggles off of — using the
// row keeps a paired proposal ("c"/"C") a single atomic discard/restore
// action, matching the recommender's own semantics.
// ---------------------------------------------------------------------------

// recommendedRowIds / isRowDiscarded live in survey/carve/carveContinue.ts
// (the marked-until-Continue rule the headless author shares).

// Spec 106 FR-042: 'marked' — a suggested discard not yet applied (Continue
// applies it, one click keeps it); 'suggested-discard' — a suggested discard
// Continue applied, not the author's own (one click keeps it).
type CellFlag = 'discarded' | 'marked' | 'suggested-discard' | 'suggested' | 'yours' | null;

interface CharacterCellButtonProps {
  cell: CharacterCell;
  discarded: boolean;
  isSelected: boolean;
  flag: CellFlag;
  onSelect: () => void;
  onToggle: () => void;
}

/**
 * THE single character-cell renderer (#1399 report / this task's handoff) —
 * shared by the normal grouped grid AND the suggested-to-discard groups
 * above it, so a character never looks different depending on which group
 * it's drawn from. Discard state is communicated with opacity ALONE, never
 * opacity plus a text recolor (see this task's styling constraints).
 *
 * Deliberately glyph + codepoint only — no keystroke sequence. That lives in
 * the details rail ("How it's typed") for the hovered/selected cell; drawing
 * it under every glyph duplicated the rail and, because sequences differ in
 * length, gave the grid ragged, uneven cells.
 */
function CharacterCellButton({ cell, discarded, isSelected, flag, onSelect, onToggle }: CharacterCellButtonProps) {
  const { t } = useLingui();
  const suggestedDiscard = t({ id: "carve.cell.suggestedDiscard", message: "discarded, suggested — click to keep" });
  const markedDiscard = t({ id: "carve.cell.markedDiscard", message: "marked to discard when you continue — click to keep" });
  const discardedLabel = t({ id: "carve.detailsCard.carvedBadge", message: "discarded" });
  return (
    <button
      type="button"
      onMouseEnter={onSelect}
      onFocus={onSelect}
      onClick={onToggle}
      aria-pressed={discarded}
      aria-label={`${displayChar(cell.ch)} — ${codepointLabel(cell.ch).title}${
        flag === 'marked'
          ? `, ${markedDiscard}`
          : flag === 'suggested-discard' ? `, ${suggestedDiscard}` : discarded ? `, ${discardedLabel}` : ''
      }`}
      {...(flag === 'marked' ? { title: markedDiscard } : flag === 'suggested-discard' ? { title: suggestedDiscard } : {})}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
        padding: '10px 4px 8px', borderRadius: 8, cursor: 'pointer',
        background: isSelected ? 'var(--app-accent-subtle)' : (discarded ? 'var(--app-surface-2)' : 'var(--app-surface)'),
        border: `1px solid ${isSelected ? 'var(--app-accent)' : 'var(--app-border)'}`,
      }}
    >
      {/* Opacity moved OFF the button and onto the glyph alone (was on the
          whole button, epic #533 axe gate). Whole-button opacity blends BOTH
          the codepoint text and its own cell background toward the same page
          background, which converges them toward each other — the two
          similar near-white/near-navy tones lose their differentiation from
          one another regardless of the opacity value chosen, so no number
          fixes it (measured: text-vs-cell-background contrast stays ~2.1-2.7
          at every opacity from .55 to .7). The glyph is the one element where
          "fading toward invisible" is the correct signal; the codepoint is
          the one WCAG guidance elsewhere in this app (docs/accessibility.md)
          says must stay a legible, reliable identifier even when the glyph
          itself has no font coverage — it should never be the thing that
          fades. */}
      <span style={{ font: "400 22px/1 var(--app-font-glyph)", color: 'var(--app-text)', opacity: discarded ? 0.55 : 1 }}>
        {displayChar(cell.ch)}
      </span>
      {/* --app-text-muted, not --app-text-subtle. Subtle measures only 4.51:1
          on navy against this cell's OWN background (--app-surface) — passing
          by a margin too thin to trust — and drops further on the discarded
          cell's --app-surface-2. Muted clears 5.38-7.24:1 across every
          theme/background combination this cell can render. No opacity here:
          per the comment above, this text must stay legible in the discarded
          state, not fade with the glyph. */}
      {/* base + "[+marks]" rather than the full stack: a multi-code-point
          character would otherwise widen this 9.5px chip past its grid cell.
          The complete notation stays reachable on hover (title) and in the
          button's aria-label above. Mirrors PhaseB's CpLabel. */}
      <span
        style={{ fontSize: 9.5, fontFamily: 'var(--app-font-mono)', color: 'var(--app-text-muted)' }}
        title={codepointLabel(cell.ch).title}
      >
        {codepointLabel(cell.ch).base}
        {codepointLabel(cell.ch).extras !== '' && (
          <span style={{ color: 'var(--app-accent-text)', fontWeight: 700 }}>
            {`[+${codepointLabel(cell.ch).extras}]`}
          </span>
        )}
      </span>
      {/* No keystroke sequence here on purpose. The details rail already shows
          "How it's typed" for the hovered/selected cell, so repeating it under
          every glyph was redundant — and because sequences vary in length
          (one key vs. "acute then a"), it made the cells ragged and uneven.
          The codepoint above stays: it is fixed-width and identifies the
          character even when the glyph has no font coverage. */}
      {flag !== null && (
        <span style={{
          fontSize: 8.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase',
          // Semantic -text tokens, not raw brand ramp values. At 8.5px this is
          // normal-size text needing 4.5:1, and the raw values fail on light:
          //   --sil-green #509E2F on a white cell -> 3.35:1
          // The -text variants exist for exactly this (they resolve to the
          // -dark shade on light and the -60 tint on navy).
          // "discarded" uses --app-text-muted, not --app-text-subtle: subtle
          // measures only 3.88:1 on navy against this cell's --app-surface-2
          // background (this label only ever renders on an already-discarded,
          // surface-2 cell) — a real failure, not a thin-margin pass. Muted
          // clears every theme/background combination this cell can render.
          color:
            flag === 'discarded' || flag === 'suggested-discard' || flag === 'marked'
              ? 'var(--app-text-muted)'
              : flag === 'suggested'
                ? 'var(--app-warning-text)'
                : 'var(--app-success-text)',
        }}>
          {flag === 'suggested-discard'
            ? t({ id: "carve.cell.flag.suggestedDiscard", message: "suggested" })
            : flag === 'marked'
              ? t({ id: "carve.cell.flag.marked", message: "marked" })
              : flag}
        </span>
      )}
    </button>
  );
}

interface RecommendedGroupCardProps {
  testId: string;
  toggleAllTestId: string;
  regionAriaLabel: string;
  topBorderColor: string;
  chipBackground: string;
  chipColor: string;
  heading: ReactNode;
  body: ReactNode;
  rows: RecommendedRemovalChar[];
  cellsByCh: ReadonlyMap<string, CharacterCell>;
  isItemDeleted: (id: string) => boolean;
  /** True for a row the gallery's suggested default discarded (spec 106 FR-042). */
  isDerivedRow?: (row: RecommendedRemovalChar) => boolean;
  /** True for a row marked for discard, applied on Continue (spec 106 FR-042). */
  isMarkedRow?: (row: RecommendedRemovalChar) => boolean;
  onToggleRow: (row: RecommendedRemovalChar) => void;
  onBulkToggle: (discard: boolean) => void;
  discardAllLabel: (count: number) => string;
  restoreAllLabel: string;
  selectedCh: string | undefined;
  onSelectCh: (ch: string) => void;
  /** Renders a leading disclosure control (chevron) wrapping heading+chip+count as one toggle button — used by the secondary (optional Latin) card only. */
  collapsible?: { open: boolean; onToggleOpen: () => void } | undefined;
  /**
   * Renders the header bulk-toggle button as a red destructive action while it
   * still reads "Discard all N" — used by the primary "Suggested to discard"
   * card only (the secondary, optional "Latin alphabet" card keeps the neutral
   * treatment: removing Latin is not the destructive default the way the
   * suggested-discard set is). Once everything is discarded and the button
   * flips to "Restore all", that state is NEVER red — restoring is not a
   * destructive action — and falls back to the same neutral surface treatment
   * regardless of this flag.
   */
  destructiveBulkButton?: boolean;
}

/**
 * One "first group of the gallery" card (design handoff option 1b) — pinned
 * above the normal grouped grid, rendering the SAME CharacterCellButton the
 * grid below uses. Two instances mount side by side in the tree (never
 * merged into one): the primary "Suggested to discard" group, and the
 * secondary, optional "Latin alphabet (optional)" group for
 * `reason: 'cross-script-latin'` rows (post-#526 split, inherited from the v1
 * gallery's removal banner, this card's predecessor).
 */
function RecommendedGroupCard({
  testId, toggleAllTestId, regionAriaLabel, topBorderColor, chipBackground, chipColor, heading, body,
  rows, cellsByCh, isItemDeleted, isDerivedRow, isMarkedRow, onToggleRow, onBulkToggle, discardAllLabel, restoreAllLabel,
  selectedCh, onSelectCh, collapsible, destructiveBulkButton,
}: RecommendedGroupCardProps) {
  if (rows.length === 0) return null;
  const allDiscarded = rows.every((r) => isRowDiscarded(r, isItemDeleted) || isMarkedRow?.(r) === true);
  const bulkLabel = allDiscarded ? restoreAllLabel : discardAllLabel(rows.length);
  const showBody = collapsible === undefined || collapsible.open;
  // Red destructive fill only while offering to DISCARD (never while offering
  // to RESTORE — restoring is not a destructive action, so it always gets the
  // neutral surface treatment below, regardless of destructiveBulkButton).
  const bulkButtonStyle = destructiveBulkButton === true && !allDiscarded
    ? {
        font: '600 12.5px var(--app-font)', cursor: 'pointer',
        // NOT --app-text-on-accent: that token flips per theme to pair with
        // --app-accent (dark text on navy's light-blue accent, white text on
        // light's dark-blue accent) — --sil-red-dark is a fixed dark red in
        // BOTH themes (brand.css has no navy override for it), so pairing it
        // with the flipping token gives navy theme dark-on-dark (#18243f on
        // #a6121f, 2:1) while looking fine in light theme, which is exactly
        // how this shipped unnoticed. White is correct against this fixed
        // dark fill in either theme.
        color: 'var(--sil-white)', background: 'var(--sil-red-dark)',
        border: 'none', borderRadius: 8, padding: '9px 16px',
      }
    : destructiveBulkButton === true
      ? {
          font: '600 12.5px var(--app-font)', cursor: 'pointer',
          color: 'var(--app-text-muted)', background: 'var(--app-surface-2)',
          border: 'none', borderRadius: 8, padding: '9px 16px',
        }
      : {
          font: '600 12.5px var(--app-font)', cursor: 'pointer',
          color: 'var(--app-accent-text)', background: 'transparent',
          border: '1px solid var(--app-border-strong)', borderRadius: 8, padding: '6px 12px',
        };

  const chip = (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
        background: chipBackground, color: chipColor,
      }}
    >
      <DiscardIcon size={14} />
    </span>
  );

  const headingRow = collapsible === undefined
    ? (
      <>
        {chip}
        <span style={{ font: '600 14px var(--app-font)', color: 'var(--app-text)' }}>{heading}</span>
        <span style={{ fontSize: 12, color: 'var(--app-text-subtle)' }}>({rows.length})</span>
      </>
    )
    : (
      <button
        type="button"
        onClick={collapsible.onToggleOpen}
        aria-expanded={collapsible.open}
        aria-controls={`${testId}-body`}
        style={{
          flex: 1, display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left',
          font: '600 14px var(--app-font)', color: 'var(--app-text)',
          background: 'transparent', border: 'none', cursor: 'pointer', padding: 0,
        }}
      >
        <span style={{ display: 'inline-flex', flexShrink: 0 }}><ChevronIcon open={collapsible.open} size={13} /></span>
        {chip}
        <span>{heading}</span>
        <span style={{ fontSize: 12, color: 'var(--app-text-subtle)', fontWeight: 600 }}>({rows.length})</span>
      </button>
    );

  return (
    <div
      data-testid={testId}
      role="region"
      aria-label={regionAriaLabel}
      style={{
        border: '1px solid var(--app-border)',
        borderTop: `3px solid ${topBorderColor}`,
        background: 'var(--app-surface)',
        borderRadius: 12,
        padding: '14px 16px',
        marginBottom: 26,
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {headingRow}
        <span style={{ flex: 1 }} />
        <button
          type="button"
          data-testid={toggleAllTestId}
          onClick={() => onBulkToggle(!allDiscarded)}
          style={bulkButtonStyle}
        >
          {bulkLabel}
        </button>
      </div>

      {showBody && (
        <>
          <p style={{ margin: '10px 0 12px', fontSize: 12.5, color: 'var(--app-text-muted)', maxWidth: 640, lineHeight: 1.5 }}>
            {body}
          </p>
          <div id={`${testId}-body`} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))', gap: 8 }}>
            {rows.map((row) => {
              // cellsByCh is pre-augmented (see its useMemo below) with a
              // synthesizeFallbackCell entry for every recommended row absent
              // from the IR's real producers, so this get() always resolves —
              // the ?? fallback here is belt-and-suspenders, not the fix.
              const cell = cellsByCh.get(row.ch.normalize('NFC')) ?? synthesizeFallbackCell(row.ch, row.contributors);
              const discarded = isRowDiscarded(row, isItemDeleted);
              const marked = !discarded && isMarkedRow?.(row) === true;
              return (
                <div key={row.ch} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <CharacterCellButton
                    cell={cell}
                    discarded={discarded || marked}
                    isSelected={selectedCh === cell.ch}
                    flag={marked ? 'marked' : discarded ? (isDerivedRow?.(row) === true ? 'suggested-discard' : 'discarded') : 'suggested'}
                    onSelect={() => onSelectCh(cell.ch)}
                    onToggle={() => onToggleRow(row)}
                  />
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * "How it's typed" block for a character cell — shared by the desktop
 * details rail and the narrow-viewport details card (mobile adaptation
 * Phase 3). Extracted verbatim from the rail's former inline IIFE so
 * both surfaces render identical content: the hover-driven detail text now
 * lives here, reachable by tap on narrow. `showLabel` lets the card's own
 * disclosure button carry the label instead of rendering it twice.
 */
function HowItsTyped({ cell, showLabel = true }: { cell: CharacterCell; showLabel?: boolean }) {
// TOTAL FLOOR: a producer is renderable
// only when it has faithful STEPS or a resolvable
// TRIGGER-KEY FLOOR (CharProducer.triggerFloor, computed
// by charProducers). A producer with neither is dropped
// entirely — the two former placeholder phrases ("Not
// tied to a single key" / "Not shown — context-dependent")
// have NO render path anywhere below.
const ways = cell.waysToType.filter((w) => w.steps.length > 0 || w.triggerFloor !== undefined);
const label = showLabel ? (
  <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--app-text-subtle)', marginBottom: 6 }}>
    <Trans id="carve.detailsCard.howTyped">How it's typed</Trans>
  </div>
) : null;
const renderWay = (way: CharacterCell['waysToType'][number]) => (
  way.steps.length > 0
    ? <KeySeq keys={way.steps} joiner="then" />
    : <span style={{ fontSize: 12.5, color: 'var(--app-text-subtle)' }}><Trans id="carve.gallery.typedWith">Typed with {way.triggerFloor}</Trans></span>
);

if (ways.length === 0) {
  // No renderable producer at all. Three sources get their
  // own honest message (none a banned phrase); every
  // other zero-producer character shows no "way" line
  // whatsoever.
  //
  // touch-only-key reaches here for the same reason it
  // exists (spec §8): its only producer is a
  // T_xxxx-triggered rule, which charProducers drops
  // rather than leak a touch id as a desktop keystroke —
  // so ways is empty and, without this branch, the
  // character would render with no explanation of why no
  // keys are shown.
  if (cell.source === 'touch-only-key') {
    return (
      <>
        {label}
        <span style={{ fontSize: 12.5, color: 'var(--app-text-subtle)' }}>
          <Trans id="carve.gallery.howTyped.touchOnly">Only on the touch keyboard — no hardware key types it</Trans>
        </span>
      </>
    );
  }
  if (cell.source === 'blocked-candidate') {
    return (
      <>
        {label}
        <span style={{ fontSize: 12.5, color: 'var(--app-text-subtle)' }}>
          <Trans id="carve.gallery.howTyped.blocked">This keyboard blocks this combination — nothing types it</Trans>
        </span>
      </>
    );
  }
  if (cell.source !== 'advanced-rule') return null;
  return (
    <>
      {label}
      <span style={{ fontSize: 12.5, color: 'var(--app-text-subtle)' }}>
        <Trans id="carve.gallery.howTyped.advancedRule">Produced by a complex rule kept exactly as written — the keystroke can't be shown</Trans>
      </span>
    </>
  );
}

// Single-line (unchanged feel) unless there's more than one
// renderable producer OR the one producer carries a
// condition to explain — a plain unconditional
// single producer stays exactly as before, no "1 way"
// label clutter.
const showList = ways.length > 1 || (ways.length === 1 && ways[0]?.condition !== undefined);

if (!showList) {
  return (
    <>
      {label}
      {renderWay(ways[0]!)}
    </>
  );
}

return (
  <>
    <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--app-text-subtle)', marginBottom: 6 }}>
      <Trans id="carve.detailsCard.howTyped">How it's typed</Trans> ·{' '}
      <Trans id="carve.gallery.wayCount">
        <Plural value={ways.length} one="# way" other="# ways" />
      </Trans>
    </div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {ways.map((way, i) => (
        <div key={i} style={{ padding: '6px 8px', borderRadius: 7, background: 'var(--app-surface-2)', border: '1px solid var(--app-border)' }}>
          {renderWay(way)}
          {way.condition !== undefined && (
            <div style={{ fontSize: 11, color: 'var(--app-text-subtle)', marginTop: 4, fontStyle: 'italic' }}>
              {way.condition}
            </div>
          )}
        </div>
      ))}
    </div>
  </>
);
}

/**
 * Plain-language heads-up that discarding a character also discards the
 * characters paired with it (a store slot tied to a partner store by
 * position). Shown before the author discards, on both details surfaces.
 * Renders nothing when there is no cascade.
 */
function CascadeNotice({ ch, partners }: { ch: string; partners: readonly string[] }) {
  if (partners.length === 0) return null;
  const chosen = displayChar(ch);
  const alsoRemoved = partners.map(displayChar).join(' ');
  return (
    <p
      role="note"
      data-testid="carve-cascade-notice"
      style={{ margin: '0 0 10px', fontSize: 12, lineHeight: 1.5, color: 'var(--app-text)' }}
    >
      <Trans id="carve.details.pairedCascade">Discarding {chosen} also discards {alsoRemoved}. They are paired in a keyboard rule (for example, Backspace turns one back into the other), so they can only go together.</Trans>
    </p>
  );
}

/**
 * Narrow-viewport character-details card (mobile adaptation, Phase 3).
 * Replaces the 290px details rail under 479px: a collapsible card pinned
 * above the chip grid showing the selected character, Keep/Discard actions,
 * and an expandable "How it's typed" section — the hover-driven detail text
 * moved here so it is reachable by tap.
 *
 * The parent owns the card's expanded state and collapses it by default once
 * the author has recorded a keep/discard disposition for the selected
 * character; this component owns only the inner "How it's typed" disclosure
 * (reset per selection via the parent's `key`).
 */
function CarveDetailsCard({
  cell,
  decided,
  discarded,
  open,
  onToggleOpen,
  onKeep,
  onCarve,
  cascadePartners,
}: {
  cell: CharacterCell | undefined;
  /** Paired characters that discarding this one also discards (pairedCascadeChars). */
  cascadePartners: readonly string[];
  /** Whether the author has recorded a keep/discard disposition for this character. */
  decided: boolean;
  /** Whether the character is currently discarded. */
  discarded: boolean;
  /** Card expanded state (parent-controlled). */
  open: boolean;
  onToggleOpen: () => void;
  onKeep: () => void;
  onCarve: () => void;
}) {
  const { t } = useLingui();
  const [howTypedOpen, setHowTypedOpen] = useState(false);

  const actionStyle = (primary: boolean): CSSProperties => ({
    flex: 1,
    cursor: 'pointer',
    borderRadius: 8,
    font: '600 13.5px var(--app-font)',
    minHeight: 'var(--app-touch-target)',
    padding: '10px 12px',
    // Keep is the solid action, Discard the ghost (mockup) — discarding is
    // reversible at any time, so neither gets the destructive red fill.
    color: primary ? 'var(--app-text-on-accent)' : 'var(--app-text-muted)',
    background: primary ? 'var(--app-accent)' : 'transparent',
    border: primary ? 'none' : '1px solid var(--app-border-strong)',
  });

  if (cell === undefined) {
    return (
      <div
        data-testid="carve-details-card"
        style={{
          flexShrink: 0, borderBottom: '1px solid var(--app-border)',
          background: 'var(--app-surface)', padding: '10px 14px',
        }}
      >
        <p style={{ margin: 0, fontSize: 13, color: 'var(--app-text-muted)' }}>
          <Trans id="carve.detailsCard.empty">No characters to show.</Trans>
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="carve-details-card"
      style={{
        flexShrink: 0, borderBottom: '1px solid var(--app-border)',
        background: 'var(--app-surface)', padding: '6px 14px 10px',
      }}
    >
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-controls="carve-details-card-body"
        aria-label={t({ id: 'carve.detailsCard.toggleLabel', message: `Details for ${characterDisplayName(cell.ch)}` })}
        style={{
          display: 'flex', alignItems: 'center', gap: 10, width: '100%',
          background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
          textAlign: 'left', minHeight: 'var(--app-touch-target)',
        }}
      >
        <span aria-hidden="true" style={{ font: '400 24px/1 var(--app-font-glyph)', color: 'var(--app-text)', flexShrink: 0 }}>
          {displayChar(cell.ch)}
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ font: '600 14px var(--app-font)', color: 'var(--app-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {characterDisplayName(cell.ch)}
          </span>
          <span style={{ fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--app-text-subtle)' }}>
            {codepointLabel(cell.ch).title}
          </span>
        </span>
        <span
          aria-hidden="true"
          style={{
            font: '600 10.5px var(--app-font)', letterSpacing: '.04em', textTransform: 'uppercase',
            padding: '3px 8px', borderRadius: 999, flexShrink: 0,
            color: decided
              ? (discarded ? 'var(--app-text-muted)' : 'var(--app-success-text)')
              : 'var(--app-warning-text)',
            background: 'var(--app-surface-2)', border: '1px solid var(--app-border-strong)',
          }}
        >
          {decided
            ? (discarded
              ? <Trans id="carve.detailsCard.carvedBadge">discarded</Trans>
              : <Trans id="carve.detailsCard.keptBadge">kept</Trans>)
            : <Trans id="carve.detailsCard.undecidedBadge">keep?</Trans>}
        </span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', color: 'var(--app-text-subtle)', flexShrink: 0 }}>
          <ChevronIcon open={open} size={13} />
        </span>
      </button>

      {open && (
        <div id="carve-details-card-body" data-testid="carve-details-card-body" style={{ paddingBottom: 4 }}>
          <button
            type="button"
            onClick={() => setHowTypedOpen((v) => !v)}
            aria-expanded={howTypedOpen}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, width: '100%',
              background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
              fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em',
              color: 'var(--app-text-subtle)', minHeight: 'var(--app-touch-target)',
            }}
          >
            <ChevronIcon open={howTypedOpen} size={12} />
            <Trans id="carve.detailsCard.howTyped">How it's typed</Trans>
          </button>
          {howTypedOpen && (
            <div style={{ margin: '2px 0 10px' }}>
              <HowItsTyped cell={cell} showLabel={false} />
            </div>
          )}
          <CascadeNotice ch={cell.ch} partners={cascadePartners} />
          <p style={{ margin: '0 0 10px', fontSize: 12, lineHeight: 1.5, color: 'var(--app-text-subtle)' }}>
            <Trans id="carve.details.discardBlurb">If you discard this character, your keyboard stops typing it. Anything that only produces this character is removed; anything shared with a character you keep stays. Discarding is not final — restore the character at any time to bring it back.</Trans>
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={onKeep} style={actionStyle(true)}>
              <Trans id="carve.detailsCard.keep">Keep</Trans>
            </button>
            <button type="button" onClick={onCarve} style={actionStyle(false)}>
              <Trans id="carve.detailsCard.carve">Discard</Trans>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function CarveGalleryV2({ onComplete, onBack }: CarveGalleryV2Props) {
  const { t } = useLingui();
  const ir = useWorkingCopyStore((s) => s.ir);
  const removalCapabilities = useWorkingCopyStore((s) => s.removalCapabilities);
  const instantiationMode = useWorkingCopyStore((s) => s.instantiationMode);
  const confirmedInventory = useWorkingCopyStore((s) => s.session.confirmedInventory);
  // Target-language display name (e.g. "Russian"), sourced the same way Phase A's
  // identity resolution already populates it — used only for the optional
  // cross-script-Latin group's "...for a {name}-only keyboard" copy.
  const identityDisplayName = useWorkingCopyStore((s) => s.identity?.displayName);
  const isItemDeleted = useWorkingCopyStore((s) => s.isItemDeleted);
  // Subscribed PURELY to force a re-render when the set mutates —
  // isItemDeleted above is a stable `(id) => get().deletedItemIds.has(id)`
  // reference, so Zustand's Object.is comparison never re-renders on its
  // own.
  const deletedItemIds = useWorkingCopyStore((s) => s.deletedItemIds);
  const deletedNodeIds = useWorkingCopyStore((s) => s.deletedNodeIds);
  const startIrForReview = useWorkingCopyStore((s) => s.startIr);
  const [reviewOpen, setReviewOpen] = useState(false);
  // Copy: the store's overlay actions, unchanged. Open: the removal is written
  // into the files (useRemovalActions), so removed items are gone from `ir`
  // and the Removed list, count and review read the session's removals.
  const { cascadeDelete, cascadeRestore, restoreAll } = useRemovalActions();
  const liveOpen = useIsLiveOpen();
  const openRemovals = useOpenRemovals();
  const carvedCombos = useMemo(
    () =>
      liveOpen
        ? openRemovals.flatMap((e) => e.combos)
        : startIrForReview === null
          ? []
          : resolveCarvedCombos(startIrForReview, [...deletedNodeIds, ...deletedItemIds]),
    [liveOpen, openRemovals, startIrForReview, deletedNodeIds, deletedItemIds],
  );
  // FR-006: a carved character a listed language needs gets a dismissable
  // warning; the carve itself is never blocked.
  const carveChars = useWorkingCopyStore((s) => s.carveChars);
  const carvedCharList = useMemo(
    () => (liveOpen ? openRemovals.flatMap((e) => e.chars) : [...carveChars]),
    [liveOpen, openRemovals, carveChars],
  );
  const { warnings: removalWarnings, dismiss: dismissRemovalWarning } = useRemovalWarning(carvedCharList);

  // irToCharacterView's `confirmedInventory` param drives ONLY the "in your
  // alphabet" (inAlpha) flag and is documented NFC-normalized regardless of
  // the marks-series output form (see that function's doc comment) — a
  // different concern from the needed-set derivation below, which DOES need
  // form-awareness, so this NFC normalization is intentional, not the bug
  // the needed-set machinery below was.
  const confirmedInventorySet = useMemo(
    () => new Set(confirmedInventory.map((ch) => ch.normalize('NFC'))),
    [confirmedInventory],
  );

  // Shared needed-set derivation — the SAME hook the pre-carve convenience
  // question uses, so the two surfaces never compute a different "needed"
  // answer for the same working copy. See useCarveNeededSet's header doc for
  // the full rationale.
  const {
    neededSet: orthographyNeededSet,
    form: carveNormalizationForm,
    bcp47: identityBcp47,
    hasSignal,
    blockCandidateChars,
  } = useCarveNeededSet();

  // Base characters the author chose to KEEP at the pre-carve convenience
  // question (letters their orthography does not use but they still need for
  // borrowed words, email addresses, and web addresses) shield those letters
  // from carve. useCarveNeededSet deliberately excludes them (see its header
  // doc); carveRecommendation unions them on top.
  const retainedConvenienceChars = useWorkingCopyStore((s) => s.session.retainedConvenienceChars);

  // The recommendation itself is survey/carve/carveRecommendation.ts, shared
  // with the headless author. `recommendationReady` is false while the needed
  // set or the IR is still loading: `recommended` is then an empty
  // placeholder, not "nothing to suggest".
  const { recommendationReady, recommended, primaryRows, optionalLatinRows } = useMemo(
    () => carveRecommendation({
      ir,
      instantiationMode,
      retainedConvenienceChars,
      needed: {
        neededSet: orthographyNeededSet,
        form: carveNormalizationForm,
        bcp47: identityBcp47,
        hasSignal,
        blockCandidateChars,
      },
    }),
    [ir, instantiationMode, retainedConvenienceChars, orthographyNeededSet, carveNormalizationForm, identityBcp47, hasSignal, blockCandidateChars],
  );
  // irToCharacterView's internal lookup key is always NFC-normalized
  // (irToCharacterView.ts) — recommended[].ch is normalized to `form` (NFD on
  // base-plus-mark output), so this set must be re-normalized to NFC or the
  // membership test there silently never matches on NFD keyboards.
  const recommendedCharSet = useMemo(() => new Set(recommended.map((r) => r.ch.normalize('NFC'))), [recommended]);

  const cells = useMemo(
    () => (ir ? irToCharacterView(ir, removalCapabilities, confirmedInventorySet, recommendedCharSet) : []),
    [ir, removalCapabilities, confirmedInventorySet, recommendedCharSet],
  );

  // Lookup from NFC-normalized character to its CharacterCell — the suggested
  // groups render THE SAME cell shape (glyph + codepoint) the groups below
  // render, keyed by the recommendation row's own `ch` (which is normalized
  // to `carveNormalizationForm`, hence the NFC re-normalize here, mirroring
  // recommendedCharSet above). Also backfilled with a synthesizeFallbackCell
  // entry for every recommended row absent from `cells` (block-candidate
  // characters, never actually produced) — this map is the SAME map
  // RecommendedGroupCard and selectedCell below both read, so hovering or
  // selecting a candidate cell resolves its own details rather than
  // silently falling back to an unrelated character.
  const cellsByCh = useMemo(() => {
    const map = new Map(cells.map((c) => [c.ch, c]));
    for (const row of recommended) {
      const key = row.ch.normalize('NFC');
      if (!map.has(key)) map.set(key, synthesizeFallbackCell(row.ch, row.contributors));
    }
    return map;
  }, [cells, recommended]);

  // "...for a {descriptor} keyboard" — descriptor is translatable (#1588):
  // either "{name}-only" (e.g. "Russian-only") via the catalog, or the
  // translated "single-script" fallback. Never assemble English fragments
  // in TS and interpolate them into a translated string.
  const keyboardDescriptor =
    identityDisplayName !== undefined && identityDisplayName.length > 0
      ? t({
          id: "carve.keyboardDescriptor.named",
          message: `${identityDisplayName}-only`,
        })
      : t({
          id: "carve.keyboardDescriptor.singleScript",
          message: "single-script",
        });

  const toggleRecommendedRow = useCallback((row: RecommendedRemovalChar) => {
    const ids = recommendedRowIds(row);
    if (ids.length === 0) return;
    // Issue #1809 ruling §1: a paired row carves every case-group member.
    const chars = row.caseGroup ?? [row.ch];
    if (isRowDiscarded(row, isItemDeleted)) {
      cascadeRestore(ids, chars);
    } else {
      cascadeDelete(row.contributors.ruleNodeIds, row.contributors.storeSlotIds, chars);
    }
  }, [isItemDeleted, cascadeDelete, cascadeRestore]);

  const toggleRecommendedRows = useCallback((rows: RecommendedRemovalChar[], discard: boolean) => {
    if (discard) {
      const ruleNodeIds: string[] = [];
      const storeSlotIds: string[] = [];
      const chars: string[] = [];
      for (const row of rows) {
        ruleNodeIds.push(...row.contributors.ruleNodeIds);
        storeSlotIds.push(...row.contributors.storeSlotIds);
        chars.push(...(row.caseGroup ?? [row.ch]));
      }
      if (ruleNodeIds.length === 0 && storeSlotIds.length === 0) return;
      cascadeDelete(ruleNodeIds, storeSlotIds, chars);
    } else {
      const ids = rows.flatMap(recommendedRowIds);
      if (ids.length === 0) return;
      cascadeRestore(ids, rows.flatMap((row) => row.caseGroup ?? [row.ch]));
    }
  }, [cascadeDelete, cascadeRestore]);

  // Spec 106 FR-042: the suggested discards are the default, but nothing is
  // removed until the author confirms on Continue. A suggested row that is
  // neither discarded nor kept is MARKED; one click keeps it, another
  // re-marks it. Continue discards every marked row as a `derived` removal
  // (and restores earlier defaults that are no longer suggested); Skip keeps
  // them all; Back leaves them marked. The author's keeps live in the
  // working copy, so a returning author's choice stands.
  const carveSuggestion = useWorkingCopyStore((s) => s.carveSuggestion);
  const setCarveSuggestion = useWorkingCopyStore((s) => s.setCarveSuggestion);
  const suggestionFingerprint = useMemo(
    () => suggestionFingerprintOf(primaryRows.map((r) => r.ch)),
    [primaryRows],
  );
  const primaryRowSet = useMemo(() => new Set(primaryRows), [primaryRows]);
  const keptSuggested = useMemo(() => new Set(carveSuggestion?.kept ?? []), [carveSuggestion]);
  const isMarkedRow = useCallback(
    (row: RecommendedRemovalChar) =>
      isMarkedCarveRow(row, primaryRowSet, isItemDeleted, keptSuggested),
    [primaryRowSet, isItemDeleted, keptSuggested],
  );
  const setSuggestedKept = useCallback((chars: readonly string[], keep: boolean) => {
    const cs = useWorkingCopyStore.getState().carveSuggestion;
    const next = new Set(cs?.kept ?? []);
    for (const c of chars) {
      if (keep) next.add(c.normalize('NFC'));
      else next.delete(c.normalize('NFC'));
    }
    setCarveSuggestion({
      fingerprint: cs?.fingerprint ?? suggestionFingerprint,
      derived: cs?.derived ?? [],
      kept: [...next].sort(),
      ...(cs?.touched === true ? { touched: true } : {}),
    });
  }, [setCarveSuggestion, suggestionFingerprint]);
  /** A suggested row's click: an applied default is restored and kept; otherwise keep ⇄ marked. */
  const toggleSuggestedRow = useCallback((row: RecommendedRemovalChar) => {
    if (isRowDiscarded(row, isItemDeleted)) {
      toggleRecommendedRow(row);
      setSuggestedKept([row.ch], true);
    } else {
      setSuggestedKept([row.ch], !keptSuggested.has(row.ch.normalize('NFC')));
    }
  }, [isItemDeleted, toggleRecommendedRow, setSuggestedKept, keptSuggested]);
  /** Continue: discard every marked row as the confirmed suggested default. */
  const applySuggestion = useCallback(
    () => applyCarveSuggestion(primaryRows, recommendationReady),
    [recommendationReady, primaryRows],
  );
  const derivedIds = useMemo(
    () => new Set(partitionRemovalKeys(carveSuggestion?.derived ?? []).ids),
    [carveSuggestion],
  );
  const isDerivedRow = useCallback(
    (row: RecommendedRemovalChar) => {
      const ids = recommendedRowIds(row);
      return ids.length > 0 && ids.every((id) => derivedIds.has(id));
    },
    [derivedIds],
  );

  const [selectedCh, setSelectedCh] = useState<string | null>(null);
  const [groupBy, setGroupBy] = useState<GroupBy>('category');
  // Optional-Latin card starts collapsed, since it is deliberately
  // lower-priority than the primary suggested-to-discard card above it.
  const [latinOpen, setLatinOpen] = useState(false);

  // --- Narrow details-card state (mobile adaptation, Phase 3) ---
  const isNarrow = useIsNarrow();
  /** Characters the author has explicitly kept or carved this session (NFC-normalized). */
  const [decidedChs, setDecidedChs] = useState<ReadonlySet<string>>(() => new Set());
  /** Card expanded state — parent-driven so a new selection can collapse it. */
  const [detailsCardOpen, setDetailsCardOpen] = useState(true);

  const recordDecision = useCallback((ch: string) => {
    const key = ch.normalize('NFC');
    setDecidedChs((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  /**
   * Narrow viewports: selecting a character opens the details card unless
   * the author already recorded a keep/discard disposition for it — the card
   * is collapsed by default once a disposition exists. Desktop keeps the
   * always-visible rail, so this is a no-op there.
   */
  const handleSelectCh = useCallback((ch: string) => {
    setSelectedCh(ch);
    if (isNarrow) {
      // `decidedChs` from this render's closure is current at event time.
      setDetailsCardOpen(!decidedChs.has(ch.normalize('NFC')));
    }
  }, [isNarrow, decidedChs]);

  /** Narrow viewports: a toggle both records the disposition and collapses the card. */
  const collapseCardNarrow = useCallback(() => {
    if (isNarrow) setDetailsCardOpen(false);
  }, [isNarrow]);

  const toggleCell = useCallback((cell: CharacterCell) => {
    if (!characterCellIsToggleable(cell)) return;
    if (isCellDiscarded(cell, isItemDeleted)) {
      cascadeRestore(characterCellIds(cell), [cell.ch]);
    } else {
      cascadeDelete(cell.contributors.ruleNodeIds, cell.contributors.storeSlotIds, [cell.ch]);
    }
  }, [isItemDeleted, cascadeDelete, cascadeRestore]);

  const toggleGroup = useCallback((groupCells: CharacterCell[], discard: boolean) => {
    const ruleNodeIds: string[] = [];
    const storeSlotIds: string[] = [];
    const restoreIds: string[] = [];
    const chars: string[] = [];
    for (const cell of groupCells) {
      if (!characterCellIsToggleable(cell)) continue;
      chars.push(cell.ch);
      if (discard) {
        ruleNodeIds.push(...cell.contributors.ruleNodeIds);
        storeSlotIds.push(...cell.contributors.storeSlotIds);
      } else {
        restoreIds.push(...characterCellIds(cell));
      }
    }
    if (discard) cascadeDelete(ruleNodeIds, storeSlotIds, chars);
    else cascadeRestore(restoreIds, chars);
  }, [cascadeDelete, cascadeRestore]);

  // --- Narrow details-card decision plumbing (mobile adaptation, Phase 3) ---
  // The card's Keep/Discard buttons need an EXPLICIT direction (not a toggle),
  // and every toggle path records the author's disposition so the card can
  // collapse by default once one exists.

  /** Explicit keep-or-carve for one grid cell. Returns false when nothing was actionable. */
  const setCellDiscarded = useCallback((cell: CharacterCell, discard: boolean): boolean => {
    if (!characterCellIsToggleable(cell)) return false;
    if (discard) {
      cascadeDelete(cell.contributors.ruleNodeIds, cell.contributors.storeSlotIds);
    } else {
      cascadeRestore(characterCellIds(cell));
    }
    return true;
  }, [cascadeDelete, cascadeRestore]);

  /** Explicit keep-or-carve for one recommendation row (atomic case-pair semantics). */
  const setRowDiscarded = useCallback((row: RecommendedRemovalChar, discard: boolean): boolean => {
    const ids = recommendedRowIds(row);
    if (ids.length === 0) return false;
    if (primaryRowSet.has(row)) {
      // A suggested row: Discard re-marks it, Keep keeps it (restoring an
      // applied default). Nothing is removed before Continue.
      if (!discard && isRowDiscarded(row, isItemDeleted)) cascadeRestore(ids);
      setSuggestedKept([row.ch], !discard);
      return true;
    }
    if (discard) {
      cascadeDelete(row.contributors.ruleNodeIds, row.contributors.storeSlotIds);
    } else {
      cascadeRestore(ids);
    }
    return true;
  }, [cascadeDelete, cascadeRestore, primaryRowSet, isItemDeleted, setSuggestedKept]);

  // Narrow-aware wrappers: record the disposition and collapse the card.
  // Desktop behavior is unchanged (collapseCardNarrow is a no-op there).
  const toggleCellDecide = useCallback((cell: CharacterCell) => {
    if (!characterCellIsToggleable(cell)) return;
    toggleCell(cell);
    recordDecision(cell.ch);
    collapseCardNarrow();
  }, [toggleCell, recordDecision, collapseCardNarrow]);

  const toggleRowDecide = useCallback((row: RecommendedRemovalChar) => {
    if (recommendedRowIds(row).length === 0) return;
    if (primaryRowSet.has(row)) toggleSuggestedRow(row);
    else toggleRecommendedRow(row);
    recordDecision(row.ch);
    collapseCardNarrow();
  }, [primaryRowSet, toggleSuggestedRow, toggleRecommendedRow, recordDecision, collapseCardNarrow]);

  const toggleGroupDecide = useCallback((groupCells: CharacterCell[], discard: boolean) => {
    toggleGroup(groupCells, discard);
    for (const cell of groupCells) {
      if (characterCellIsToggleable(cell)) recordDecision(cell.ch);
    }
    collapseCardNarrow();
  }, [toggleGroup, recordDecision, collapseCardNarrow]);

  const toggleRowsDecide = useCallback((rows: RecommendedRemovalChar[], discard: boolean) => {
    if (rows.length > 0 && rows.every((r) => primaryRowSet.has(r))) {
      // Suggested rows: "Discard all" marks them all, "Restore all" keeps
      // them all (restoring applied defaults). Continue still confirms.
      if (!discard) toggleRecommendedRows(rows.filter((r) => isRowDiscarded(r, isItemDeleted)), false);
      setSuggestedKept(rows.map((r) => r.ch), !discard);
    } else {
      toggleRecommendedRows(rows, discard);
    }
    for (const row of rows) {
      if (recommendedRowIds(row).length > 0) recordDecision(row.ch);
    }
    collapseCardNarrow();
  }, [primaryRowSet, isItemDeleted, setSuggestedKept, toggleRecommendedRows, recordDecision, collapseCardNarrow]);

  // Kept / total / removed counts over EVERY cell.
  const { kept, total } = useMemo(() => {
    let k = 0;
    for (const cell of cells) {
      if (!isCellDiscarded(cell, isItemDeleted)) k += 1;
    }
    return { kept: k, total: cells.length };
  }, [cells, isItemDeleted, deletedItemIds]);
  const openRemovedChars = useMemo(
    () => [...new Set(openRemovals.flatMap((e) => e.chars))],
    [openRemovals],
  );
  const removedCount = total - kept + openRemovedChars.length;

  // Recommended characters (cell.reco) live in the suggested groups above the
  // grid, not here too — no character should appear twice.
  const filteredCells = useMemo(() => cells.filter((cell) => !cell.reco), [cells]);

  const groups: CharacterGroup[] = useMemo(
    () => groupCharacterCells(filteredCells, groupBy),
    [filteredCells, groupBy],
  );

  // Removed-characters dropdown (#1619 AC1) — every currently discarded
  // character, individually restorable, mirroring the rule/node Rail view's
  // RemovedDropdown (StatusBar.tsx). Built from `cells` (the IR's real
  // producers), the SAME source kept/total above counts over, so this list
  // and the "N discarded" text never disagree.
  const removedList = useMemo<RemovedItem[]>(
    () => [
      ...cells
        .filter((cell) => isCellDiscarded(cell, isItemDeleted))
        .map((cell): RemovedItem => ({ type: 'item', id: cell.ch, ch: cell.ch, keys: cell.keys })),
      // Open: removed items are gone from the keyboard; the session's removals name them.
      ...openRemovedChars.map((ch): RemovedItem => ({ type: 'item', id: ch, ch, keys: [] })),
    ],
    [cells, isItemDeleted, deletedItemIds, openRemovedChars],
  );
  const restoreRemovedItem = useCallback((item: RemovedItem) => {
    if (item.type !== 'item') return;
    if (liveOpen) {
      cascadeRestore([], [item.ch]);
      return;
    }
    const cell = cellsByCh.get(item.ch);
    if (cell === undefined) return;
    // Issue #1809 ruling §1: keep the aggregated-R carve set in sync.
    cascadeRestore(characterCellIds(cell), [cell.ch]);
  }, [liveOpen, cellsByCh, cascadeRestore]);

  // cellsByCh (not cells) is the lookup here: selectedCh may be a
  // block-candidate character that's absent from cells but present in
  // cellsByCh via synthesizeFallbackCell — see that memo's comment above.
  const selectedCell = useMemo<CharacterCell | undefined>(
    () => (selectedCh !== null ? cellsByCh.get(selectedCh) : undefined) ?? cells[0],
    [cellsByCh, cells, selectedCh],
  );

  // Characters paired with the selected one that discarding it would also
  // discard — shown before the author acts, so the cascade is never silent.
  const cascadePartners = useMemo(
    () => (ir && selectedCell ? pairedCascadeChars(ir, selectedCell) : []),
    [ir, selectedCell],
  );

  // The recommendation row behind a reco selected cell (for the card's
  // discarded state and Keep/Discard actions) — case-merged row semantics,
  // mirroring RecommendedGroupCard's isRowDiscarded usage.
  const selectedRow = useMemo(
    () => (selectedCell?.reco === true
      ? recommended.find((r) => r.ch.normalize('NFC') === selectedCell.ch.normalize('NFC'))
      : undefined),
    [selectedCell, recommended],
  );
  const selectedDiscarded = selectedRow !== undefined
    ? isRowDiscarded(selectedRow, isItemDeleted) || isMarkedRow(selectedRow)
    : selectedCell !== undefined && isCellDiscarded(selectedCell, isItemDeleted);

  /** Card Keep/Discard: explicit disposition for the selected character, then collapse. */
  const decideSelected = useCallback((discard: boolean) => {
    const cell = selectedCell;
    if (cell === undefined) return;
    let acted = false;
    if (cell.reco) {
      const row = recommended.find((r) => r.ch.normalize('NFC') === cell.ch.normalize('NFC'));
      acted = row !== undefined ? setRowDiscarded(row, discard) : setCellDiscarded(cell, discard);
    } else {
      acted = setCellDiscarded(cell, discard);
    }
    if (acted) {
      recordDecision(cell.ch);
      setDetailsCardOpen(false);
    }
  }, [selectedCell, recommended, setRowDiscarded, setCellDiscarded, recordDecision]);

  // Back / Skip / Continue live in the footer (spec 081). Publish
  // unconditionally, before the `!ir` loading return below. Back is offered in
  // the loading state too (FR-015): the author reached it by moving forward.
  // Skip and Continue wait for the IR — there is nothing to keep or carve yet.
  // The nav ids are the ones Carve v1 used, restored so their existing
  // translations come back (FR-044).
  // Spec 106 FR-042 / Art. X: Continue is the confirmation — it applies the
  // marked suggestions. Skip keeps every suggested character. Back leaves
  // the marks as they are; nothing was removed.
  const handleContinue = useCallback(() => {
    applySuggestion();
    onComplete();
  }, [applySuggestion, onComplete]);
  const handleSkip = useCallback(() => {
    applyCarveSkip(primaryRows);
    onComplete();
  }, [primaryRows, onComplete]);

  const backAction =
    onBack !== undefined
      ? {
          back: {
            label: t({ id: 'editor.carve.backButton', message: 'Back' }),
            onClick: onBack,
            testId: 'carve-back',
          },
        }
      : {};
  usePublishStepNav(
    !ir
      ? backAction
      : {
          ...backAction,
          secondary: {
            label: t({ id: 'editor.carve.skipButton', message: 'Skip' }),
            onClick: handleSkip,
            testId: 'carve-skip',
          },
          forward: {
            label: t({ id: 'editor.carve.continueButton', message: 'Continue →' }),
            onClick: handleContinue,
            testId: 'carve-continue',
          },
        },
  );

  if (!ir) {
    return (
      <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--app-bg)', color: 'var(--app-text)' }}>
        <p style={{ fontSize: 14, color: 'var(--app-text-muted)' }}>
          {t({ id: 'editor.carve.loadingKeyboard', message: 'Loading keyboard…' })}
        </p>
      </div>
    );
  }

  return (
    // v2 adopts v1's e2e testid contract ("carve-gallery" / "carve-continue")
    // now that v2 is the sole live carve gallery — keeps pass-through e2e
    // specs green with zero edits.
    <div data-testid="carve-gallery" style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--app-bg)', color: 'var(--app-text)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 22px', borderBottom: '1px solid var(--app-border)', flexShrink: 0 }}>
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0, font: "500 23px/1.1 'Playfair Display', serif", color: 'var(--app-text)' }}>
            <Trans id="carve.header.heading">Everything this keyboard can type</Trans>
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--app-text-muted)', maxWidth: 620, lineHeight: 1.5 }}>
            <Trans id="carve.header.body">Every printable character your starting keyboard can produce, in one panel. Click any character to discard it — discarding applies straight away, and you can restore a character at any time.</Trans>
          </p>
        </div>
      </div>

      {removalWarnings.length > 0 && (
        <div style={{ padding: '10px 22px 0' }}>
          <RemovalWarningNotice warnings={removalWarnings} onDismiss={dismissRemovalWarning} />
        </div>
      )}

      {/* Status strip */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', padding: '12px 22px', borderBottom: '1px solid var(--app-border)', background: 'var(--app-surface)' }}>
        <div>
          <div style={{ fontSize: 13, color: 'var(--app-text-muted)' }}>
            <Trans id="carve.status.keptLine"><b style={{ color: 'var(--app-accent-text)', fontSize: 18 }}>{kept}</b> of {total} characters kept</Trans>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--app-text-subtle)', marginTop: 2 }}>
            <Trans id="carve.status.discardedLine">{removedCount} discarded · you can restore them at any time</Trans>
          </div>
        </div>
        {/* Grouping toggle — native fieldset/radio group so "Group by" is a
            real programmatic label and the two options are keyboard-operable
            and screen-reader-announced without any custom ARIA state.
            Deliberately a raw fieldset rather than the ui/RadioGroup.tsx
            primitive: RadioGroup's OPTION_ROW_STYLE stacks options vertically
            with a 44px touch hit-target and per-row margin, which would blow
            out this compact inline status-strip layout (radios sit inline,
            side by side, next to the removed-characters dropdown below).
            The two radios still carry ks-focus-ring below, so this call site
            matches the app-wide focus treatment without the primitive. */}
        <fieldset
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 10, margin: '0 0 0 auto', padding: '5px 10px',
            border: '1px solid var(--app-border-strong)', borderRadius: 8, background: 'var(--app-surface-2)',
          }}
        >
          <legend style={{ font: '600 10.5px var(--app-font)', letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--app-text-muted)', padding: '0 6px 0 0' }}>
            <Trans id="carve.gallery.groupBy.legend">Group by</Trans>
          </legend>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, font: '600 12px var(--app-font)', color: groupBy === 'category' ? 'var(--app-accent-text)' : 'var(--app-text-muted)', cursor: 'pointer' }}>
            <input
              type="radio"
              className="ks-focus-ring"
              name="carve-v2-group-by"
              value="category"
              checked={groupBy === 'category'}
              onChange={() => setGroupBy('category')}
            />
            <Trans id="survey.characterMapPane.info.category">Category</Trans>
          </label>
          <label
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, font: '600 12px var(--app-font)', color: groupBy === 'source' ? 'var(--app-accent-text)' : 'var(--app-text-muted)', cursor: 'pointer' }}
          >
            <input
              type="radio"
              className="ks-focus-ring"
              name="carve-v2-group-by"
              value="source"
              checked={groupBy === 'source'}
              onChange={() => setGroupBy('source')}
            />
            <Trans id="carve.gallery.groupBy.source">Source</Trans>
          </label>
        </fieldset>
        <button
          type="button"
          className="ks-focus-ring"
          data-testid="review-carved-keys-button"
          onClick={() => setReviewOpen(true)}
          style={{ font: '600 12px var(--app-font)', cursor: 'pointer', color: 'var(--app-text-muted)', background: 'var(--app-surface-2)', border: '1px solid var(--app-border-strong)', borderRadius: 8, padding: '6px 12px' }}
        >
          <Trans id="carve.review.open">Review carved keys</Trans>
        </button>
        <RemovedDropdown list={removedList} onRestore={restoreRemovedItem} onRestoreAll={restoreAll} />
        <ReviewCarvedKeysDialog open={reviewOpen} combos={carvedCombos} onClose={() => setReviewOpen(false)} />
      </div>

      {/* Two-panel body — narrow viewports stack the details card above the
          grid (mobile adaptation, Phase 3); desktop keeps the rail. */}
      <div style={{ flex: 1, display: 'flex', flexDirection: isNarrow ? 'column' : 'row', minHeight: 0 }}>
        {isNarrow ? (
          <CarveDetailsCard
            key={selectedCell?.ch ?? 'none'}
            cell={selectedCell}
            decided={selectedCell !== undefined && decidedChs.has(selectedCell.ch.normalize('NFC'))}
            discarded={selectedDiscarded}
            open={detailsCardOpen}
            onToggleOpen={() => setDetailsCardOpen((v) => !v)}
            onKeep={() => decideSelected(false)}
            onCarve={() => decideSelected(true)}
            cascadePartners={cascadePartners}
          />
        ) : (
          <>
        {/* Left aside — Character details.
            role="region" + tabIndex={0}: this panel is a SCROLL CONTAINER
            (overflowY: auto) whose content is read-only (#1619 AC2: no
            discard/restore control lives here), so it has no focusable
            descendant a keyboard user could Tab to and then scroll from.
            Whenever the details overflow the pane (a short viewport, a
            taller top bar, a character with several ways to type it) it was
            reachable by pointer only: WCAG 2.1.1, axe's
            `scrollable-region-focusable`. Same fix as KmnSourceView.tsx: a
            named region a keyboard user deliberately enters to scroll. The
            name comes from the panel's own visible heading (aria-labelledby,
            so Label in Name holds), and that heading is now in the lingui
            catalog. ks-focus-ring gives the tab stop the app-wide visible
            focus treatment.
            `jsx-a11y/no-noninteractive-tabindex` is a heuristic about
            interactive widgets with no notion of scroll containers; it and
            the WCAG requirement genuinely disagree here, hence the scoped
            disable (block form: the rule reports on the tabIndex attribute
            line, which a next-line directive above the tag does not reach). */}
        {/* eslint-disable jsx-a11y/no-noninteractive-tabindex */}
        <div
          role="region"
          aria-labelledby={DETAILS_HEADING_ID}
          tabIndex={0}
          className="ks-focus-ring"
          data-testid="carve-details"
          style={{ width: 290, flexShrink: 0, borderRight: '1px solid var(--app-border)', padding: 18, overflowY: 'auto' }}
        >
          {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
          <div id={DETAILS_HEADING_ID} style={{ font: '600 10.5px/1 var(--app-font)', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--app-text-subtle)', marginBottom: 12 }}>
            <Trans id="carve.details.heading">Character details</Trans>
          </div>
          {selectedCell === undefined ? (
            <p style={{ fontSize: 13, color: 'var(--app-text-muted)' }}><Trans id="carve.detailsCard.empty">No characters to show.</Trans></p>
          ) : (() => {
            const cell = selectedCell;
            const discarded = isCellDiscarded(cell, isItemDeleted);
            return (
              <div>
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  height: 88, borderRadius: 12, marginBottom: 12,
                  background: 'var(--app-surface-2)', border: '1px solid var(--app-border-strong)',
                }}>
                  <span style={{ font: "400 44px/1 var(--app-font-glyph)", color: discarded ? 'var(--app-text-subtle)' : 'var(--app-text)' }}>
                    {displayChar(cell.ch)}
                  </span>
                </div>
                <div style={{ fontSize: 12, fontFamily: 'var(--app-font-mono)', color: 'var(--app-text-subtle)', marginBottom: 4 }}>
                  {codepointLabel(cell.ch).title}
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--app-text)', marginBottom: 14 }}>
                  {characterDisplayName(cell.ch)}
                </div>

                <div style={{ marginBottom: 12 }}>
                  <HowItsTyped cell={cell} />
                </div>

                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--app-text-subtle)', marginBottom: 6 }}>
                    <Trans id="carve.gallery.comesFrom">Comes from</Trans>
                  </div>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    font: '600 11.5px var(--app-font)', padding: '3px 9px', borderRadius: 999,
                    color: 'var(--app-accent-text)', background: 'var(--app-accent-subtle)',
                    border: '1px solid var(--app-border-strong)', marginRight: 6,
                  }}>
                    {SOURCE_DETAIL_LABEL[cell.source]}
                  </span>
                  {cell.strategy !== undefined && (
                    <span style={{
                      display: 'inline-flex', font: '600 11px/1 var(--app-font-mono)',
                      padding: '3px 8px', borderRadius: 999, color: 'var(--app-text-subtle)',
                      border: '1px solid var(--app-border-strong)',
                    }}>
                      {cell.strategy}
                    </span>
                  )}
                </div>

                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--app-text-subtle)', marginBottom: 6 }}>
                    <Trans id="carve.gallery.inAlphabet">In your alphabet</Trans>
                  </div>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', font: '600 11.5px var(--app-font)',
                    padding: '3px 9px', borderRadius: 999,
                    // NOT --app-text-on-accent: that token flips per theme to pair
                    // with --app-accent, but --sil-green is a fixed fill in both
                    // themes (brand.css has no navy override for it) — the same
                    // shape as --sil-red-dark above. White (light theme's
                    // on-accent value) only reaches 3.35:1 against this green,
                    // below the 4.5:1 AA minimum for this normal-size bold text.
                    // --sil-black passes at 6.27:1 in both themes since the fill
                    // itself never changes.
                    color: cell.inAlpha ? 'var(--sil-black)' : 'var(--app-text-muted)',
                    background: cell.inAlpha ? 'var(--sil-green)' : 'var(--app-surface-2)',
                    border: cell.inAlpha ? 'none' : '1px solid var(--app-border-strong)',
                  }}>
                    {cell.inAlpha ? t({ id: "criteria.attest.yes", message: "Yes" }) : t({ id: "criteria.attest.no", message: "No" })}
                  </span>
                </div>

                {/* Read-only from here down (#1619 AC2) — no discard/restore
                    control in this panel. Toggling a character happens only
                    by clicking its grid cell, a suggested-group card, or the
                    removed-characters dropdown above. */}
                <CascadeNotice ch={cell.ch} partners={cascadePartners} />
                <p style={{ margin: 0, fontSize: 11.5, lineHeight: 1.5, color: 'var(--app-text-subtle)' }}>
                  <Trans id="carve.details.discardBlurb">If you discard this character, your keyboard stops typing it. Anything that only produces this character is removed; anything shared with a character you keep stays. Discarding is not final — restore the character at any time to bring it back.</Trans>
                </p>
              </div>
            );
          })()}
        </div>
          </>
        )}

        {/* Right main — grouped character grid */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 24 }}>
          {/* Suggested-to-discard groups (design handoff option 1b) — the
              FIRST thing in this scrolling panel, ahead of every normal
              category/source group. filteredCells excludes reco cells (see
              that memo's comment) so a character never appears here AND in a
              normal group below. */}
          <>
              <RecommendedGroupCard
                testId="carve-v2-suggested-group"
                toggleAllTestId="carve-v2-suggested-toggle-all"
                regionAriaLabel={t({ id: "carve.suggested.regionAriaLabel", message: "Suggested to discard" })}
                topBorderColor="var(--sil-red)"
                chipBackground="color-mix(in srgb, var(--sil-red) 14%, var(--app-surface-2))"
                chipColor="var(--app-danger-text-on-surface-2)"
                heading={<Trans id="carve.suggested.heading">Suggested to discard</Trans>}
                body={<Trans id="carve.suggested.bodyMarked">Your starting keyboard can type these characters, but nothing in your confirmed alphabet uses them. They are marked to discard — click any character below to keep it instead. Marked characters are discarded when you continue, and you can restore a character at any time.</Trans>}
                rows={primaryRows}
                cellsByCh={cellsByCh}
                isItemDeleted={isItemDeleted}
                isDerivedRow={isDerivedRow}
                isMarkedRow={isMarkedRow}
                onToggleRow={toggleRowDecide}
                onBulkToggle={(discard) => toggleRowsDecide(primaryRows, discard)}
                discardAllLabel={(count) => t({ id: "carve.recommended.discardAll", message: `Discard all ${count}` })}
                restoreAllLabel={t({ id: "carve.recommended.restoreAll", message: "Restore all" })}
                selectedCh={selectedCell?.ch}
                onSelectCh={handleSelectCh}
                destructiveBulkButton
              />
              <RecommendedGroupCard
                testId="carve-v2-optional-latin-group"
                toggleAllTestId="carve-v2-optional-latin-toggle-all"
                regionAriaLabel={t({ id: "editor.assignLoop.removalBanner.latinOptionalGroupAriaLabel", message: "Latin alphabet — discarding is optional" })}
                topBorderColor="var(--app-border-strong)"
                chipBackground="var(--app-surface-2)"
                chipColor="var(--app-text-subtle)"
                heading={<Trans id="editor.assignLoop.removalBanner.latinOptionalHeading">Latin alphabet (optional)</Trans>}
                body={t({
                  id: "editor.assignLoop.removalBanner.latinOptionalBody",
                  message: `Keep these for URLs, code, and English words — or discard them for a ${{ descriptor: keyboardDescriptor }} keyboard.`,
                })}
                rows={optionalLatinRows}
                cellsByCh={cellsByCh}
                isItemDeleted={isItemDeleted}
                onToggleRow={toggleRowDecide}
                onBulkToggle={(discard) => toggleRowsDecide(optionalLatinRows, discard)}
                discardAllLabel={(count) => t({ id: "carve.recommended.discardAll", message: `Discard all ${count}` })}
                restoreAllLabel={t({ id: "carve.recommended.restoreAll", message: "Restore all" })}
                selectedCh={selectedCell?.ch}
                onSelectCh={handleSelectCh}
                collapsible={{ open: latinOpen, onToggleOpen: () => setLatinOpen((v) => !v) }}
              />
          </>

          {groups.length === 0 && (
            <p style={{ fontSize: 13, color: 'var(--app-text-muted)' }}><Trans id="carve.detailsCard.empty">No characters to show.</Trans></p>
          )}
          {groups.map((group) => {
            const allDiscarded = group.cells.every((c) => isCellDiscarded(c, isItemDeleted));
            const hint = GROUP_HINTS[group.key];
            return (
              <section key={group.key} aria-label={group.label}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: GROUP_DOT[group.key] ?? 'var(--app-text-subtle)', flexShrink: 0 }} />
                  <h2 style={{ margin: 0, font: '600 14px var(--app-font)', color: 'var(--app-text)' }}>{group.label}</h2>
                  <span style={{ fontSize: 12, color: 'var(--app-text-subtle)' }}>({group.cells.length})</span>
                  <button
                    onClick={() => toggleGroupDecide(group.cells, !allDiscarded)}
                    style={{
                      marginLeft: 'auto', font: '600 11.5px var(--app-font)', cursor: 'pointer',
                      color: 'var(--app-text-muted)', background: 'transparent',
                      border: '1px solid var(--app-border-strong)', borderRadius: 7, padding: '4px 10px',
                    }}
                  >
                    {allDiscarded ? t({ id: "carve.recommended.restoreAll", message: "Restore all" }) : t({ id: "carve.gallery.discardAll", message: "Discard all" })}
                  </button>
                </div>
                <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--app-text-subtle)' }}>
                  {hint === undefined ? '' : t(hint)}
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))', gap: 8 }}>
                  {group.cells.map((cell) => {
                    const discarded = isCellDiscarded(cell, isItemDeleted);
                    const flag: CellFlag = discarded ? 'discarded' : cell.reco ? 'suggested' : cell.inAlpha ? 'yours' : null;
                    const isSelected = selectedCell?.ch === cell.ch;
                    return (
                      <CharacterCellButton
                        key={cell.ch}
                        cell={cell}
                        discarded={discarded}
                        isSelected={isSelected}
                        flag={flag}
                        onSelect={() => handleSelectCh(cell.ch)}
                        onToggle={() => toggleCellDecide(cell)}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
