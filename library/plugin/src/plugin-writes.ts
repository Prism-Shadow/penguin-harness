/**
 * Writers reserve their destinations in one synchronous step. A change touching multiple
 * Projects waits for all their earlier edits, without holding one lock while acquiring another.
 * Every bundled copy and hot-swapped generation shares the same queues.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { projectDir } from "@prismshadow/penguin-core";
import { InstallCancelled } from "./install-cancel.js";

const LOCKS_KEY = Symbol.for("@prismshadow/penguin-library-plugin#prefix-locks");
type LockHolder = {
  [LOCKS_KEY]?: { locks: Map<string, Promise<void>>; held: AsyncLocalStorage<ReadonlySet<string>> };
};
const { locks, held } = ((globalThis as LockHolder)[LOCKS_KEY] ??= {
  locks: new Map<string, Promise<void>>(),
  held: new AsyncLocalStorage<ReadonlySet<string>>(),
});

async function reserve<T>(
  keys: string[],
  write: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const previous = Promise.all(keys.map((key) => locks.get(key)));
  let release!: () => void;
  const turn = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => turn);
  for (const key of keys) locks.set(key, tail);
  // A cancelled waiter may finish before its predecessor. Keep its place linked until
  // the predecessor finishes so the next writer cannot pass it.
  void tail.then(() => {
    for (const key of keys) if (locks.get(key) === tail) locks.delete(key);
  });
  try {
    if (signal) await waitForTurn(previous, signal);
    else await previous;
    if (signal?.aborted) throw new InstallCancelled();
    return await write();
  } finally {
    release();
  }
}

async function waitForTurn(previous: Promise<unknown>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new InstallCancelled();
  let cancel!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(new InstallCancelled());
    signal.addEventListener("abort", cancel, { once: true });
  });
  try {
    await Promise.race([previous, cancelled]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

/** Prefix operations such as a refused install's removal run inside their caller's transaction. */
export function withPrefixLock<T>(
  prefix: string,
  fn: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const key = path.resolve(prefix);
  const parent = held.getStore();
  if (parent?.has(key)) return fn();
  return reserve([key], () => held.run(new Set([...(parent ?? []), key]), fn), signal);
}

export function withPluginTables<T>(
  root: string,
  projects: readonly string[],
  write: () => Promise<T>,
): Promise<T> {
  return reserve(
    projects.map((id) => path.resolve(projectDir(root, id))),
    write,
  );
}

export function withAgentPlugins<T>(dir: string, write: () => Promise<T>): Promise<T> {
  return reserve([path.resolve(dir)], write);
}
