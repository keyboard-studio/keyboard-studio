import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { lingui } from "@lingui/vite-plugin";
import { fileURLToPath, URL } from "node:url";

// Playwright specs under e2e/ use the @playwright/test runner — exclude
// them from vitest discovery so the default *.spec.ts glob doesn't pull
// them in and fail with "describe is not defined".
// Corpus-sweep suites are likewise excluded (km/ci-fast-gates,
// 2026-10-11): they run under vitest.corpus.config.ts in the build
// job's path-gated "corpus sweeps" step — same files, same
// assertions, only their trigger changed.
const EXCLUDE = [
  "**/node_modules/**",
  "**/dist/**",
  "e2e/**",
  "src/**/*.corpus.test.{ts,tsx}",
];

export default defineConfig({
  // Mirror vite.config.ts's Lingui wiring so the <Trans> macro is transformed
  // and `?lingui` catalog imports resolve under vitest, not just in the app.
  plugins: [
    react({ babel: { plugins: ["@lingui/babel-plugin-lingui-macro"] } }),
    lingui(),
  ],
  resolve: {
    alias: {
      "@docs": fileURLToPath(new URL("../../docs", import.meta.url)),
      "@content-i18n": fileURLToPath(new URL("../../content/i18n", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    globals: false,
    // Two projects (issue #2943): the StudioShell suites share one vi.mock
    // setup (test/studioShellMocks/setup.ts) that stubs every child screen
    // and heavy hook; scoping it to a project keeps those stubs out of every
    // other suite, which imports the real modules. Both projects extend this
    // config, so plugins/aliases/timeouts apply to each. Discovery and setup
    // files live ONLY on the projects, never here: `extends` concatenates
    // arrays, so a root include/setupFiles would merge into both projects
    // (the shell project would run the whole suite under shell stubs).
    projects: [
      {
        extends: true,
        test: {
          name: "studio",
          // Include both colocated src tests and the mirror tests/ tree
          // (FR-009), minus the shell suites (the studio-shell project).
          include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"],
          exclude: [...EXCLUDE, "src/StudioShell.*.test.tsx"],
          // Polyfills the Web Crypto API on Node 18 (it's a default global
          // only on Node >= 20, and jsdom does not provide it). See
          // src/test-setup.ts (#510).
          setupFiles: ["./src/test-setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "studio-shell",
          include: ["src/StudioShell.*.test.tsx"],
          exclude: EXCLUDE,
          setupFiles: [
            "./src/test-setup.ts",
            "./src/test/studioShellMocks/setup.ts",
          ],
        },
      },
    ],
    // The first dynamic import of a test module that vi.mock()s
    // @keyboard-studio/engine loads the whole engine dist (including the
    // >500 KB generated langtags index) through importOriginal(), which can
    // exceed the 5 s default on slower Windows checkouts. A timed-out first
    // test then aborts mid-import and poisons sibling tests' one-shot mocks.
    // Fake-timer tests are unaffected (the timeout counts real time).
    testTimeout: 30_000,
    // Same cost lands in a beforeEach that dynamically imports the stores.
    hookTimeout: 30_000,
    // Vitest blanks CSS files by default. The Documentation preview loads
    // markdownPreview.css as text (?raw) to style the previewed page, so let
    // that one file through; every other stylesheet stays blanked.
    css: { include: [/markdownPreview\.css/] },
  },
});
