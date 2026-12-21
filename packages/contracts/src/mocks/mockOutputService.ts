// see spec.md section 12 — OutputService mock

import type { OutputService, PublishPRResult, VerifyTokenResult } from "../outputService";

const published = (): Promise<PublishPRResult> =>
  Promise.resolve({
    prUrl: "https://github.com/keymanapp/keyboards/pull/9999",
    commitSha: "deadbeef00000000000000000000000000000000",
  });

/** @see spec.md §12 */
export const mockOutputService: OutputService = {
  // Only the PK end-of-central-directory signature: not a parseable zip.
  toZip: () => Promise.resolve(new Uint8Array([0x50, 0x4b, 0x05, 0x06])),

  // "ghp_"/"github_pat_" tokens pass; any other non-empty token is "mock-user" without the scope.
  verifyToken(token) {
    const result: VerifyTokenResult =
      token.startsWith("ghp_") || token.startsWith("github_pat_")
        ? { ok: true, login: "mock-user", scopes: ["public_repo"], missingScopes: [] }
        : { ok: false, scopes: token ? ["read:user"] : [], missingScopes: ["public_repo"] };
    if (!result.ok && token) result.login = "mock-user";
    return Promise.resolve(result);
  },

  publishPR: published,
  publishManagedPR: published,
};
