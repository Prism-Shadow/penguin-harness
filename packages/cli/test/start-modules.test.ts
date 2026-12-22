/**
 * What a start of the CLI loads. Each module is parsed and evaluated before the command does
 * anything, on every invocation, and `penguin server` keeps a process that holds its own start
 * for as long as the server lives. One static import of the SDK's root brings in a thousand
 * modules, half a second and 120 MB, so the packages a start may load are listed here: the ones
 * a command needs only when it runs are imported in its action (`await import(…)`).
 *
 * - Given `penguin --help`, `penguin version`, `penguin run` against a running server, and the
 *   process that watches over `penguin server`, when each has done its work, it has loaded no
 *   package but the listed ones: not the SDK, no provider's client, no schema checker.
 *
 * Runs the built CLI (as terminal-prompts.test.ts does), with a hook that notes each module.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assistantText, partialText } from "@prismshadow/penguin-core";
import { FakeServer } from "./fake-server.js";

const entry = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "dist",
  "penguin.js",
);

/** Every package a start may load, and why it is worth it. */
const START_PACKAGES = [
  "commander", // the command line itself
  "dotenv", // `.env` beside the caller, read before anything looks at the environment
  "@prismshadow/penguin-cli",
  "@prismshadow/penguin-core", // the light subpaths; the root would bring packages not listed here
  "@prismshadow/penguin-server", // `./cli`: the commands and the connection they share
  "@prismshadow/amsp", // the records a reply is made of
  "@prismshadow/a2ui", // rich blocks as text
  "@prismshadow/mmsp", // `./credentials`, a table without imports
  "fflate", // `penguin agent export|import`, in the server's `./cli`
  "tar", // `penguin plugin install <file.tgz>`, in the server's `./cli`
];

/**
 * Preloaded into the process under test: writes the URL of every module it loaded when it ends.
 * A child it starts is ended at once, so `penguin server` is the watching process alone; the
 * child would be a whole server, and is not what is asked about.
 */
const RECORDER = `
import { registerHooks } from "node:module";
import { subscribe } from "node:diagnostics_channel";
import fs from "node:fs";
const urls = [];
registerHooks({ load(url, context, next) { urls.push(url); return next(url, context); } });
subscribe("child_process", ({ process: child }) => setImmediate(() => child.kill("SIGKILL")));
process.on("exit", () => fs.writeFileSync(process.env.LOADED_MODULES, JSON.stringify(urls)));
`;

/** The name in the package.json nearest above a file that has one. */
function packageOf(url: string): string {
  for (let dir = path.dirname(fileURLToPath(url)); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, "package.json");
    if (fs.existsSync(manifest)) {
      const { name } = JSON.parse(fs.readFileSync(manifest, "utf8")) as { name?: string };
      if (name !== undefined) return name;
    }
    if (dir === path.dirname(dir)) return url;
  }
}

describe("what a start of the CLI loads", () => {
  let server: FakeServer;
  let url = "";
  let closeServer: () => Promise<void> = async () => {};
  let dir = "";

  beforeAll(() => {
    if (!fs.existsSync(entry)) {
      throw new Error(
        `${entry} is missing: build the CLI first (pnpm --filter @prismshadow/penguin-cli build)`,
      );
    }
  });
  beforeEach(async () => {
    server = new FakeServer();
    server.onTask = () => [
      partialText("start"),
      partialText("delta", "hello from the model"),
      partialText("stop"),
      assistantText("hello from the model"),
    ];
    ({ url, close: closeServer } = await server.listen());
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-start-modules-"));
  });
  afterEach(async () => {
    await closeServer();
    server.uninstall();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  /** Runs the built CLI to its end; what it printed and the packages it loaded. */
  async function start(args: string[]): Promise<{ stdout: string; packages: string[] }> {
    const recorder = path.join(dir, "recorder.mjs");
    const loaded = path.join(dir, "loaded.json");
    fs.writeFileSync(recorder, RECORDER);
    const child = spawn(
      process.execPath,
      ["--import", pathToFileURL(recorder).href, entry, ...args],
      {
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          HOME: dir,
          PENGUIN_HOME: path.join(dir, "home"),
          PENGUIN_LANG: "en",
          LOADED_MODULES: loaded,
        },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    let stdout = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => (stdout += text));
    await new Promise((resolve) => child.on("close", resolve));
    const urls = JSON.parse(fs.readFileSync(loaded, "utf8")) as string[];
    const files = urls.filter((module) => module.startsWith("file:"));
    return { stdout, packages: [...new Set(files.map(packageOf))] };
  }

  it.each([
    { command: "penguin --help", args: () => ["--help"], shows: "Usage: penguin" },
    { command: "penguin version", args: () => ["version"], shows: "v" },
    {
      command: "penguin run",
      args: () => ["run", "-m", "say hi", "--server", url],
      shows: "hello from the model",
    },
    {
      command: "the process that watches over penguin server",
      args: () => ["server", "--port", "7364"],
      shows: "",
    },
  ])(
    "$command loads the listed packages alone",
    async ({ args, shows }) => {
      const { stdout, packages } = await start(args());

      expect(stdout).toContain(shows);
      expect(packages).toContain("@prismshadow/penguin-cli");
      expect(packages.filter((name) => !START_PACKAGES.includes(name))).toEqual([]);
    },
    30_000,
  );
});
