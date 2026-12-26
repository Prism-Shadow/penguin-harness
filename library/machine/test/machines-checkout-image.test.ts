/**
 * The pieces a source checkout's install image is made of, at their own boundaries — the
 * checkout the server finds itself in and the packer process it runs, both the machines
 * domain's own (@prismshadow/penguin-library-machine/checkout-image). The store a build is
 * laid down as is this server's own writer (hmr/pushed-build.ts), and its tests stay beside
 * it in packages/server/test/machines-checkout-image.test.ts.
 *
 * Scenarios:
 * - Given a module anywhere inside a checkout, the checkout is found; outside one, nothing is,
 *   and neither is another pnpm workspace the server was installed into, its own
 *   `scripts/deploy.mjs` included.
 * - Given the packer, its own narration reaches the caller and its output file is the build;
 *   given a packer that fails, the failure is told in its last lines, as words; given one that
 *   runs out of time, it is stopped whole, and nothing it started keeps running.
 * - Given a checkout cloned over https with a credential in its origin URL, the provenance a
 *   build records names the repository without it; a remote that holds no secret is recorded
 *   as it is.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deployPacker, findCheckout } from "@prismshadow/penguin-library-machine/checkout-image";
// @ts-expect-error — a plain .mjs build script, no declarations.
import { withoutCredentials } from "../../../scripts/build-git-stamp.mjs";
import { waitFor } from "./helpers/wait-for.js";

const temps: string[] = [];
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-checkout-image-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Processes a scenario started, stopped here should the scenario fail to stop them. */
const strays: number[] = [];
const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
afterEach(() => {
  vi.useRealTimers();
  for (const pid of strays.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Gone already.
    }
  }
});

describe("finding the checkout", () => {
  /** A pnpm workspace with a `scripts/deploy.mjs`, whose root package is named `name`. */
  const workspace = (name: string) => {
    const repo = temp();
    fs.writeFileSync(path.join(repo, "pnpm-workspace.yaml"), "packages: []\n");
    fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name, private: true }));
    fs.mkdirSync(path.join(repo, "scripts"));
    fs.writeFileSync(path.join(repo, "scripts", "deploy.mjs"), "");
    return repo;
  };

  it("is found from any depth inside it, and nothing is found outside one", () => {
    const repo = workspace("penguin-harness");
    const deep = path.join(repo, "packages", "server", "src", "machines");
    fs.mkdirSync(deep, { recursive: true });

    expect(findCheckout(deep)).toBe(repo);
    expect(findCheckout(path.join(repo, "packages", "desktop", "dist"))).toBe(repo);
    expect(findCheckout(temp())).toBeNull();
  });

  it("a server installed into another pnpm workspace never takes that workspace's deploy script for its packer", () => {
    // `pnpm add @prismshadow/penguin-cli` in a project of one's own: the server sits under the
    // project's node_modules, and the project's own scripts/deploy.mjs deploys something else.
    const project = workspace("my-app");
    const installed = path.join(
      project,
      "node_modules",
      ".pnpm",
      "@prismshadow+penguin-server@0.2.13",
      "node_modules",
      "@prismshadow",
      "penguin-server",
      "dist",
    );
    fs.mkdirSync(installed, { recursive: true });

    expect(findCheckout(installed)).toBeNull();
  });
});

describe("the packer", () => {
  /** A checkout whose packer is a stand-in script, run the way the real one is. */
  const checkoutWith = (script: string) => {
    const repo = temp();
    fs.mkdirSync(path.join(repo, "scripts"));
    fs.writeFileSync(path.join(repo, "scripts", "deploy.mjs"), script);
    return repo;
  };

  it("passes its own narration on, and leaves the build in the file it was given", async () => {
    const repo = checkoutWith(
      [
        'import fs from "node:fs";',
        'const out = process.argv[process.argv.indexOf("--out") + 1];',
        'console.log("[deploy] building the web dist…");',
        'console.log("vite building for production...");',
        'fs.writeFileSync(out, "the build");',
        'console.log("[deploy] wrote 2 bundles");',
      ].join("\n"),
    );
    const out = path.join(temp(), "build.gz");
    const lines: string[] = [];

    const packed = await deployPacker(repo)(out, (line) => lines.push(line));

    expect(packed).toEqual({ ok: true });
    expect(lines).toEqual(["building the web dist…", "wrote 2 bundles"]);
    expect(fs.readFileSync(out, "utf8")).toBe("the build");
  });

  it("a build that runs out of time is stopped whole: nothing it started keeps running", async () => {
    const pidFile = path.join(temp(), "helper.pid");
    const repo = checkoutWith(
      [
        'import { spawn } from "node:child_process";',
        'import fs from "node:fs";',
        // What pnpm or vite is to the real packer: a process it started, on its own output.
        "const helper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {",
        "  stdio: 'inherit',",
        "  windowsHide: true,",
        "});",
        `fs.writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));`,
        'console.log("[deploy] building the web dist…");',
        "setInterval(() => {}, 1000);",
      ].join("\n"),
    );
    // The time limit runs on this clock; the processes run on their own.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let building = () => {};
    const started = new Promise<void>((resolve) => {
      building = resolve;
    });
    const packed = deployPacker(repo)(path.join(temp(), "build.gz"), () => building());
    await started;
    const helper = Number(fs.readFileSync(pidFile, "utf8"));
    strays.push(helper);

    vi.runOnlyPendingTimers();
    vi.useRealTimers();

    expect(await packed).toMatchObject({ ok: false });
    await waitFor(() => !isRunning(helper), 5000);
  });

  it("a failed build is told in its last lines, as words — no terminal codes, no stack frames", async () => {
    const repo = checkoutWith(
      [
        'console.log("[deploy] building the web dist…");',
        'console.error("\\u001b[31merror during build:\\u001b[39m");',
        "console.error('Could not resolve entry module \"index.html\".');",
        'console.error("    at getRollupError (file:///repo/rollup/parseAst.js:317:41)");',
        'console.error("    at async Promise.all (index 0)");',
        'console.error("[deploy] Command failed: pnpm --filter @prismshadow/penguin-web build");',
        "process.exit(1);",
      ].join("\n"),
    );

    const packed = await deployPacker(repo)(path.join(temp(), "build.gz"), () => {});

    // What a person reads in the job and on the page: the reason, then what gave up.
    expect(packed).toEqual({
      ok: false,
      detail: [
        "building the web dist…",
        "error during build:",
        'Could not resolve entry module "index.html".',
        "Command failed: pnpm --filter @prismshadow/penguin-web build",
      ].join("\n"),
    });
  });
});

describe("the provenance a build records", () => {
  it.each([
    [
      "https://ghp_0000placeholder@github.com/Prism-Shadow/penguin-harness.git",
      "https://github.com/Prism-Shadow/penguin-harness.git",
    ],
    [
      "https://oauth2:token-placeholder@git.example.com/team/penguin-harness.git",
      "https://git.example.com/team/penguin-harness.git",
    ],
  ])("a remote cloned with a credential is recorded without it (%s)", (remote, recorded) => {
    expect(withoutCredentials(remote)).toBe(recorded);
  });

  it.each([
    "git@github.com:Prism-Shadow/penguin-harness.git",
    "ssh://git@github.com/Prism-Shadow/penguin-harness.git",
    "https://github.com/Prism-Shadow/penguin-harness.git",
  ])("a remote that holds no secret is recorded as it is (%s)", (remote) => {
    expect(withoutCredentials(remote)).toBe(remote);
  });
});
