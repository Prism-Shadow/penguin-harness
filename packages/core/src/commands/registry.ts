/**
 * Symmetric in-memory command registry with LIFO scoped handlers and federated remote providers.
 *
 * Identical across browser, server, and future browser-side harness runtimes: no Node or React
 * imports, deterministic ordering, synchronous availability queries for UI/shortcuts, and
 * structured async outcomes for programmatic and harness callers.
 */
import {
  isCommandOutcome,
  normalizeCommandOutcome,
  outcomeFromError,
  type CommandBus,
  type CommandContext,
  type CommandDescriptor,
  type CommandHandler,
  type CommandOutcome,
  type CommandRegistration,
  type RemoteCommandProvider,
} from "./types.js";

interface StoredRegistration {
  readonly descriptor?: Omit<CommandDescriptor, "id" | "origin">;
  readonly run: CommandHandler<unknown, unknown>;
  readonly when: () => boolean;
}

interface StoredRemote {
  readonly provider: RemoteCommandProvider;
  readonly unsubscribe?: () => void;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

export class CommandRegistry implements CommandBus {
  private readonly handlers = new Map<string, StoredRegistration[]>();
  private readonly remotes: StoredRemote[] = [];
  private readonly watchers = new Set<() => void>();

  private notify(): void {
    for (const watcher of this.watchers) watcher();
  }

  /**
   * Registers a handler for `id`. Multiple registrations stack LIFO so a more narrowly scoped
   * surface overrides an outer handler while mounted and restores it on unregister.
   */
  register<I = unknown, O = unknown>(
    id: string,
    registration: CommandRegistration<I, O>,
  ): () => void {
    const entry: StoredRegistration = {
      descriptor: registration.descriptor,
      run: registration.run as CommandHandler<unknown, unknown>,
      when: registration.when ?? (() => true),
    };
    const list = this.handlers.get(id) ?? [];
    list.push(entry);
    this.handlers.set(id, list);
    this.notify();

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const current = this.handlers.get(id);
      if (current === undefined) return;
      const index = current.indexOf(entry);
      if (index < 0) return;
      current.splice(index, 1);
      if (current.length === 0) this.handlers.delete(id);
      this.notify();
    };
  }

  /** Attaches a federated peer runtime provider; returns its detach callback. */
  addRemoteProvider(provider: RemoteCommandProvider): () => void {
    const unsubscribe = provider.subscribe?.(() => this.notify());
    const stored: StoredRemote = { provider, unsubscribe };
    this.remotes.push(stored);
    this.notify();

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const index = this.remotes.indexOf(stored);
      if (index >= 0) this.remotes.splice(index, 1);
      stored.unsubscribe?.();
      this.notify();
    };
  }

  /**
   * Lists every local and federated command descriptor currently known to this registry.
   * Local descriptors take precedence over remote descriptors with the same id.
   */
  list(ctx?: CommandContext): readonly CommandDescriptor[] {
    const byId = new Map<string, CommandDescriptor>();
    for (const [id, list] of this.handlers) {
      if (list.length === 0) continue;
      // Pick the latest registration that carries a descriptor, falling back to bare id.
      let meta: Omit<CommandDescriptor, "id" | "origin"> | undefined;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]!.descriptor !== undefined) {
          meta = list[i]!.descriptor;
          break;
        }
      }
      if (meta?.auth === "admin" && ctx?.principal !== undefined && !ctx.principal.isAdmin) {
        continue;
      }
      byId.set(id, {
        ...meta,
        id,
        origin: "local",
      });
    }
    for (const { provider } of this.remotes) {
      for (const remote of provider.list(ctx)) {
        if (byId.has(remote.id)) continue;
        if (remote.auth === "admin" && ctx?.principal !== undefined && !ctx.principal.isAdmin) {
          continue;
        }
        byId.set(remote.id, {
          ...remote,
          origin: "remote",
        });
      }
    }
    return [...byId.values()].sort((a, b) => {
      const orderDiff = (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);
      return orderDiff !== 0 ? orderDiff : a.id.localeCompare(b.id);
    });
  }

  /** Whether any local handler would accept `id` right now, or any remote provider offers it. */
  canExecute(id: string): boolean {
    const local = this.handlers.get(id);
    if (local !== undefined && local.some(({ when }) => when())) return true;
    return this.remotes.some(({ provider }) => provider.list().some((d) => d.id === id));
  }

  /** Whether at least one local handler is currently registered for `id`. */
  hasHandler(id: string): boolean {
    return (this.handlers.get(id)?.length ?? 0) > 0;
  }

  /**
   * Executes `id` with structured input and context, returning a normalized {@link CommandOutcome}.
   * Local LIFO handlers run first; if none handles it, the first federated provider offering `id`
   * receives the call.
   */
  async execute<I = unknown, O = unknown>(
    id: string,
    input?: I,
    ctx: CommandContext = {},
  ): Promise<CommandOutcome<O>> {
    const local = this.handlers.get(id);
    if (local !== undefined && local.length > 0) {
      const snapshot = [...local];
      for (let i = snapshot.length - 1; i >= 0; i--) {
        const entry = snapshot[i]!;
        if (!entry.when()) continue;
        if (
          entry.descriptor?.auth === "admin" &&
          ctx.principal !== undefined &&
          !ctx.principal.isAdmin
        ) {
          return { status: "unauthorized", message: "Only an admin can run this command." };
        }
        try {
          const result = await entry.run(input, ctx);
          if (isCommandOutcome(result) && result.status === "declined") continue;
          return normalizeCommandOutcome<O>(result);
        } catch (error) {
          return outcomeFromError<O>(error);
        }
      }
    }

    for (const { provider } of [...this.remotes]) {
      const offered = provider.list(ctx).some((d) => d.id === id);
      if (!offered) continue;
      try {
        return (await provider.execute(id, input, ctx)) as CommandOutcome<O>;
      } catch (error) {
        return outcomeFromError<O>(error);
      }
    }

    return { status: "unavailable" };
  }

  /**
   * Synchronous fast-path for DOM `keydown` dispatch where `preventDefault()` must be decided
   * before returning to the browser event loop. Returns `true` when a local handler accepted `id`.
   */
  executeSync(id: string, input?: unknown, ctx: CommandContext = {}): boolean {
    const local = this.handlers.get(id);
    if (local === undefined || local.length === 0) return false;
    const snapshot = [...local];
    for (let i = snapshot.length - 1; i >= 0; i--) {
      const entry = snapshot[i]!;
      if (!entry.when()) continue;
      const result = entry.run(input, ctx);
      if (isCommandOutcome(result) && result.status === "declined") continue;
      if (isPromiseLike(result)) {
        void Promise.resolve(result).catch(() => {});
      }
      return true;
    }
    return false;
  }

  /** Subscribes to registration and remote-offer changes; returns the unsubscribe callback. */
  watch(listener: () => void): () => void {
    this.watchers.add(listener);
    return () => {
      this.watchers.delete(listener);
    };
  }
}
