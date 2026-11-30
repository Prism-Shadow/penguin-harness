/**
 * The Agent State engine on gitoxide: the two engine steps in-process, no Git process.
 *
 * A commit builds the tree in memory on the parent's tree — the folder goes, the files go back
 * under it — and writes the commit with the reference update refusing a branch that moved
 * meanwhile, the CAS the harness asks for. Reading a version back is object reads straight off
 * the repository's object database.
 *
 * The engine writes the same bytes as the real-Git engines: the message whole, both identity
 * lines with the zone the harness computed, every file `100644`, trees in git's order — the
 * same input is the same commit under either, and the interchange tests pin that.
 */
import type {
  AgentStateCommit,
  AgentStateEngine,
  AgentStateEngineHost,
} from "@prismshadow/penguin-core/plugin";
import { loadNative, type Native } from "./binary.js";

export function gixEngine(native: Native, version: string): AgentStateEngine {
  return {
    name: `${version} (gitoxide)`,

    async commit(c: AgentStateCommit) {
      const identity = (who: AgentStateCommit["author"]) => ({
        name: who.name,
        email: who.email,
        whenSeconds: c.when.seconds,
        whenOffsetMinutes: c.when.offset,
      });
      return native.commit({
        gitdir: c.gitdir,
        refName: c.ref,
        parent: c.parent ?? undefined,
        rel: c.rel,
        files: c.files?.map((f) => {
          let body = f.body;
          if (
            typeof SharedArrayBuffer !== "undefined" &&
            body.buffer instanceof SharedArrayBuffer
          ) {
            const view = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
            const copy = Buffer.allocUnsafe(view.byteLength);
            for (let i = 0; i < view.byteLength; i++) copy[i] = Atomics.load(view, i);
            body = copy;
          }
          return { rel: f.rel, body };
        }),
        message: c.message,
        author: identity(c.author),
        committer: identity(c.committer),
      });
    },

    async readObjects(gitdir: string, oids: readonly string[]) {
      if (oids.length === 0) return [];
      return native.readObjects(gitdir, [...oids]);
    },
  };
}

/** One load per process: the addon either loads or it does not, and the answer never changes. */
let native: Native | undefined;

/**
 * The engine for this host, once its addon loads. An error when the native half cannot load on
 * this host: the deployment has no engine from this contribution.
 */
export function openGixEngine(host: AgentStateEngineHost): AgentStateEngine {
  const say = (line: string) => host.log(`[agent-state-gix] ${line}`);
  if (native === undefined) {
    try {
      native = loadNative();
    } catch (err) {
      throw new Error(`the native half did not load: ${(err as Error).message}`);
    }
  }
  const version = native.engineVersion();
  say(`${version} in-process`);
  return gixEngine(native, version);
}
