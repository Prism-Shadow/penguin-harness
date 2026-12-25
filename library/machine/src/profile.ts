/**
 * Which profile this instance runs as — release, or the dev instance beside it — passed
 * via `--profile <release|dev>` and published under `Symbol.for("penguin.server.cliOptions")`.
 *
 * Its own module, importing nothing: the plugin face exports `profileFromEnv`, and a code plugin
 * bundles what it imports from the face, so this rule must not bring core's barrel (layout.ts's
 * port defaults) into every plugin that asks which profile it runs under.
 */
export type Profile = "release" | "dev";

const CLI_OPTIONS_SYMBOL = Symbol.for("penguin.server.cliOptions");

/**
 * Reads the active server profile (`--profile dev` selects dev; anything else is release).
 * When hot-pushed onto an older host that did not publish `CLI_OPTIONS_SYMBOL`, falls back to
 * `env.PENGUIN_PROFILE` so dev-profile machines keep their `.penguin-dev` layout.
 */
export function profileFromEnv(env?: NodeJS.ProcessEnv): Profile {
  const stored = (globalThis as Record<symbol, { profile?: unknown } | undefined>)[
    CLI_OPTIONS_SYMBOL
  ];
  if (stored !== undefined) {
    return stored.profile === "dev" ? "dev" : "release";
  }
  return (env ?? process.env).PENGUIN_PROFILE?.trim() === "dev" ? "dev" : "release";
}
