/**
 * Writing an Agent's `system_config.yaml`. The file has many writers (the settings, a plugin's
 * install and uninstall, a reset, an import), and each changes a part of what it read. They take
 * turns, one queue per file: a writer reads what the one before it wrote. The queues are the
 * process's, not this copy of the module's, because a hot update runs two platforms side by side
 * and a library package brings a copy of its own.
 *
 * A turn reads, decides and writes, and calls no other writer: that one would wait for it for ever.
 * Another process, an editor or a shell takes no turn.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse as parseYaml } from "yaml";
import { atomicWriteFile } from "../internal/atomic-write.js";
import { systemConfigPath } from "./paths.js";

/** Told of every write in a turn that edits `tools.mcpServers`, by the servers' names. */
export interface McpServersWatcher {
  /** Before the file names servers that it didn't name. A rejection leaves the file as it is. */
  adding(projectId: string, agentId: string, names: string[]): void | Promise<void>;
  /** After entries that the file had were changed or removed. A rejection is logged: the file is written. */
  edited(projectId: string, agentId: string, names: string[]): void | Promise<void>;
}

export interface SystemConfigTurn {
  /** The file as it is now; rejects when there is none. */
  read(): Promise<string>;
  /** Writes the file. `land` puts it in its place where it arrives with the files around it. */
  write(text: string, land?: () => Promise<void>): Promise<void>;
}

interface Turns {
  /** The last turn taken for a file, by its path. */
  last: Map<string, Promise<unknown>>;
  /** By data root; a hot update adds the new platform's before the old one's goes. */
  watchers: Map<string, McpServersWatcher[]>;
}
const TURNS = Symbol.for("@prismshadow/penguin-core/state:system-config-turns.v1");

function turns(): Turns {
  const holder = globalThis as { [TURNS]?: Turns };
  return (holder[TURNS] ??= { last: new Map(), watchers: new Map() });
}

/** Watches the Agents of one data root; the latest watcher is told. Answers how to stop. */
export function watchMcpServers(root: string, watcher: McpServersWatcher): () => void {
  const { watchers } = turns();
  const key = path.resolve(root);
  watchers.set(key, [...(watchers.get(key) ?? []), watcher]);
  return () => {
    const others = (watchers.get(key) ?? []).filter((w) => w !== watcher);
    if (others.length > 0) watchers.set(key, others);
    else watchers.delete(key);
  };
}

/** The entries by name, whatever a hand-written file holds. */
function mcpServersIn(text: string): Map<string, unknown[]> {
  const byName = new Map<string, unknown[]>();
  let list: unknown;
  try {
    list = (parseYaml(text) as { tools?: { mcpServers?: unknown } } | null)?.tools?.mcpServers;
  } catch {
    return byName;
  }
  for (const entry of Array.isArray(list) ? (list as unknown[]) : []) {
    const name = (entry as { name?: unknown } | null)?.name;
    if (typeof name === "string") byName.set(name, [...(byName.get(name) ?? []), entry]);
  }
  return byName;
}

/** Runs `run` once every turn taken for this Agent's config before it is over. */
export function inSystemConfigTurn<T>(
  root: string,
  projectId: string,
  agentId: string,
  run: (config: SystemConfigTurn) => Promise<T>,
): Promise<T> {
  const file = systemConfigPath(path.resolve(root), projectId, agentId);
  const read = () => fs.readFile(file, "utf8");
  const write: SystemConfigTurn["write"] = async (text, land) => {
    const watcher = turns().watchers.get(path.resolve(root))?.at(-1);
    const before = watcher && mcpServersIn(await read().catch(() => ""));
    const after = watcher && mcpServersIn(text);
    if (watcher && before && after) {
      const added = [...after.keys()].filter((name) => !before.has(name));
      if (added.length > 0) await watcher.adding(projectId, agentId, added);
    }
    await (land?.() ?? atomicWriteFile(file, text, { followSymlinks: true }));
    if (watcher && before && after) {
      const edited = [...before.keys()].filter(
        (name) => !isDeepStrictEqual(before.get(name), after.get(name)),
      );
      if (edited.length === 0) return;
      try {
        await watcher.edited(projectId, agentId, edited);
      } catch (err) {
        // The kind of error only: its message may quote the file or the vault.
        const { code, name } = err as NodeJS.ErrnoException;
        console.warn(
          `[agent-config] ${projectId}/${agentId}: the MCP servers ${edited.join(", ")} were changed, but their sign-ins could not be updated (${code ?? name}).`,
        );
      }
    }
  };
  const { last } = turns();
  const start = () => run({ read, write });
  const turn = (last.get(file) ?? Promise.resolve()).then(start, start);
  last.set(file, turn);
  const leave = () => {
    if (last.get(file) === turn) last.delete(file);
  };
  turn.then(leave, leave);
  return turn;
}
