// useEditPort -- the write port for a component. The adapter (copy or update) is
// picked at call time from the working copy, so a handler never forks on
// `isLiveOpen` itself. A component whose "update" predicate is narrower than a
// keyboard open for update (the touch step needs the touch file too) passes its
// own `isUpdate` through a ref-stable getter.

import { useMemo } from "react";
import { useApplyOnOpen } from "../components/OpenApplyHost.tsx";
import { createEditPort } from "../lib/editPort/createEditPort.ts";
import type { EditPort } from "../lib/editPort/editPort.ts";

export function useEditPort(isUpdate?: () => boolean): EditPort {
  const applyOnOpen = useApplyOnOpen();
  return useMemo(
    () => createEditPort({ applyOnOpen, ...(isUpdate !== undefined ? { isUpdate } : {}) }),
    [applyOnOpen, isUpdate],
  );
}
