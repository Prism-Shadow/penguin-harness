/**
 * Live enforcement against a real macOS host: real sandbox-exec, real spawns through
 * core's command sessions, real kernel denials.
 *
 * Host-gated — this suite can only run where Seatbelt exists, so it skips everywhere
 * else and profile.test.ts carries the deterministic coverage (unless PENGUIN_MUST_RUN
 * names it; see scripts/must-run.mjs). Written to be the exact
 * counterpart of the bwrap package's live suite, so the two backends are held to the
 * same behavioral bar.
 */
import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { CommandSessionManager, bundledRipgrepDir } from "@prismshadow/penguin-core";
import type { SandboxPolicy } from "@prismshadow/penguin-core/plugin";
import { canonicalPath, createSeatbeltProvider } from "../src/index.js";
import { mustRun } from "../../../scripts/must-run.mjs";

const ws = canonicalPath(mkdtempSync(path.join(tmpdir(), "penguin-seatbelt-live-")));
const outsideProbe = path.join(homedir(), `penguin-seatbelt-live-${process.pid}.txt`);
const provider = createSeatbeltProvider();

/** null = spawn unconfined; otherwise confine under this policy (workspaceRoot filled per spawn). */
let policy: Omit<SandboxPolicy, "workspaceRoot"> | null = null;

const cannotOpen = (() => {
  try {
    provider.confine(["true"], { mode: "read-only", workspaceRoot: ws });
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
})();
const usable = mustRun("sandbox-seatbelt", cannotOpen);

const mgr = new CommandSessionManager({
  confineSpawn: () => (argv, opts) =>
    policy === null
      ? { argv }
      : provider.confine(argv, { ...policy, workspaceRoot: canonicalPath(opts.workspaceDir) }),
  workspaceDir: ws,
});

async function run(cmd: string): Promise<{ code: number | null; out: string }> {
  const session = mgr.spawn({ cmd, cwd: ws });
  let out = "";
  for await (const chunk of session.collect(15000)) out += chunk;
  if (session.running) session.kill();
  return { code: session.exit?.code ?? null, out };
}

const DENIED = /operation not permitted|permission denied/i;

afterAll(() => {
  mgr.dispose();
  rmSync(ws, { recursive: true, force: true });
  rmSync(outsideProbe, { force: true });
});

describe.skipIf(!usable)("penguin-seatbelt live enforcement (host-gated)", () => {
  it("fs-write: the workspace is writable, the world outside it is not", async () => {
    policy = { mode: "workspace-write" };
    const inside = await run("echo confined-ok > inside.txt && cat inside.txt");
    expect(inside.code).toBe(0);
    expect(inside.out).toContain("confined-ok");

    const outside = await run(`echo leak > ${JSON.stringify(outsideProbe)} 2>&1; echo exit=$?`);
    expect(existsSync(outsideProbe)).toBe(false);
    expect(outside.out).toMatch(DENIED);
  });

  it("fs-write: reads outside the workspace still work, and read-only denies the workspace too", async () => {
    policy = { mode: "workspace-write" };
    expect((await run("head -c 1 /etc/hosts > /dev/null && echo READ_OK")).out).toContain(
      "READ_OK",
    );

    policy = { mode: "read-only" };
    const ro = await run("echo x > ro-probe.txt 2>&1; echo exit=$?");
    expect(existsSync(path.join(ws, "ro-probe.txt"))).toBe(false);
    expect(ro.out).toMatch(DENIED);
  });

  it("network: none blocks sockets and name resolution", async () => {
    // nslookup, not getent: this host-gated suite only ever runs on macOS, which has no
    // getent. The SAME probe first passes without the network dimension, so its later
    // failure is attributable to the sandbox rather than to a missing tool or DNS.
    const LOOKUP = "nslookup -timeout=2 github.com > /dev/null 2>&1; echo exit=$?";
    policy = { mode: "workspace-write" };
    expect((await run(LOOKUP)).out).toContain("exit=0");

    policy = { mode: "workspace-write", network: "none" };
    // Any socket at all is denied, so both a raw connect and a DNS lookup fail.
    expect((await run("nc -z -G 1 127.0.0.1 22 2>&1; echo exit=$?")).out).toMatch(/exit=[^0]/);
    expect((await run(LOOKUP)).out).toMatch(/exit=[^0]/);
  });

  it("mask-paths: a masked directory's secret is unreadable", async () => {
    const secretDir = mkdtempSync(path.join(homedir(), "penguin-seatbelt-secret-"));
    const secretFile = path.join(secretDir, "token.txt");
    writeFileSync(secretFile, "super-secret");
    try {
      policy = { mode: "workspace-write" };
      expect((await run(`cat ${JSON.stringify(secretFile)}`)).out).toContain("super-secret");

      policy = { mode: "workspace-write", maskPaths: [secretDir] };
      const masked = await run(`cat ${JSON.stringify(secretFile)} 2>&1`);
      expect(masked.out).not.toContain("super-secret");
      expect(masked.out).toMatch(DENIED);
    } finally {
      rmSync(secretDir, { recursive: true, force: true });
    }
  });

  it("bundled rg: a bare `rg` runs from the PATH fallback under read-only and workspace-write", async () => {
    // A login profile and vault whose PATH holds only a shell, so `rg` can come from nowhere
    // but the bundled directory core appends to the end of PATH.
    expect(bundledRipgrepDir()).not.toBeNull();
    const home = canonicalPath(mkdtempSync(path.join(tmpdir(), "penguin-seatbelt-rg-")));
    try {
      const shellOnly = path.join(home, ".shell-bin");
      mkdirSync(shellOnly);
      for (const tool of ["bash", "sh"]) symlinkSync(`/bin/${tool}`, path.join(shellOnly, tool));
      for (const rc of [".bash_profile", ".profile", ".zprofile"]) {
        writeFileSync(path.join(home, rc), `export PATH='${shellOnly}'\n`);
      }
      writeFileSync(path.join(home, "needle.txt"), "alpha\nbeta- bundled-needle -gamma\n");
      for (const mode of ["read-only", "workspace-write"] as const) {
        const confined = new CommandSessionManager({
          vault: { HOME: home, ZDOTDIR: home, PATH: shellOnly },
          confineSpawn: () => (argv, opts) =>
            provider.confine(argv, { mode, workspaceRoot: canonicalPath(opts.workspaceDir) }),
          workspaceDir: home,
        });
        try {
          const session = confined.spawn({
            cmd: "rg --no-config -n bundled-needle needle.txt",
            cwd: home,
          });
          let out = "";
          for await (const chunk of session.collect(15000)) out += chunk;
          if (session.running) session.kill();
          expect(out, mode).toContain("2:beta- bundled-needle -gamma");
        } finally {
          confined.dispose();
        }
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("the policy is read per spawn: dropping it lifts confinement on the next command", async () => {
    policy = null;
    const r = await run(`echo unconfined > ${JSON.stringify(outsideProbe)}; echo exit=$?`);
    expect(r.code).toBe(0);
    expect(existsSync(outsideProbe)).toBe(true);
    rmSync(outsideProbe, { force: true });
  });
});
