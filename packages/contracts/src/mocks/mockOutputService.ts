// see spec.md section 12 — OutputService mock

import type { OutputService, PublishPRResult, VerifyTokenResult } from "../outputService";

const published = (): Promise<PublishPRResult> =>
  Promise.resolve({
    prUrl: "https://github.com/keymanapp/keyboards/pull/9999",
    commitSha: "deadbeef00000000000000000000000000000000",
  });

/**
 * In-memory mock of {@link OutputService}. Returns fixture data without invoking the real
 * implementation.
 * @see spec.md §12
 */
export const mockOutputService: OutputService = {
  // Minimal 4-byte PK End-of-Central-Directory signature. This is NOT a parseable zip: do not feed
  // it to a real zip library in tests. It exists only to satisfy the `Uint8Array` return typing.
  toZip(_fs) {
    return Promise.resolve(new Uint8Array([0x50, 0x4b, 0x05, 0x06]));
  },

  // Mock policy: an empty token is ok:false with no login and no scopes; a token starting with
  // "ghp_" or "github_pat_" is ok:true with the full required scope set (`public_repo`) and login
  // "mock-user"; any other token is ok:false, scopes ["read:user"], missingScopes ["public_repo"].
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
  // Reuses the same success shape as the Option A path (PublishPRResult).
  publishManagedPR(_fs, _opts) {
    return published();
  },
};
