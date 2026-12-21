import type { OutputService, PublishPRResult } from "../outputService";

const published = (): Promise<PublishPRResult> =>
  Promise.resolve({
    prUrl: "https://github.com/keymanapp/keyboards/pull/9999",
    commitSha: "deadbeef00000000000000000000000000000000",
  });

export const mockOutputService: OutputService = {
  // Bare end-of-central-directory signature.
  toZip(_fs) {
    return Promise.resolve(new Uint8Array([0x50, 0x4b, 0x05, 0x06]));
  },
  verifyToken(token) {
    if (token === "") return Promise.resolve({ ok: false, scopes: [], missingScopes: ["public_repo"] });
    const ok = token.startsWith("ghp_") || token.startsWith("github_pat_");
    return Promise.resolve({
      ok,
      login: "mock-user",
      scopes: [ok ? "public_repo" : "read:user"],
      missingScopes: ok ? [] : ["public_repo"],
    });
  },
  publishPR(_fs, _opts) {
    return published();
  },
  publishManagedPR(_fs, _opts) {
    return published();
  },
};
