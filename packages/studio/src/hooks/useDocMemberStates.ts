// useDocMemberStates — the studio's memoised read of the FR-022 documentation
// tier record (spec 079 US3, research R5).
//
// A `useMemo` over the exact store slices `deriveDocMemberStates` consumes —
// no `useEffect`, no timer. Constitution Article IV reserves the studio's one
// 300 ms debounce cycle for the TS-check/WASM-oracle validation pair (decision
// D3); this derivation has no async step, so it recomputes on store change
// like any other derived-state selector (the `useDocsPreview` precedent).
//
// Every consumer — the Output checklist, the upstream-finding classifier
// (FR-020) — reads THIS hook; none re-derives tier logic locally.

import { useMemo } from "react";
import type { DocMemberState } from "@keyboard-studio/contracts";
import { deriveDocMemberStates } from "@keyboard-studio/engine";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { resolveOutputKeyboardId } from "../lib/outputKeyboardId.ts";
import { isLiveOpen } from "../lib/openMode.ts";
import {
  filesBesidePage,
  missingInheritedImageRefs,
  welcomeFolderFileNames,
  welcomePagePath,
} from "../lib/welcomeFolder.ts";

/** Warning text the welcome row carries when the carried images did not survive a reload. */
export const WELCOME_IMAGES_DROPPED_WARNING =
  "the base's welcome images were too large to keep in the saved draft; re-open the base to carry them again";

export function useDocMemberStates(): DocMemberState[] {
  const instantiationMode = useWorkingCopyStore((s) => s.instantiationMode);
  const helpDocs = useWorkingCopyStore((s) => s.helpDocs);
  const historyEntryState = useWorkingCopyStore((s) => s.historyEntryState);
  const startWelcomeHtmText = useWorkingCopyStore((s) => s.startWelcomeHtmText);
  const startHelpPhpText = useWorkingCopyStore((s) => s.startHelpPhpText);
  const startReadmeMdText = useWorkingCopyStore((s) => s.startReadmeMdText);
  const startHistoryMdText = useWorkingCopyStore((s) => s.startHistoryMdText);
  const startWelcomeImages = useWorkingCopyStore((s) => s.startWelcomeImages);
  const startWelcomeImagesDropped = useWorkingCopyStore((s) => s.startWelcomeImagesDropped);
  const identity = useWorkingCopyStore((s) => s.identity);
  const startKeyboard = useWorkingCopyStore((s) => s.startKeyboard);
  const startVfs = useWorkingCopyStore((s) => s.startVfs);
  const startWelcomeConvention = useWorkingCopyStore((s) => s.startWelcomeConvention);

  return useMemo(() => {
    const carriedNames = welcomeFolderFileNames(startWelcomeImages, instantiationMode !== "adapt-existing");
    // On Open the keyboard's own files are in the working copy: a reference is
    // satisfied by the file beside the page, on either convention.
    const open = isLiveOpen({ instantiationMode, startVfs, startKeyboard });
    const satisfying =
      open && startVfs !== null
        ? filesBesidePage(startVfs, welcomePagePath(true, startWelcomeConvention))
        : carriedNames;
    const missingInheritedImages =
      startWelcomeHtmText !== null ? missingInheritedImageRefs(startWelcomeHtmText, satisfying) : [];
    const states = deriveDocMemberStates({
      instantiationMode,
      helpDocs,
      historyEntryState,
      base: {
        welcomeHtmText: startWelcomeHtmText,
        helpPhpText: startHelpPhpText,
        readmeMdText: startReadmeMdText,
        historyMdText: startHistoryMdText,
        hasWelcomeImages: carriedNames.length > 0,
      },
      keyboardId: resolveOutputKeyboardId(identity, startKeyboard),
      missingInheritedImages,
    });
    if (!startWelcomeImagesDropped) return states;
    // The same loss the projection names in its warnings, on the row it affects.
    return states.map((s) =>
      s.member === "welcome-htm" ? { ...s, warnings: [...s.warnings, WELCOME_IMAGES_DROPPED_WARNING] } : s,
    );
  }, [
    instantiationMode,
    helpDocs,
    historyEntryState,
    startWelcomeHtmText,
    startHelpPhpText,
    startReadmeMdText,
    startHistoryMdText,
    startWelcomeImages,
    startWelcomeImagesDropped,
    identity,
    startKeyboard,
    startVfs,
    startWelcomeConvention,
  ]);
}
