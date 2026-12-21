// see spec.md section 12 — output artifacts (zip download + GitHub OAuth PR)

import type { VirtualFS } from "./virtualFS";

/** `client` discriminator on the OAuth exchange/refresh wire; absent means `"github_app"`. */
export const GITHUB_OAUTH_CLIENTS = ["github_app", "oauth_app"] as const;

export type GitHubOAuthClient = (typeof GITHUB_OAUTH_CLIENTS)[number];

/** The ordered phases of the {@link OutputService.publishPR} fork+PR flow (§12). */
export type PublishStepName =
  | "fork-check"
  | "fork-create"
  | "master-ref"
  | "parent-commit"
  | "tree"
  | "commit"
  | "branch"
  | "pr-open";

export interface PublishStep {
  name: PublishStepName;
  /** Canonical 1-based position in the 8-phase flow, so a skipped phase leaves a gap. */
  index: number;
  /** Always 8. */
  total: number;
}

/** @see spec.md §12 "GitHub OAuth fork+PR" */
export interface PublishPROptions {
  /** GitHub OAuth access token with `public_repo` scope. */
  token: string;
  forkOwner: string;
  /** Convention from §12: `add/<keyboardId>`. */
  branchName: string;
  commitMessage: string;
  prTitle: string;
  /** @see spec.md §12 PR body composition */
  prBody: string;
  /** @see spec.md §12 line 1157 */
  importAttribution?: string;
  /** Invoked synchronously as each phase starts; must not throw. */
  onProgress?: (step: PublishStep) => void;
}

export interface PublishPRResult {
  prUrl: string;
  commitSha: string;
}

/** @see spec.md §12 "GitHub OAuth fork+PR" */
export type PublishPRError =
  | { kind: "auth"; message: string }
  | { kind: "scope"; message: string; required: readonly string[] }
  | { kind: "rate-limit"; message: string; retryAfterSeconds: number }
  | { kind: "branch-exists"; message: string; branchName: string }
  | { kind: "network"; message: string }
  | { kind: "unknown"; message: string; cause?: unknown };

export interface ManagedPRAttribution {
  displayName: string;
  email: string;
}

export interface PublishManagedPROptions {
  attribution: ManagedPRAttribution;
  keyboardId: string;
  prTitle: string;
  prBody: string;
  importAttribution?: string;
  proxyEndpoint: string;
  /** Sent as `Authorization: Bearer`; the proxy answers 401 without one. */
  authToken?: string;
}

export type PublishManagedPRResult = PublishPRResult;

export type PublishManagedPRError =
  | { kind: "proxy-rejected"; message: string; httpStatus: number }
  | { kind: "proxy-unavailable"; message: string }
  | { kind: "upstream-failure"; message: string }
  | { kind: "rate-limit"; message: string; retryAfterSeconds: number }
  | { kind: "branch-exists"; message: string; branchName: string }
  | { kind: "network"; message: string }
  | { kind: "unknown"; message: string; cause?: unknown };

export interface VerifyTokenResult {
  ok: boolean;
  login?: string;
  /** The account's display name, from the same `/user` response (spec 064 D7). */
  name?: string;
  /** The account's public email, from the same `/user` response (spec 064 D7). */
  email?: string;
  scopes: readonly string[];
  /** Empty when `ok: true`. */
  missingScopes: readonly string[];
}

/**
 * Two delivery modes (§12): `toZip`, and `publishPR` (compiled artifacts excluded per criteria
 * SS1).
 * Implementations MUST NOT include compiled artifacts (`.kmx`, `.kvk`, `.js`) in the PR commit —
 * only source files (§12, criteria SS1).
 * @see spec.md §12
 */
export interface OutputService {
  /**
   * The zip preserves the full virtual FS path structure (§12 layout); binary entries are stored
   * uncompressed, text entries deflated.
   * `toZip` is the ONLY supported path to serialize the virtual FS — direct serialization is
   * intentionally not exposed on `VirtualFS` (see #97). For the download archive (§12 "Download
   * .zip") the zip intentionally includes compiled artifacts (`.kmx`, `.kvk`, `.js`) alongside
   * source, and injects `NEXT_STEPS.md`. Artifact stripping (criteria SS1) applies ONLY to the
   * `publishPR` path, not here.
   * @see spec.md §12 "Download .zip"
   */
  toZip(fs: VirtualFS): Promise<Uint8Array>;

  /** @see spec.md §12 */
  verifyToken(token: string): Promise<VerifyTokenResult>;

  /**
   * `.kmx`, `.kvk`, and `.js` artifacts are excluded (criteria SS1, §12).
   * @see spec.md §12 "GitHub OAuth fork+PR"
   */
  publishPR(fs: VirtualFS, opts: PublishPROptions): Promise<PublishPRResult>;

  /**
   * Submit via the studio org's standing fork, server-side, without a GitHub account.
   * @throws Rejects with {@link PublishManagedPRError}.
   * @see docs/github_flow.md "Option B — Org-mediated, abstracted"
   */
  publishManagedPR(fs: VirtualFS, opts: PublishManagedPROptions): Promise<PublishManagedPRResult>;
}
