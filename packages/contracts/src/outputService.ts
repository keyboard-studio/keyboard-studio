import type { VirtualFS } from "./virtualFS";

export const GITHUB_OAUTH_CLIENTS = ["github_app", "oauth_app"] as const;
export type GitHubOAuthClient = (typeof GITHUB_OAUTH_CLIENTS)[number];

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
  index: number;
  total: number;
}

export interface PublishPROptions {
  token: string;
  forkOwner: string;
  branchName: string;
  commitMessage: string;
  prTitle: string;
  prBody: string;
  importAttribution?: string;
  onProgress?: (step: PublishStep) => void;
}

export interface PublishPRResult {
  prUrl: string;
  commitSha: string;
}

// publishPR rejects with one of these objects, not with an Error.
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
  scopes: readonly string[];
  missingScopes: readonly string[];
}

export interface OutputService {
  toZip(fs: VirtualFS): Promise<Uint8Array>;
  verifyToken(token: string): Promise<VerifyTokenResult>;
  publishPR(fs: VirtualFS, opts: PublishPROptions): Promise<PublishPRResult>;
  publishManagedPR(fs: VirtualFS, opts: PublishManagedPROptions): Promise<PublishManagedPRResult>;
}
