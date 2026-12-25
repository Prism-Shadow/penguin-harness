/**
 * One mouth per machine: nothing outside the transport may open ssh or reach around the
 * MachineConnection seam (transport/connection.ts). The incident behind the rule (#561)
 * grew exactly where a call site opened its own channel and judged the machine's
 * liveness from that channel's state.
 *
 * The transport's implementation lives in the machines domain package
 * (@prismshadow/penguin-library-machine/transport); the server package keeps a
 * re-export shim under machines/transport/ so existing importers keep their spelling.
 * Both trees are scanned: the implementation directory where a bypass would be written,
 * and the shim directory, where the only allowed statement is the re-export itself.
 *
 * A source scan rather than a lint rule: it runs with the suite everywhere, and its
 * failure message names the offending file. Tests are exempt — a unit test of a private
 * module imports it by nature.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SERVER_SRC = path.join(ROOT, "packages", "server", "src");
const MACHINE_SRC = path.join(ROOT, "library", "machine", "src");

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith(".ts")) yield full;
  }
}

/** Each scanned file: its package-relative path (for the failure message) and its text. */
const scanned = [
  {
    prefix: "packages/server/src",
    root: SERVER_SRC,
    /** The transport's re-export shim of the moved implementation. */
    inTransport: (rel: string) => rel.startsWith("machines/transport/"),
  },
  {
    prefix: "library/machine/src",
    root: MACHINE_SRC,
    /** The transport's implementation: where a spawn of ssh or scp belongs. */
    inTransport: (rel: string) => rel.startsWith("transport/"),
  },
].flatMap(({ prefix, root, inTransport }) =>
  [...walk(root)].map((full) => {
    const rel = path.relative(root, full).replaceAll(path.sep, "/");
    return {
      name: `${prefix}/${rel}`,
      text: fs.readFileSync(full, "utf8"),
      inTransport: inTransport(rel),
    };
  }),
);

const outside = scanned.filter((f) => !f.inTransport);

describe("the transport boundary", () => {
  it("only the transport spawns ssh or scp", () => {
    const spawners = outside
      .filter((f) => /\b(?:spawn|execFile)\(\s*["'](?:ssh|scp)["']/.test(f.text))
      .map((f) => f.name);
    expect(spawners).toEqual([]);
  });

  it("the transport is entered through its index alone", () => {
    const reachers = outside
      .filter((f) => /from\s+["'][^"']*\/transport\/(?!index\.js)/.test(f.text))
      .map((f) => f.name);
    expect(reachers).toEqual([]);
  });

  it("the server's transport shim re-exports the moved implementation and nothing else", () => {
    const offenders = scanned
      .filter((f) => f.name.startsWith("packages/server/src/machines/transport/"))
      .filter((f) => {
        const name = f.name.slice("packages/server/src/machines/transport/".length, -3);
        const statements = f.text
          .split("\n")
          .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line) && line.trim() !== "");
        const barrel =
          name === "index"
            ? `export * from "@prismshadow/penguin-library-machine/transport";`
            : `export * from "@prismshadow/penguin-library-machine/transport/${name}";`;
        return statements.length !== 1 || statements[0]?.trim() !== barrel;
      })
      .map((f) => f.name);
    expect(offenders).toEqual([]);
  });
});
