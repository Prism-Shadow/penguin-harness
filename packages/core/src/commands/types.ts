/**
 * Runtime-symmetric command contracts shared across the browser runtime, server runtime,
 * desktop host relays, and harnesses (PRFC-0017).
 *
 * Zero Node, React, or SDK dependencies so every runtime bundles the exact same primitive.
 */

/**
 * Where a command may be surfaced:
 * - `"palette"`: user-facing command shown in command palettes, menus, and discoverable offers.
 * - `"internal"`: programmatic / cross-domain / harness-invocable command omitted from user palettes.
 */
export type CommandSurface = "palette" | "internal";

/** Whether a command executes inside this runtime or forwards to a federated peer runtime. */
export type CommandOrigin = "local" | "remote";

/** Authorization scope enforced by the runtime node that owns the command handler. */
export type CommandAuth = "everyone" | "admin";

/** Optional bilingual banner or suggestion attached to an offered command. */
export interface CommandNotice {
  readonly text: string;
  readonly textZh: string;
}

/** Static or announced metadata describing a command in a registry. */
export interface CommandDescriptor {
  readonly id: string;
  readonly title?: string;
  readonly titleZh?: string;
  readonly keywords?: readonly string[];
  readonly notice?: CommandNotice;
  readonly surface?: CommandSurface;
  readonly auth?: CommandAuth;
  readonly origin?: CommandOrigin;
  readonly order?: number;
}

/** Caller provenance and principal metadata passed to a command handler. */
export interface CommandContext {
  readonly signal?: AbortSignal;
  readonly caller?: "ui" | "shortcut" | "programmatic" | "harness" | "remote";
  readonly principal?: {
    readonly isAdmin?: boolean;
    readonly userId?: string;
  };
}

/** Structured outcome returned by every command execution across runtimes. */
export type CommandOutcome<O = unknown> =
  | {
      readonly status: "handled";
      readonly output?: O;
      /** True when a peer relay accepted the command asynchronously (e.g. HTTP 202). */
      readonly accepted?: boolean;
    }
  | {
      readonly status: "unavailable";
      readonly reason?: string;
    }
  | {
      readonly status: "unauthorized";
      readonly message?: string;
    }
  | {
      readonly status: "invalid_input";
      readonly message: string;
    }
  | {
      readonly status: "declined";
    }
  | {
      readonly status: "failed";
      readonly code: string;
      readonly message: string;
    };

/**
 * Outcome returned by a scoped handler to decline execution so an earlier-registered handler
 * for the same command id can run instead.
 */
export const COMMAND_DECLINED = { status: "declined" } as const;
export type CommandDeclined = typeof COMMAND_DECLINED;

/**
 * Structured error a handler may throw to surface a specific failure status and code without
 * losing control flow ergonomics.
 */
export class CommandError extends Error {
  readonly status: "unauthorized" | "invalid_input" | "unavailable" | "failed";
  readonly code: string;

  constructor(
    status: "unauthorized" | "invalid_input" | "unavailable" | "failed",
    code: string,
    message: string,
  ) {
    super(message);
    this.name = "CommandError";
    this.status = status;
    this.code = code;
  }
}

/** Handler function for a command. Returning a plain value or void is normalized to `{ status: "handled", output }`. */
export type CommandHandler<I = unknown, O = unknown> = (
  input: I,
  ctx: CommandContext,
) => CommandOutcome<O> | O | Promise<CommandOutcome<O> | O>;

/** Runtime registration for a command handler. */
export interface CommandRegistration<I = unknown, O = unknown> {
  readonly descriptor?: Omit<CommandDescriptor, "id" | "origin">;
  readonly run: CommandHandler<I, O>;
  /** Synchronous availability predicate; defaults to always available. */
  readonly when?: () => boolean;
}

/** Static manifest data half of a `CommandsModule.commands` contribution. */
export interface CommandData {
  readonly title?: string;
  readonly titleZh?: string;
  readonly keywords?: readonly string[];
  readonly notice?: CommandNotice;
  readonly surface?: CommandSurface;
  readonly auth?: CommandAuth;
  readonly order?: number;
}

/** Bound code half of a `CommandsModule.commands` contribution. */
export interface CommandCode<I = unknown, O = unknown> {
  readonly run: CommandHandler<I, O>;
  readonly when?: () => boolean;
}

/** Federated peer runtime provider feeding remote offers and execution into a local registry. */
export interface RemoteCommandProvider {
  /** Current discoverable remote command descriptors (synchronously readable snapshot). */
  list(ctx?: CommandContext): readonly CommandDescriptor[];
  /** Forwards execution to the peer runtime and resolves with a structured outcome. */
  execute(id: string, input: unknown, ctx: CommandContext): Promise<CommandOutcome>;
  /** Optional change subscription so local watchers re-read when remote offers change. */
  subscribe?(listener: () => void): () => void;
}

/** Runtime command registry surface shared across browser, server, and harness environments. */
export interface CommandBus {
  register<I = unknown, O = unknown>(
    id: string,
    registration: CommandRegistration<I, O>,
  ): () => void;
  addRemoteProvider(provider: RemoteCommandProvider): () => void;
  list(ctx?: CommandContext): readonly CommandDescriptor[];
  canExecute(id: string): boolean;
  hasHandler(id: string): boolean;
  execute<I = unknown, O = unknown>(
    id: string,
    input?: I,
    ctx?: CommandContext,
  ): Promise<CommandOutcome<O>>;
  executeSync(id: string, input?: unknown, ctx?: CommandContext): boolean;
  watch(listener: () => void): () => void;
}

const OUTCOME_STATUSES = new Set([
  "handled",
  "declined",
  "unavailable",
  "unauthorized",
  "invalid_input",
  "failed",
]);

/** Type guard recognizing an explicit {@link CommandOutcome} object. */
export function isCommandOutcome<O = unknown>(value: unknown): value is CommandOutcome<O> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const status = (value as { status?: unknown }).status;
  return typeof status === "string" && OUTCOME_STATUSES.has(status);
}

/** Normalizes any thrown error into a structured {@link CommandOutcome}. */
export function outcomeFromError<O = unknown>(error: unknown): CommandOutcome<O> {
  if (error instanceof CommandError) {
    if (error.status === "unauthorized") {
      return { status: "unauthorized", message: error.message };
    }
    if (error.status === "invalid_input") {
      return { status: "invalid_input", message: error.message };
    }
    if (error.status === "unavailable") {
      return { status: "unavailable", reason: error.message };
    }
    return { status: "failed", code: error.code, message: error.message };
  }
  const message = error instanceof Error ? error.message : String(error);
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string"
      ? (error as { code: string }).code
      : "command_failed";
  return { status: "failed", code, message };
}

/** Normalizes a handler's return value into a {@link CommandOutcome}. */
export function normalizeCommandOutcome<O = unknown>(value: unknown): CommandOutcome<O> {
  if (isCommandOutcome<O>(value)) return value;
  if (value === undefined) return { status: "handled" };
  return { status: "handled", output: value as O };
}
