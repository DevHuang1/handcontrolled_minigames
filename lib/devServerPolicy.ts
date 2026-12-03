/**
 * Hard safety policy for the Next.js dev server.
 *
 * `next dev` in this project compiles a very large three.js / MediaPipe /
 * face-api graph with Turbopack. On the target Mac it has repeatedly saturated
 * every core and filled memory, to the point where the desktop stops accepting
 * input. The development server is therefore fail-closed by default and can
 * only be enabled deliberately with SENTIO_ALLOW_DEV=1.
 *
 * The check runs from next.config.ts, before Next starts its compiler or
 * workers, so it also covers direct `next dev`, `npx next dev`, and IDE tasks
 * that never go through `npm run dev`.
 */

export type DevGuardInput = {
  argv?: readonly string[];
  nodeEnv?: string;
  allowDev?: string;
};

/** True when this process is the Next dev server command. */
export function isDevServerInvocation(argv: readonly string[]): boolean {
  if (argv[2] === "dev") return true;
  // `next` with no subcommand is documented as an alias for `next dev`.
  // Only treat it as dev when argv[1] really is the Next CLI, not a worker.
  return argv.length === 2 && /(?:^|\/)next(?:\.js)?$/.test(argv[1] ?? "");
}

/**
 * Throws unless this is not a dev invocation or the explicit override is
 * present. Called at module load by next.config.ts.
 *
 * Do not infer from NODE_ENV: Next build workers can load the config with
 * NODE_ENV=development, which would block production builds too.
 */
export function assertDevServerAllowed(input: DevGuardInput = {}): void {
  const argv = input.argv ?? [];
  const allowDev = input.allowDev ?? "";

  if (allowDev === "1") return;
  if (!isDevServerInvocation(argv)) return;

  throw new Error(
    [
      "[dev-guard] The Next.js dev server is disabled on this machine.",
      "Turbopack development compilation has repeatedly pegged every CPU core",
      "and exhausted memory, freezing the desktop.",
      "",
      "Use the production server instead:",
      "  npm run build",
      "  npm run start",
      "",
      "If you truly need the dev server, opt in explicitly:",
      "  SENTIO_ALLOW_DEV=1 npm run dev",
      "The watchdog will still stop it above 45% CPU, 1 GB RSS, or low memory.",
    ].join("\n"),
  );
}
