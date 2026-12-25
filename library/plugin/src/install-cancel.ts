/**
 * The cancel signal of the install under way, carried by the install's own async context
 * (05 「安装从不卡住 › 中途取消」): the route starts an install inside {@link withInstallSignal},
 * and every child process and download that install starts — npm and its scripts
 * (process-tree.ts), a release channel's asset and a registry document (registry-fetch.ts) — reads
 * it with {@link installSignal}, so no layer in between has to pass it on.
 *
 * A cancelled install throws {@link InstallCancelled} wherever it notices: a killed npm, an
 * aborted download, or {@link throwIfCancelled} between two steps. It is not a
 * PluginInstallError on purpose, so no fallback (the next address, the offline archive, the
 * release channel) takes it for a failure worth trying past.
 *
 * The storage lives on `globalThis`: the bundler may give several entry points their own copy
 * of this module, and a hot swap loads a new one, but an install started under one must be seen
 * by all.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/** The install was cancelled: it stops here, and the route rolls it back. */
export class InstallCancelled extends Error {
  constructor(message = "the install was cancelled") {
    super(message);
    this.name = "InstallCancelled";
  }
}

const KEY = Symbol.for("@prismshadow/penguin-library-plugin#install-signal");
type Holder = { [KEY]?: AsyncLocalStorage<AbortSignal> };
const storage: AsyncLocalStorage<AbortSignal> = ((globalThis as Holder)[KEY] ??=
  new AsyncLocalStorage<AbortSignal>());

/** Runs `fn` with `signal` as the cancel signal of everything it starts. */
export function withInstallSignal<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  return storage.run(signal, fn);
}

/** The cancel signal of the install this code runs for; undefined outside an install. */
export function installSignal(): AbortSignal | undefined {
  return storage.getStore();
}

/** Whether an error is the install's cancellation, however far it travelled. */
export function isInstallCancelled(err: unknown): err is InstallCancelled {
  return err instanceof Error && err.name === "InstallCancelled";
}

/** Throws {@link InstallCancelled} when the install this code runs for was cancelled. */
export function throwIfCancelled(): void {
  if (installSignal()?.aborted === true) throw new InstallCancelled();
}
