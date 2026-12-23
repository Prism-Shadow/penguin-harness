/**
 * What a start of the CLI loads. Each module is parsed and evaluated before the command does
 * anything, on every invocation, and `penguin server` keeps a process that holds its own start
 * for as long as the server lives. One static import of the SDK's root brings in a thousand
 * modules, half a second and 120 MB, so the packages a start may load are listed here: the ones
 * a command needs only when it runs are imported in its action (`await import(…)`).
 *
 * - Given `penguin --help`, `penguin version`, `penguin run`, `penguin chat` and `penguin org`
 *   against a running server, and the process that watches over `penguin server`, when each has
 *   done its work, it has loaded no package but the listed ones: not the SDK, no provider's
 *   client, no schema checker. What it loaded is small: a listed package that brings a big file,
 *   such as a generated interface table, shows in the bytes.
 * - Given the CLI a hot push compiles into one file, the same holds for the modules it evaluates
 *   before a command runs.
 * - Given `penguin server`, the service it starts gets the memory arguments serve.test.ts measures.
 *
 * Runs the built CLI (as terminal-prompts.test.ts does), with a hook that notes each module. In
 * the pushed file there are no modules to note, so there the compiler says what the entry imports.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assistantText, partialText } from "@prismshadow/penguin-core";
import { pushBundleOptions } from "../../../scripts/push-bundle.mjs";
import { serviceNodeArgs } from "../src/commands/serve.js";
import { FakeServer } from "./fake-server.js";

const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(cliDir, "dist", "penguin.js");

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
 * The source a start may load, in bytes: room for a third more than it loads now. Parsing it
 * is part of every invocation, whoever wrote it.
 */
const START_BYTES = 2_000_000;

/**
 * Preloaded into the process under test: writes the URL of every module it loaded and the command
 * line of every process it started when it ends. A child is ended at once, so `penguin server` is
 * the watching process alone; the child would be a whole server, and is not what is asked about.
 */
const RECORDER = `
import { registerHooks } from "node:module";
import { subscribe } from "node:diagnostics_channel";
import fs from "node:fs";
const seen = { urls: [], children: [] };
registerHooks({ load(url, context, next) { seen.urls.push(url); return next(url, context); } });
subscribe("child_process", ({ process: child }) =>
  setImmediate(() => {
    seen.children.push(child.spawnargs);
    child.kill("SIGKILL");
  }),
);
process.on("exit", () => fs.writeFileSync(process.env.SEEN, JSON.stringify(seen)));
`;

/** The name in the package.json nearest above a file that has one. */
function packageOf(file: string): string {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, "package.json");
    if (fs.existsSync(manifest)) {
      const { name } = JSON.parse(fs.readFileSync(manifest, "utf8")) as { name?: string };
      if (name !== undefined) return name;
    }
    if (dir === path.dirname(dir)) return file;
  }
}

/** Only listed packages, and few bytes; a failure names what does not belong. */
function expectLightStart(files: readonly string[]): void {
  const packages = new Set(files.map(packageOf));
  expect(packages).toContain("@prismshadow/penguin-cli");
  expect([...packages].filter((name) => !START_PACKAGES.includes(name))).toEqual([]);

  const sizes = files.map((file) => ({ file, bytes: fs.statSync(file).size }));
  const heaviest = sizes.sort((a, b) => b.bytes - a.bytes).slice(0, 3);
  const total = sizes.reduce((sum, { bytes }) => sum + bytes, 0);
  expect(total, `the heaviest: ${JSON.stringify(heaviest, null, 2)}`).toBeLessThan(START_BYTES);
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
    server.addOrg({ orgId: "acme", name: "Acme" });
    ({ url, close: closeServer } = await server.listen());
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-start-modules-"));
  });
  afterEach(async () => {
    await closeServer();
    server.uninstall();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  /**
   * Runs the built CLI to its end: what it printed, the files it loaded, and the command lines it
   * started. With `typed`, that line is sent on stdin, and `/exit` once `shows` has come back.
   */
  async function start(
    args: string[],
    { shows, typed }: { shows: string; typed?: string },
  ): Promise<{ stdout: string; files: string[]; children: string[][] }> {
    const recorder = path.join(dir, "recorder.mjs");
    const seen = path.join(dir, "seen.json");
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
          SEEN: seen,
        },
        stdio: ["pipe", "pipe", "inherit"],
      },
    );
    let stdout = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      stdout += text;
      if (stdout.includes(shows) && !child.stdin.writableEnded) child.stdin.end("/exit\n");
    });
    if (typed === undefined) child.stdin.end();
    else child.stdin.write(`${typed}\n`);
    await new Promise((resolve) => child.on("close", resolve));
    const { urls, children } = JSON.parse(fs.readFileSync(seen, "utf8")) as {
      urls: string[];
      children: string[][];
    };
    const files = urls.filter((module) => module.startsWith("file:"));
    return { stdout, files: files.map((module) => fileURLToPath(module)), children };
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
      command: "penguin chat",
      args: () => ["chat", "--server", url],
      typed: "say hi",
      shows: "hello from the model",
    },
    {
      command: "penguin org",
      args: () => ["org", "ls", "--server", url],
      shows: "Acme",
    },
    {
      command: "the process that watches over penguin server",
      args: () => ["server", "--port", "7364"],
      shows: "",
    },
  ])(
    "$command loads the listed packages alone, and little of them",
    async ({ args, shows, typed }) => {
      const { stdout, files } = await start(args(), { shows, typed });

      expect(stdout).toContain(shows);
      expectLightStart(files);
    },
    30_000,
  );

  it("the CLI a hot push compiles evaluates as little before a command runs", async () => {
    const pushed = path.join(cliDir, "src", "index.ts");
    const esbuild = await import("esbuild");
    const { metafile } = await esbuild.build({
      ...pushBundleOptions(pushed, path.join(dir, "cli.mjs")),
      write: false,
      metafile: true,
    });
    const evaluated = new Set<string>();
    const evaluate = (input: string): void => {
      if (evaluated.has(input)) return;
      evaluated.add(input);
      for (const { path: imported, kind, external } of metafile.inputs[input]!.imports) {
        if (kind !== "dynamic-import" && external !== true) evaluate(imported);
      }
    };
    evaluate(path.relative(process.cwd(), pushed).split(path.sep).join("/"));

    expectLightStart([...evaluated].map((input) => path.resolve(input)));
  }, 60_000);

  it("penguin server starts the service with the arguments that keep its memory small", async () => {
    const { children } = await start(["server", "--port", "7364"], { shows: "" });

    expect(children).toHaveLength(1);
    const [node, ...args] = children[0]!;
    expect(node).toBe(process.execPath);
    expect(args.slice(0, args.indexOf(entry))).toEqual(serviceNodeArgs(undefined));
  }, 30_000);
});
