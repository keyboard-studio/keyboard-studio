// routes — the ONE table of the studio's top-level routes.
//
// RouteId, the grammar's token set (lib/location.ts), the reachable-route set
// (VALID_ROUTES) and the nav-bar items (lib/navItems.ts) all derive from
// ROUTE_TABLE, so adding a route is one row here plus one screen in
// routeScreens.tsx (a Record<RouteId, ...> the compiler forces to be complete).
//
// DATA ONLY: this module must not import a component. lib/location.ts is
// imported by decisions/ and others, so a component-holding table would close
// a runtime import cycle (forbidden by depcruise no-circular). Screens live in
// routeScreens.tsx for that reason.
//
// Gate semantics, kept exactly as they were when the lists were hand-kept:
//   - ROUTES (the grammar's token set) is UNGATED. Whether `flowmap` is
//     reachable in this build is a routing decision, not a grammar one, so a
//     parse failure always means "malformed", never "gated off".
//   - VALID_ROUTES and NAV_ROUTES are gated.

import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

// The Flow Map is a developer aid. It shows automatically in `vite dev`; in
// hosted builds (Vercel previews, future production) it is gated by
// VITE_SHOW_FLOWMAP=1 so the kill switch lives in env config, not code.
export const SHOW_FLOWMAP =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_FLOWMAP === "1";

interface RouteDef {
  /** Present when the route is a nav-bar tab. `order` is the tab position. */
  readonly nav?: {
    readonly order: number;
    /**
     * Lazy `msg` descriptor — the table is built at module scope where no
     * useLingui() binding exists, so labels are resolved per-render via
     * resolveMessage(i18n, ...) at the call site.
     */
    readonly label: MessageDescriptor;
  };
  /** `false` takes the route out of VALID_ROUTES and the nav (not the grammar). */
  readonly enabled?: boolean;
}

/**
 * Key order is the declaration order of the route set; nav order is `nav.order`.
 *
 * `preview` is retained deliberately: spec 057 FR-020 renames the tab the
 * author sees to "Compare", not the route token (contract section 1).
 *
 * `trail`, `criteria` and `privacy` are unconditionally enabled: the trail is a
 * production surface (spec 053 FR-017), the criteria page (spec 084) must be
 * reachable before Output is unblocked, and the privacy notice (spec 095) must
 * be readable before signing in. Only `flowmap` is ever gated.
 */
export const ROUTE_TABLE = {
  welcome: {},
  // The New-or-Open choice (spec 111): where "Continue as guest", the nav
  // wordmark and a returning author without a draft land.
  start: {},
  survey: { nav: { order: 1, label: msg({ id: "nav.studio", message: "Studio" }) } },
  // Spec 057 FR-020: a NEW message id, not a re-worded one. The tab's purpose
  // changed — it is a read-only comparison surface now, not a preview of the
  // author's own keyboard — so a translation of "Preview" is not a translation
  // of this.
  preview: { nav: { order: 2, label: msg({ id: "nav.compare", message: "Compare" }) } },
  output: { nav: { order: 3, label: msg({ id: "nav.output", message: "Output" }) } },
  flowmap: {
    nav: { order: 6, label: msg({ id: "nav.flowMap", message: "Flow Map" }) },
    enabled: SHOW_FLOWMAP,
  },
  trail: {
    nav: { order: 4, label: msg({ id: "nav.decisionTrail", message: "Decisions" }) },
  },
  criteria: {
    nav: { order: 5, label: msg({ id: "nav.criteria", message: "Criteria" }) },
  },
  privacy: {},
  profile: {},
} as const satisfies Record<string, RouteDef>;

/** The top-level routes. */
export type RouteId = keyof typeof ROUTE_TABLE;

const DEFS: Readonly<Record<RouteId, RouteDef>> = ROUTE_TABLE;

/** Every route token the hash grammar accepts — UNGATED. */
export const ROUTES: readonly RouteId[] = Object.keys(ROUTE_TABLE) as RouteId[];

/** The routes reachable in this build (the dev-gated ones filtered out). */
export const VALID_ROUTES: ReadonlySet<RouteId> = new Set(
  ROUTES.filter((id) => DEFS[id].enabled !== false),
);

/** Nav-bar tabs in display order, gated routes omitted. */
export const NAV_ROUTES: readonly { id: RouteId; label: MessageDescriptor }[] =
  ROUTES.flatMap((id) => {
    const { nav, enabled } = DEFS[id];
    return nav !== undefined && enabled !== false
      ? [{ id, order: nav.order, label: nav.label }]
      : [];
  })
    .sort((a, b) => a.order - b.order)
    .map(({ id, label }) => ({ id, label }));
