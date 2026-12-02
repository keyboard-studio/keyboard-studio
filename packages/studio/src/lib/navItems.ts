// Shared nav-item table for the studio's top-level navigation.
//
// Moved out of StudioShell.tsx (mobile adaptation, Phase 1) so NavBar can
// import it without a StudioShell <-> NavBar module cycle (forbidden by
// depcruise). NavBar renders these items twice from this one table — as the
// desktop tab row and as the narrow-viewport menu — so the two can never
// drift apart. The items themselves derive from the route table (lib/routes.ts).

import type { MessageDescriptor } from "@lingui/core";
import { NAV_ROUTES } from "./routes.ts";
import type { RouteId } from "./navigate.ts";

export interface NavItem {
  id: RouteId;
  /**
   * Lazy `msg` descriptor, resolved per-render via resolveMessage(i18n, ...)
   * at the call site (the same pattern MechanismGallery uses for its
   * module-scope option tables).
   */
  label: MessageDescriptor;
}

export const NAV_ITEMS: NavItem[] = [...NAV_ROUTES];
