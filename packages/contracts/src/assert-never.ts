/** Exhaustiveness guard for the `default:` branch of a switch over a union; throws at runtime. */
export function assertNever(value: never, context?: string): never {
  throw new Error(
    `Unhandled variant${context === undefined ? "" : ` in ${context}`}: ${JSON.stringify(value)}`,
  );
}
