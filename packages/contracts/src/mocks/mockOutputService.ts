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
  toZip(_fs) {
    return Promise.resolve(new Uint8Array([0x50, 0x4b, 0x05, 0x06]));
  },

  // "ghp_"/"github_pat_" tokens pass; any other non-empty token is "mock-user" without the scope.
  verifyToken(token) {
    const accepted = token.startsWith("ghp_") || token.startsWith("github_pat_");
    const result: VerifyTokenResult = {
      ok: accepted,
      ...(token ? { login: "mock-user" } : {}),
      scopes: accepted ? ["public_repo"] : token ? ["read:user"] : [],
      missingScopes: accepted ? [] : ["public_repo"],
    };
    return Promise.resolve(result);
  },

  publishPR(_fs, _opts) {
    return published();
  },
  publishManagedPR(_fs, _opts) {
    return published();
  },
};
