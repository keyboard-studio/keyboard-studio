// Console output that is inert in a production build, except `error`, which
// always fires: some failures have the console as their only signal.

type ConsoleMethod = "log" | "info" | "warn" | "error" | "debug";

// contracts is compiled without the DOM/node type libs, hence the cast.
const globalEnv = globalThis as unknown as {
  console: Record<ConsoleMethod, (...args: unknown[]) => void>;
  process?: { env?: Record<string, string | undefined> };
};

export function isProductionEnv(
  viteProd: boolean | undefined,
  nodeEnv: string | undefined,
): boolean {
  return viteProd === true || nodeEnv === "production";
}

function isProduction(): boolean {
  let viteProd: boolean | undefined;
  try {
    // Vite replaces this member expression with a literal at build time.
    viteProd = (import.meta as unknown as { env: { PROD?: boolean } }).env.PROD;
  } catch {
    // Plain Node: `import.meta.env` is undefined, so NODE_ENV decides.
  }
  return isProductionEnv(viteProd, globalEnv.process?.env?.NODE_ENV);
}

const gated =
  (method: ConsoleMethod) =>
  (...args: unknown[]): void => {
    if (!isProduction()) globalEnv.console[method](...args);
  };

export const devLog = {
  log: gated("log"),
  info: gated("info"),
  warn: gated("warn"),
  error: (...args: unknown[]): void => globalEnv.console.error(...args),
  debug: gated("debug"),
};
