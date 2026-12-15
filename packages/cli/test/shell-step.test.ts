/**
 * The CLI as a desktop shell runs it for its page (`PENGUIN_SHELL_STEP=1`, shell-step.ts),
 * through the real `cli()` with shipped fixture modules standing in for the generated list, as
 * cli-modules.test.ts does.
 *
 * - Asked with no words, it answers the shell steps the shipped commands declare, one command
 *   line each.
 * - A declared step runs, and the command learns it runs as a shell step, with the shell's server
 *   process when the shell passes one.
 * - Everything else is refused with one `not_a_shell_step` line and nothing runs: a sibling of the
 *   declared step under the same key, the key itself when it is not declared, a shipped command
 *   that declares no step, the CLI's own commands, help and the version.
 * - Without the variable, the same modules' commands run as ever and the shell step is unset.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CliModule } from "@prismshadow/penguin-core/cli";
import { cli } from "../src/index.js";

const shipped = vi.hoisted(() => ({
  list: [] as { package: string; load: () => Promise<CliModule> }[],
}));
vi.mock("../src/cli-modules.gen.js", () => ({ shippedCliModules: shipped.list }));

/** The SDK's decorators as a plugin's bundle carries them, by file URL from this checkout's build. */
const decorators = new URL("../../core/dist/kernel/index.js", import.meta.url).href;

interface Contribution {
  id: string;
  key: string;
  shellStep?: string[];
  register: string;
}

let scratch: string;
const files = new Map<string, string>();

/** Writes a built CLI module, lowered, whose default export carries its own table. */
function writeModule(name: string, contributions: Contribution[]): void {
  const cls = `${name.replace(/(^|-)(\w)/g, (_, _dash, c: string) => c.toUpperCase())}Command`;
  const pkg = `@penguinharness/${name}`;
  const entries = contributions.map(({ id, key, shellStep }) => ({
    id,
    key,
    summary: { en: `Run ${key}`, zh: `运行 ${key}` },
    ...(shellStep !== undefined ? { shellStep } : {}),
  }));
  const table = {
    ifaces: { [`${pkg}#${cls}`]: { name: cls, methods: {}, slots: {} } },
    types: {},
    modules: {
      [cls]: {
        name: cls,
        kind: "component",
        requires: {},
        provides: { [cls]: `${pkg}#${cls}` },
        contributes: { "ShippedCommandsModule.commands": entries },
        children: [],
      },
    },
  };
  const source = `
import { Bind, Component } from ${JSON.stringify(decorators)};
@Component({ contributes: { "ShippedCommandsModule.commands": ${JSON.stringify(entries)} } })
export class ${cls} {
${contributions.map((c, i) => `  @Bind(${JSON.stringify(c.id)}) c${i}!: unknown;`).join("\n")}
  setup() {
${contributions.map((c, i) => `    this.c${i} = { register: ${c.register} };`).join("\n")}
  }
}
export default { modules: [${cls}], ifaces: ${JSON.stringify(table)} };
`;
  const file = path.join(scratch, `${name}.mjs`);
  fs.writeFileSync(
    file,
    ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText,
  );
  files.set(name, pathToFileURL(file).href);
}

/**
 * `vault`, `vault open <file>` and `vault seal <file>`: each prints what ran and the shell step it
 * was handed. Only `vault open` is declared a shell step.
 */
const VAULT = `(node, ctx) => {
  const say = (what) => process.stdout.write(JSON.stringify({ ran: what, step: ctx.shellStep ?? null }) + "\\n");
  node.action(() => say("vault"));
  node.command("open").argument("<file>").option("--root <dir>").action((file, opts) => say("open " + file + " " + (opts.root ?? "")));
  node.command("seal").argument("<file>").action((file) => say("seal " + file));
}`;

beforeAll(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-shell-step-"));
  writeModule("vault", [{ id: "vault.cli", key: "vault", shellStep: ["open"], register: VAULT }]);
  writeModule("plain", [
    {
      id: "plain.cli",
      key: "plain",
      register: `(node) => node.action(() => process.stdout.write("plain ran\\n"))`,
    },
  ]);
});
afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

let stdout: string[];
let spies: { mockRestore(): void }[];
const priorEnv = { ...process.env };

beforeEach(() => {
  stdout = [];
  process.env.PENGUIN_LANG = "en";
  shipped.list.splice(
    0,
    shipped.list.length,
    ...["plain", "vault"].map((name) => ({
      package: `@penguinharness/${name}`,
      load: async () => ((await import(files.get(name)!)) as { default: CliModule }).default,
    })),
  );
  spies = [
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout.push(String(chunk));
      return true;
    }),
    vi.spyOn(process.stderr, "write").mockImplementation(() => true),
  ];
});
afterEach(() => {
  for (const spy of spies) spy.mockRestore();
  for (const key of ["PENGUIN_LANG", "PENGUIN_SHELL_STEP", "PENGUIN_SHELL_SERVER_PID"]) {
    if (priorEnv[key] === undefined) delete process.env[key];
    else process.env[key] = priorEnv[key];
  }
  shipped.list.length = 0;
});

/** `penguin <argv>` as a shell step: its exit code and the JSON lines it printed. */
async function step(
  argv: string[],
  serverPid?: number,
): Promise<{ code: number; lines: unknown[] }> {
  process.env.PENGUIN_SHELL_STEP = "1";
  if (serverPid !== undefined) process.env.PENGUIN_SHELL_SERVER_PID = String(serverPid);
  stdout.length = 0;
  const code = await cli(argv);
  const lines = stdout
    .join("")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
  return { code, lines };
}

const refused = { error: expect.objectContaining({ code: "not_a_shell_step" }) };

describe("the CLI run as a shell step", () => {
  it("answers the declared steps when asked with no words", async () => {
    const { code, lines } = await step([]);
    expect(code).toBe(0);
    expect(lines).toEqual([{ result: { steps: ["vault open"] } }]);
  });

  it("runs a declared step, which learns it is one and which server the shell runs", async () => {
    const { code, lines } = await step(["vault", "open", "/backups/a.tgz", "--root", "/r"], 4242);
    expect(code).toBe(0);
    expect(lines).toEqual([{ ran: "open /backups/a.tgz /r", step: { serverPid: 4242 } }]);
  });

  it("tells the step no server when the shell passes none", async () => {
    const { lines } = await step(["vault", "open", "/backups/a.tgz"]);
    expect(lines).toEqual([{ ran: "open /backups/a.tgz ", step: { serverPid: null } }]);
  });

  it.each([
    ["a sibling of the declared step", ["vault", "seal", "/backups/a.tgz"]],
    ["the key itself, which is not declared", ["vault"]],
    ["the key with an option", ["vault", "--root", "/r"]],
    ["a shipped command that declares no step", ["plain"]],
    ["one of the CLI's own commands", ["version"]],
    ["a word no command answers", ["nothing-here"]],
    ["help", ["--help"]],
    ["the version", ["--version"]],
  ])("refuses %s and runs nothing", async (_what, argv) => {
    const { code, lines } = await step(argv);
    expect(code).not.toBe(0);
    expect(lines).toEqual([refused]);
  });
});

describe("the same CLI run from a terminal", () => {
  it("runs every command of the modules, and none learns of a shell step", async () => {
    stdout.length = 0;
    expect(await cli(["vault", "seal", "/backups/a.tgz"])).toBe(0);
    expect(await cli(["plain"])).toBe(0);
    expect(stdout.join("")).toBe(
      `${JSON.stringify({ ran: "seal /backups/a.tgz", step: null })}\nplain ran\n`,
    );
  });
});
