/**
 * The `GitEngine` / `GitRepo` implementation on gitoxide (`NativeRepo` AsyncTask handle).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type {
  GitCommitFile,
  GitCommitInput,
  GitEngine,
  GitEngineHost,
  GitError,
  GitErrorCode,
  GitExtractTreeOptions,
  GitExtractTreeResult,
  GitFileMode,
  GitHistoryEntry,
  GitRepo,
  GitTreeEntry,
  GitWalkHistoryOptions,
} from "@prismshadow/penguin-core/plugin";
import {
  loadNative,
  type Native,
  type NativeRepo,
  type NativeRepoCommitFileInput,
} from "./binary.js";

const GIT_ERROR_RE = /^GIT_ERROR:([A-Z_]+):(.*)$/s;

function wrapGitError(err: unknown): never {
  const raw = err instanceof Error ? err.message : String(err);
  const match = GIT_ERROR_RE.exec(raw);
  if (match !== null) {
    const code = match[1] as GitErrorCode;
    const message = match[2]!.trim();
    const out: GitError = Object.assign(new Error(message), { code });
    throw out;
  }
  const out: GitError = Object.assign(new Error(raw), { code: "IO_ERROR" as const });
  throw out;
}

function toPrivateBuffer(bytes: Uint8Array): Uint8Array {
  if (typeof SharedArrayBuffer !== "undefined" && bytes.buffer instanceof SharedArrayBuffer) {
    const view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const copy = Buffer.allocUnsafe(view.byteLength);
    for (let i = 0; i < view.byteLength; i++) {
      copy[i] = Atomics.load(view, i);
    }
    return copy;
  }
  return bytes;
}

function toNativeFile(f: GitCommitFile): NativeRepoCommitFileInput {
  if (f.source.kind === "file") {
    return { rel: f.rel, filePath: f.source.path, mode: f.mode ?? "100644" };
  }
  return { rel: f.rel, body: toPrivateBuffer(f.source.body), mode: f.mode ?? "100644" };
}

function wrapRepo(handle: NativeRepo): GitRepo {
  let closed = false;
  let closing: Promise<void> | null = null;
  const opContext = new AsyncLocalStorage<object>();
  const activeOps = new Map<object, Promise<unknown>>();
  const runAdmitted = <T>(fn: () => Promise<T>): Promise<T> => {
    if (closed) {
      return Promise.reject(
        Object.assign(new Error("GitRepo has been closed"), { code: "IO_ERROR" as const }),
      );
    }
    const token = {};
    const p = opContext.run(token, fn);
    const done = p.then(
      () => undefined,
      () => undefined,
    );
    activeOps.set(token, done);
    void done.then(() => activeOps.delete(token));
    return p;
  };

  return {
    resolveHead() {
      return runAdmitted(async () => {
        try {
          const res = await handle.resolveHead();
          return { ref: res.refName, commit: res.commit ?? null };
        } catch (err) {
          wrapGitError(err);
        }
      });
    },

    listTree(
      commitOid: string,
      prefix: string,
      opts?: { withSize?: boolean },
    ): Promise<GitTreeEntry[] | null> {
      return runAdmitted(async () => {
        try {
          const entries = await handle.listTree(commitOid, prefix, opts?.withSize === true);
          if (entries === null || entries === undefined) return null;
          return entries.map((e) => {
            const item: GitTreeEntry = {
              rel: e.rel,
              oid: e.oid,
              mode: (e.mode === "100755" ? "100755" : "100644") as GitFileMode,
            };
            if (e.size !== undefined) item.size = e.size;
            return item;
          });
        } catch (err) {
          wrapGitError(err);
        }
      });
    },

    walkHistory(opts: GitWalkHistoryOptions): Promise<GitHistoryEntry[]> {
      return runAdmitted(async () => {
        try {
          const rows = await handle.walkHistory(
            opts.fromCommit,
            opts.prefix,
            opts.limit,
            opts.maxWalk,
          );
          return rows.map((r) => ({
            commit: r.commit,
            tree: r.tree,
            committerTime: r.committerTime,
          }));
        } catch (err) {
          wrapGitError(err);
        }
      });
    },

    extractTree(opts: GitExtractTreeOptions): Promise<GitExtractTreeResult> {
      return runAdmitted(async () => {
        try {
          const res = await handle.extractTree(
            opts.commitOid,
            opts.prefix,
            opts.destDir,
            opts.onlyPaths ? [...opts.onlyPaths] : undefined,
          );
          return { files: res.files, totalBytes: res.totalBytes };
        } catch (err) {
          wrapGitError(err);
        }
      });
    },

    commit(input: GitCommitInput): Promise<string> {
      return runAdmitted(async () => {
        // Snapshot mutable operands before first await so beforeMoveRef cannot redirect CAS (Major #1).
        const refName = input.ref;
        const parentOid = input.parent;
        const identity = (who: GitCommitInput["author"]) => ({
          name: who.name,
          email: who.email,
          whenSeconds: input.when.seconds,
          whenOffsetMinutes: input.when.offset,
        });
        const nativeInput =
          input.change.kind === "replace"
            ? {
                refName,
                parent: parentOid ?? undefined,
                prefix: input.prefix,
                changeKind: "replace" as const,
                files:
                  input.change.files === null ? undefined : input.change.files.map(toNativeFile),
                message: input.message,
                author: identity(input.author),
                committer: identity(input.committer),
              }
            : {
                refName,
                parent: parentOid ?? undefined,
                prefix: input.prefix,
                changeKind: "patch" as const,
                files: input.change.upsert.map(toNativeFile),
                remove: [...input.change.remove],
                message: input.message,
                author: identity(input.author),
                committer: identity(input.committer),
              };

        let prepared: { commit: string; tree: string };
        try {
          prepared = await handle.prepareCommit(nativeInput);
        } catch (err) {
          wrapGitError(err);
        }
        const preparedCommit = prepared.commit;
        const preparedTree = prepared.tree;
        if (input.beforeMoveRef !== undefined) {
          await input.beforeMoveRef({ commit: preparedCommit, tree: preparedTree });
          if (closed) {
            throw Object.assign(new Error("GitRepo has been closed"), {
              code: "IO_ERROR" as const,
            });
          }
        }
        try {
          await handle.casRef(refName, preparedCommit, parentOid ?? undefined);
        } catch (err) {
          wrapGitError(err);
        }
        return preparedCommit;
      });
    },

    close(): Promise<void> {
      closed = true;
      const selfToken = opContext.getStore();
      if (closing === null) {
        closing = Promise.allSettled([...activeOps.values()]).then(() => {
          handle.close();
        });
      }
      if (selfToken !== undefined) {
        const others = [...activeOps.entries()]
          .filter(([token]) => token !== selfToken)
          .map(([, done]) => done);
        return Promise.allSettled(others).then(() => undefined);
      }
      return closing;
    },
  };
}

export function gixGitEngine(native: Native, version: string): GitEngine {
  return {
    name: `${version} (gitoxide)`,
    async open(gitdir: string): Promise<GitRepo> {
      try {
        const handle = await native.openRepo(gitdir);
        return wrapRepo(handle);
      } catch (err) {
        wrapGitError(err);
      }
    },
  };
}

let cachedNative: Native | undefined;

export function openGixGitEngine(host: GitEngineHost): GitEngine {
  const say = (line: string) => host.log(`[agent-state-gix] ${line}`);
  if (cachedNative === undefined) {
    try {
      cachedNative = loadNative();
    } catch (err) {
      throw new Error(`the native half did not load: ${(err as Error).message}`);
    }
  }
  const version = cachedNative.engineVersion();
  say(`${version} in-process`);
  return gixGitEngine(cachedNative, version);
}
