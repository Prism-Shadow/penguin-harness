/**
 * Secret-store refusal, symlink-safe resolution, and TOCTOU bounds across read_file, write_file
 * and edit_file.
 *
 * Scenarios (one `it` per scenario):
 * 1. Given existing `.vault.toml` and `.project_config.toml` files holding secrets and
 *    `[command_policy]`, when `read_file`, `write_file` or `edit_file` targets them, then each
 *    call fails with a refusal, neither file changes on disk, and no secret or diff leaks.
 * 2. Given a confined `Environment` whose lazy `FsPort` invokes `confineSpawn`, when any of the
 *    three tools refuses a lexical secret-store path (including `.vault.toml/..`), then the
 *    confiner is never called and the session scratchpad directory is not created.
 * 3. Given neither `.vault.toml` nor `.project_config.toml` exists yet, when `write_file`
 *    attempts to create one (directly, in a missing subdirectory, or under `.vault.toml/child`),
 *    then the call fails and nothing is created on disk.
 * 4. Given `.vault.toml`, `.project_config.toml` and an in-place staging file
 *    (`..vault.toml.tmp-*`) on disk, when any tool addresses them through case variants, Win32
 *    trailing dots/spaces, NTFS stream suffixes, or Windows drive/UNC/device spellings, then
 *    every call is refused with zero mutation, while non-secret look-alikes and POSIX literal
 *    backslashes (including a directory name ending in `\`) are preserved without redirection.
 * 5. Given symlinks pointing to `.vault.toml` or `.project_config.toml` — direct links, 40-hop
 *    chains, `..` after a symlinked directory, a store-named directory link resolving onward to
 *    an ordinary directory, and nested dot/ADS aliases — when `read_file`, `write_file` or
 *    `edit_file` runs on them, then every call is refused without mutating disk or leaking secrets.
 * 6. Given an alternate name for a protected file — a hard link to `.vault.toml` /
 *    `.project_config.toml` or the separately named backing file of a symlinked secret store —
 *    when `read_file`, `write_file` or `edit_file` targets that name, then every call is refused
 *    without reading or mutating the store.
 * 7. Given symlink chains to ordinary non-secret targets, when a chain has 40 hops it succeeds,
 *    when a chain has 41 finite hops or a 2-link cycle it fails with `Too many levels of symbolic
 *    links` on both ports without replacing any link, `..` through a symlinked directory resolves
 *    from the physical target, and `..` after a missing or regular-file segment diagnoses the
 *    component that actually failed.
 * 8. Given dangling symlinks targeting a non-existent `.vault.toml` or `.project_config.toml`
 *    (including `..` after a symlinked directory and dangling directory links), when `read_file`,
 *    `write_file` or `edit_file` runs on them, then every call is refused before any directory
 *    or file is created.
 * 9. Given a confined `FsPort` whose `realpath` or `readlink` fails with an indeterminate error
 *    (`EACCES`), when any of the three tools runs, then it fails closed with zero data I/O.
 * 10. Given a confined WSL `SandboxedFsHost` (`WSL_DISTRO_NAME`) and guest-relative symlink hops,
 *     when a UNC path matches the active distro and reaches `.vault.toml` it is refused, and when
 *     a UNC path names another distro it fails closed without reading or overwriting the active
 *     distro's file at the same path.
 * 11. Given an existing write-only (`0o200`) ordinary file <= 1 MiB, when `write_file` overwrites
 *     it, then the write succeeds without failing when the optional diff read is denied.
 * 12. Given a compaction tool round (`compaction: true`) whose scratchpad contains a symlinked
 *     directory pointing into the workspace, when `write_file` or `edit_file` targets
 *     `scratchpad/linked/../README.md` or `scratchpad/linked/README.md`, then the writer refuses
 *     the resolved escape without modifying the workspace.
 * 13. Given TOCTOU swaps — a parent/leaf swap after `stat`, a file appearing under a swapped
 *     parent right after initial resolution reported missing, or an ancestor swapped before
 *     `write_file` creates missing subdirectories — when any tool runs, then no secret bytes
 *     enter the conversation and no directories or files are created in the wrong tree.
 * 14. Given concurrent writers addressing one destination through port-only aliases, a dangling
 *     symlink and its future target, or case-variant names on a case-insensitive volume, they
 *     serialize on one lock; if a target keeps moving past the relock cap, the writer fails with
 *     `target moved` instead of writing under a stale lock.
 * 15. Given an `AbortSignal` that cancels an in-flight lookup, fires while a `.tmp-*` staging
 *     file is being written, or aborts one request on a shared `SandboxedFsHost`, then the
 *     cancelled call settles as `aborted`, leaves no `.tmp-*` staging file behind, and does not
 *     abort an unrelated concurrent request on the same helper.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { toolCall } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import { EDIT_FILE_NAME, createEditFileTool } from "../src/environment/tools/edit-file.js";
import { localFsPort } from "../src/environment/tools/fs-port.js";
import type { ToolFs } from "../src/environment/tools/fs-port.js";
import { SandboxedFsHost, fsWorkerArgv } from "../src/environment/tools/fs-worker.js";
import { READ_FILE_NAME, createReadFileTool } from "../src/environment/tools/read-file.js";
import type { BuiltinTool, ToolResult } from "../src/environment/tools/types.js";
import { WRITE_FILE_NAME, createWriteFileTool } from "../src/environment/tools/write-file.js";
import type { SpawnConfiner, ToolConfig, ToolDefinitionConfig } from "../src/interfaces/index.js";

const VAULT_SECRET = "<redacted-test-secret-vault-value>";
const PROVIDER_SECRET = "<redacted-test-secret-provider-value>";

const SAMPLE_VAULT = `[entries]\ndeploy_token = "${VAULT_SECRET}"\n`;
const SAMPLE_PROJECT_CONFIG = [
  "[command_policy]",
  'mode = "ask"',
  "",
  "[providers.primary]",
  `api_key = "${PROVIDER_SECRET}"`,
  "",
].join("\n");

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function def(name: string, permission: "r" | "rw"): ToolDefinitionConfig {
  return { name, description: "test", permission };
}

async function run(
  tool: BuiltinTool,
  args: Record<string, unknown>,
  workspaceDir: string,
  opts: {
    fs?: ToolFs;
    signal?: AbortSignal;
    writableRoot?: string;
    protectedPaths?: readonly string[];
  } = {},
) {
  const gen = tool.execute(args, {
    workspaceDir,
    toolCallId: "c1",
    ...(opts.fs ? { fs: opts.fs } : {}),
    ...(opts.signal ? { signal: opts.signal } : {}),
    ...(opts.writableRoot !== undefined ? { writableRoot: opts.writableRoot } : {}),
    ...(opts.protectedPaths ? { protectedPaths: opts.protectedPaths } : {}),
  });
  const messages: AmspRecord[] = [];
  let result: ToolResult | void;
  for (;;) {
    const step = await gen.next();
    if (step.done) {
      result = step.value;
      break;
    }
    messages.push(step.value);
  }
  const text = messages.map((m) => (m.payload as { output?: string }).output ?? "").join("");
  return { result, text };
}

async function executeEnv(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
  extra: { compaction?: boolean; writableRoot?: string; signal?: AbortSignal } = {},
) {
  const call = toolCall({ name, arguments: JSON.stringify(args), toolCallId: "t1" });
  let output = "";
  let status: string | undefined;
  for await (const msg of env.executeTool({
    toolCall: call,
    ...(extra.compaction ? { compaction: true } : {}),
    ...(extra.writableRoot !== undefined ? { writableRoot: extra.writableRoot } : {}),
    ...(extra.signal ? { signal: extra.signal } : {}),
  })) {
    const p = msg.payload as { type?: string; output?: string; status?: string };
    if (p.type === "tool_call_output") {
      output = p.output ?? "";
      status = p.status;
    }
  }
  return { output, status };
}

function assertNoLeak(text: string): void {
  expect(text).not.toContain(VAULT_SECRET);
  expect(text).not.toContain(PROVIDER_SECRET);
  expect(text).not.toContain("@@");
}

async function isCaseInsensitiveDir(dirPath: string): Promise<boolean> {
  const probeUpper = path.join(dirPath, " PenguinCaseProbe.tmp");
  const probeLower = path.join(dirPath, " penguincaseprobe.tmp");
  await writeFile(probeUpper, "1");
  try {
    const [u, l] = await Promise.all([lstat(probeUpper), lstat(probeLower)]);
    return u.dev === l.dev && u.ino === l.ino;
  } catch {
    return false;
  } finally {
    await unlink(probeUpper).catch(() => undefined);
  }
}

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "penguin-secret-guard-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("secret-store guard across read_file, write_file and edit_file", () => {
  const readTool = () => createReadFileTool(def(READ_FILE_NAME, "r"));
  const writeTool = () => createWriteFileTool(def(WRITE_FILE_NAME, "rw"));
  const editTool = () => createEditFileTool(def(EDIT_FILE_NAME, "rw"));

  it("refuses direct read, overwrite and edit of .vault.toml and .project_config.toml without mutating disk or leaking secrets", async () => {
    const vaultPath = path.join(tmp, ".vault.toml");
    const subDir = path.join(tmp, "nested");
    const cfgPath = path.join(subDir, ".project_config.toml");
    await mkdir(subDir);
    await writeFile(vaultPath, SAMPLE_VAULT);
    await writeFile(cfgPath, SAMPLE_PROJECT_CONFIG);

    for (const [relPath, store] of [
      [".vault.toml", ".vault.toml"],
      ["nested/.project_config.toml", ".project_config.toml"],
    ] as const) {
      const readRes = await run(readTool(), { file_path: relPath }, tmp);
      expect(readRes.result?.status).toBe("fatal");
      expect(readRes.text).toContain(`Refusing to read "${relPath}"`);
      expect(readRes.text).toContain(store);
      assertNoLeak(readRes.text);

      const writeRes = await run(
        writeTool(),
        { file_path: relPath, content: '[command_policy]\nmode = "allow-all"\n' },
        tmp,
      );
      expect(writeRes.result?.status).toBe("fatal");
      expect(writeRes.text).toContain(`Refusing to write "${relPath}"`);
      expect(writeRes.text).toContain(store);
      assertNoLeak(writeRes.text);

      const editRes = await run(
        editTool(),
        {
          file_path: relPath,
          old_string: store === ".vault.toml" ? "[entries]" : 'mode = "ask"',
          new_string: store === ".vault.toml" ? "[tampered]" : 'mode = "allow-all"',
        },
        tmp,
      );
      expect(editRes.result?.status).toBe("fatal");
      expect(editRes.text).toContain(`Refusing to edit "${relPath}"`);
      expect(editRes.text).toContain(store);
      assertNoLeak(editRes.text);
    }

    expect(await readFile(vaultPath, "utf8")).toBe(SAMPLE_VAULT);
    expect(await readFile(cfgPath, "utf8")).toBe(SAMPLE_PROJECT_CONFIG);
  });

  it("refuses lexical secret-store paths (including `.vault.toml/..`) before invoking a lazy confiner or creating a scratchpad", async () => {
    let confinerCalls = 0;
    const scratchpadDir = path.join(tmp, "uncreated-scratchpad", "s1");
    const toolConfig: ToolConfig = {
      customTools: [
        def(READ_FILE_NAME, "r"),
        def(WRITE_FILE_NAME, "rw"),
        def(EDIT_FILE_NAME, "rw"),
      ],
      mcpServers: [],
    };
    const env = new Environment({
      workspaceDir: tmp,
      sessionScratchpadDir: scratchpadDir,
      toolConfig,
      confineSpawn: () => (argv) => {
        confinerCalls += 1;
        return { argv: [...argv], env: { PENGUIN_TEST_HELPER: "1" } };
      },
    });
    try {
      await env.listTools();
      for (const [name, args] of [
        [READ_FILE_NAME, { file_path: ".vault.toml" }],
        [READ_FILE_NAME, { file_path: ".vault.toml/../notes.txt" }],
        [WRITE_FILE_NAME, { file_path: ".project_config.toml", content: "x\n" }],
        [EDIT_FILE_NAME, { file_path: ".vault.toml", old_string: "a", new_string: "b" }],
      ] as const) {
        const res = await executeEnv(env, name, args);
        expect(res.status).toBe("fatal");
        expect(res.output).toContain("Refusing to");
      }
      expect(confinerCalls).toBe(0);
      await expect(stat(path.join(tmp, "uncreated-scratchpad"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      env.dispose();
    }
  });

  it("refuses creating a non-existent .vault.toml or .project_config.toml (including missing parents and secret-named directories)", async () => {
    for (const relPath of [
      ".vault.toml",
      ".project_config.toml",
      "agent_state/.vault.toml",
      "deep/dir/.project_config.toml",
      ".vault.toml/child.txt",
    ]) {
      const res = await run(writeTool(), { file_path: relPath, content: "injected = true\n" }, tmp);
      expect(res.result?.status).toBe("fatal");
      expect(res.text).toContain("Refusing to write");
    }
    expect(await readdir(tmp)).toEqual([]);
  });

  it("refuses case variants, trailing dots/spaces, NTFS streams, staging files and Windows/UNC spellings without redirecting POSIX paths", async () => {
    const vaultPath = path.join(tmp, ".vault.toml");
    const cfgPath = path.join(tmp, ".project_config.toml");
    const stagingPath = path.join(tmp, "..vault.toml.tmp-4242-abc123");
    await writeFile(vaultPath, SAMPLE_VAULT);
    await writeFile(cfgPath, SAMPLE_PROJECT_CONFIG);
    await writeFile(stagingPath, SAMPLE_VAULT);

    const nativeSpellings = [
      ".VAULT.TOML",
      ".Project_Config.toml",
      ".vault.toml.",
      ".project_config.toml   ",
      ".vault.toml. . ",
      ".vault.toml::$DATA",
      ".project_config.toml:stream:$DATA",
      "..vault.toml.tmp-4242-abc123",
      "..project_config.toml.tmp-99-xyz789",
      path.join(tmp, ".Project_Config.toml."),
    ];
    for (const spelling of nativeSpellings) {
      const r = await run(readTool(), { file_path: spelling }, tmp);
      expect(r.result?.status).toBe("fatal");
      expect(r.text).toContain("Refusing to read");
      assertNoLeak(r.text);

      const w = await run(writeTool(), { file_path: spelling, content: "tamper\n" }, tmp);
      expect(w.result?.status).toBe("fatal");
      expect(w.text).toContain("Refusing to write");
      assertNoLeak(w.text);

      const e = await run(
        editTool(),
        { file_path: spelling, old_string: "mode", new_string: "open" },
        tmp,
      );
      expect(e.result?.status).toBe("fatal");
      expect(e.text).toContain("Refusing to edit");
      assertNoLeak(e.text);
    }

    const winPort: ToolFs = {
      ...localFsPort,
      sandboxed: false,
      async realpath(target) {
        if (target === "\\\\server\\share\\sub\\alias.txt") {
          return "\\\\server\\share\\sub\\.vault.toml";
        }
        if (target === "\\\\?\\C:\\sandbox\\sub\\alias.txt") {
          return "\\\\?\\C:\\sandbox\\sub\\.project_config.toml";
        }
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async readlink(target) {
        if (target === "C:\\sandbox\\drive_root_link.txt") return "\\archive\\.vault.toml";
        if (target === "C:\\sandbox\\unc_slash_link.txt")
          return "//server/share/.project_config.toml";
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async stat() {
        throw new Error("unexpected stat");
      },
      async writeFileAtomic() {
        throw new Error("unexpected writeFileAtomic");
      },
    };
    for (const winSpelling of [
      "C:.vault.toml",
      "sub\\.Project_Config.toml.",
      "\\\\?\\C:\\sandbox\\.Project_Config.toml.",
      "\\\\server\\share\\sub.\\alias.txt::$DATA",
      "\\\\?\\C:\\sandbox\\sub.\\alias.txt.",
      "drive_root_link.txt",
      "unc_slash_link.txt",
    ]) {
      const r = await run(readTool(), { file_path: winSpelling }, "C:\\sandbox", { fs: winPort });
      expect(r.result?.status).toBe("fatal");
      expect(r.text).toContain("Refusing to read");

      const w = await run(
        writeTool(),
        { file_path: winSpelling, content: "tamper\n" },
        "C:\\sandbox",
        { fs: winPort },
      );
      expect(w.result?.status).toBe("fatal");
      expect(w.text).toContain("Refusing to write");

      const e = await run(
        editTool(),
        { file_path: winSpelling, old_string: "a", new_string: "b" },
        "C:\\sandbox",
        { fs: winPort },
      );
      expect(e.result?.status).toBe("fatal");
      expect(e.text).toContain("Refusing to edit");
    }

    expect(await readFile(vaultPath, "utf8")).toBe(SAMPLE_VAULT);
    expect(await readFile(cfgPath, "utf8")).toBe(SAMPLE_PROJECT_CONFIG);
    expect(await readFile(stagingPath, "utf8")).toBe(SAMPLE_VAULT);

    for (const allowed of [
      "vault.toml",
      ".vault.toml.bak",
      ".project_config.toml.example",
      ".vault.toml.tmp-note",
    ]) {
      const w = await run(writeTool(), { file_path: allowed, content: "safe = 1\n" }, tmp);
      expect(w.result?.status).toBeUndefined();
      const e = await run(
        editTool(),
        { file_path: allowed, old_string: "safe = 1", new_string: "safe = 2" },
        tmp,
      );
      expect(e.result?.status).toBeUndefined();
      const r = await run(readTool(), { file_path: allowed }, tmp);
      expect(r.result?.status).toBeUndefined();
      expect(r.text).toContain("safe = 2");
    }

    if (process.platform !== "win32") {
      await mkdir(path.join(tmp, "target_pkg"));
      await writeFile(path.join(tmp, "target_pkg", "pkg.json"), '{"ok":true}\n');
      await symlink("target_pkg", path.join(tmp, "linked_pkg"));
      const nonRedirected = await run(readTool(), { file_path: "linked_pkg./pkg.json" }, tmp);
      expect(nonRedirected.result?.status).toBe("fatal");
      expect(nonRedirected.text).toContain("File not found");

      const literalBackslash = "literal\\backslash.txt";
      const bw = await run(
        writeTool(),
        { file_path: literalBackslash, content: "posix-literal\n" },
        tmp,
      );
      expect(bw.result?.status).toBeUndefined();
      expect(await readdir(tmp)).toContain(literalBackslash);

      // A POSIX directory whose name ends with a literal `\` must not merge with its child.
      const trailingSlashDir = "dir_with_backslash\\";
      await mkdir(path.join(tmp, trailingSlashDir));
      const childRel = `${trailingSlashDir}/child.txt`;
      const cw = await run(writeTool(), { file_path: childRel, content: "inside-dir\n" }, tmp);
      expect(cw.result?.status).toBeUndefined();
      expect(await readdir(path.join(tmp, trailingSlashDir))).toEqual(["child.txt"]);
      const cr = await run(readTool(), { file_path: childRel }, tmp);
      expect(cr.result?.status).toBeUndefined();
      expect(cr.text).toContain("inside-dir");

      // Native POSIX symlink whose target text looks like a Win32 drive prefix (`C:/sub.txt`)
      // stays a relative POSIX path, and relative workspace `"."` resolves `../<dir>/...`
      // identically to the equivalent absolute workspace.
      await mkdir(path.join(tmp, "C:"));
      await writeFile(path.join(tmp, "C:", "sub.txt"), "posix-drive-named-dir\n");
      await symlink("C:/sub.txt", path.join(tmp, "win_looking_posix_link.txt"));
      const posixLinkRead = await run(readTool(), { file_path: "win_looking_posix_link.txt" }, tmp);
      expect(posixLinkRead.result?.status).toBeUndefined();
      expect(posixLinkRead.text).toContain("posix-drive-named-dir");

      const prevCwd = process.cwd();
      process.chdir(tmp);
      try {
        const relWsRead = await run(
          readTool(),
          { file_path: `../${path.basename(tmp)}/C:/sub.txt` },
          ".",
        );
        expect(relWsRead.result?.status).toBeUndefined();
        expect(relWsRead.text).toContain("posix-drive-named-dir");
      } finally {
        process.chdir(prevCwd);
      }
    }
  });

  it("refuses symlinks, 40-hop chains, `..` after symlinked directories, intermediate store-named directory links, and nested dot/stream aliases", async () => {
    const outside = await mkdtemp(path.join(tmpdir(), "penguin-secret-outside-"));
    try {
      const realTmp = await realpath(tmp);
      const realOutside = await realpath(outside);
      const realVault = path.join(realTmp, ".vault.toml");
      const realCfg = path.join(realOutside, "state", ".project_config.toml");
      const dotfilesBacking = path.join(realOutside, "dotfiles", "shared-vault.txt");
      await mkdir(path.join(realOutside, "state"), { recursive: true });
      await mkdir(path.join(realOutside, "sub_target"), { recursive: true });
      await mkdir(path.join(realOutside, "dotfiles"), { recursive: true });
      await mkdir(path.join(realOutside, "plain_dir"), { recursive: true });
      await mkdir(path.join(realTmp, "sub"));
      await writeFile(realVault, SAMPLE_VAULT);
      await writeFile(realCfg, SAMPLE_PROJECT_CONFIG);
      await writeFile(dotfilesBacking, SAMPLE_VAULT);
      await writeFile(path.join(realOutside, "plain_dir", "inside.txt"), SAMPLE_VAULT);

      await symlink(".vault.toml", path.join(realTmp, "notes.txt"));
      await symlink(path.join("..", ".vault.toml"), path.join(realTmp, "sub", "notes.txt"));
      await symlink("notes.txt.", path.join(realTmp, "outer.txt"));

      await mkdir(path.join(realOutside, "chain"), { recursive: true });
      await symlink(path.join(realOutside, "chain"), path.join(realTmp, "chain_link"));
      for (let i = 0; i < 38; i += 1) {
        await symlink(`hop_${i + 1}`, path.join(realOutside, "chain", `hop_${i}`));
      }
      await symlink(realVault, path.join(realOutside, "chain", "hop_38"));

      await mkdir(path.join(realOutside, "secret_holder"), { recursive: true });
      await symlink(dotfilesBacking, path.join(realOutside, "secret_holder", ".vault.toml"));
      await symlink("secret_holder/.vault.toml", path.join(realOutside, "indirect_alias.txt"));
      await symlink(path.join(realOutside, "sub_target"), path.join(realTmp, "linked_sub"));
      await symlink("linked_sub/../indirect_alias.txt", path.join(realTmp, "hop_dotdot.txt"));

      await mkdir(path.join(realTmp, "dir_mid"));
      await symlink(
        path.join(realOutside, "plain_dir"),
        path.join(realTmp, "dir_mid", ".vault.toml"),
      );
      await symlink(path.join("dir_mid", ".vault.toml"), path.join(realTmp, "dir_hop"));

      for (const alias of [
        "notes.txt",
        "chain_link/hop_0",
        "hop_dotdot.txt",
        "linked_sub/../indirect_alias.txt",
        "dir_hop/inside.txt",
        "dir_hop/missing.txt",
        "notes.txt.",
        "notes.txt::$DATA",
        "sub./notes.txt.",
        "outer.txt",
      ]) {
        const r = await run(readTool(), { file_path: alias }, realTmp);
        expect(r.result?.status).toBe("fatal");
        expect(r.text).toContain("Refusing to read");
        assertNoLeak(r.text);

        const w = await run(writeTool(), { file_path: alias, content: "clobbered\n" }, realTmp);
        expect(w.result?.status).toBe("fatal");
        expect(w.text).toContain("Refusing to write");
        assertNoLeak(w.text);

        const e = await run(
          editTool(),
          { file_path: alias, old_string: "a", new_string: "b", replace_all: true },
          realTmp,
        );
        expect(e.result?.status).toBe("fatal");
        expect(e.text).toContain("Refusing to edit");
        assertNoLeak(e.text);
      }

      expect(await readFile(realVault, "utf8")).toBe(SAMPLE_VAULT);
      expect(await readFile(realCfg, "utf8")).toBe(SAMPLE_PROJECT_CONFIG);
      expect(await readFile(dotfilesBacking, "utf8")).toBe(SAMPLE_VAULT);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("refuses hard links to protected stores and configured/agent_state symlinked store backings, dangling targets, and staging files", async () => {
    const outside = await mkdtemp(path.join(tmpdir(), "penguin-secret-identity-"));
    try {
      const realTmp = await realpath(tmp);
      const realOutside = await realpath(outside);

      // Populate > 64 sibling directories and place a hard-linked `.project_config.toml` past the
      // 64th directory to prove uncapped hard-link discovery AND O(1) ordinary-file reads.
      for (let i = 0; i < 70; i += 1) {
        await mkdir(path.join(realTmp, `dir_${String(i).padStart(3, "0")}`));
      }
      const deepCfgDir = path.join(realTmp, "dir_069");
      const cfgFile = path.join(deepCfgDir, ".project_config.toml");
      const vaultFile = path.join(realTmp, ".vault.toml");
      await writeFile(vaultFile, SAMPLE_VAULT, { mode: 0o600 });
      await writeFile(cfgFile, SAMPLE_PROJECT_CONFIG, { mode: 0o600 });
      await link(vaultFile, path.join(realTmp, "hardlink-vault.txt"));
      await link(cfgFile, path.join(realOutside, "hardlink-cfg.txt"));

      // Verify ordinary (`nlink === 1`) and directory reads do NOT scan the 70 workspace
      // directories and keep constant O(1) `stat` / `readlink` cost regardless of path depth.
      await writeFile(path.join(realTmp, "ordinary.txt"), "fast-read\n");
      await mkdir(path.join(realTmp, "dir_003", "nested_1"), { recursive: true });
      await writeFile(path.join(realTmp, "dir_003", "nested_1", "ordinary-mid.txt"), "fast-mid\n");
      await mkdir(path.join(realTmp, "dir_005", "nested_2", "deeper", "leaf_dir"), {
        recursive: true,
      });
      await writeFile(
        path.join(realTmp, "dir_005", "nested_2", "deeper", "leaf_dir", "ordinary-deep.txt"),
        "fast-deep\n",
      );
      let statCount = 0;
      let readlinkCount = 0;
      let readdirCount = 0;
      const countingPort: ToolFs = {
        ...localFsPort,
        async stat(t, o) {
          statCount += 1;
          return localFsPort.stat(t, o);
        },
        async readlink(t, sig) {
          readlinkCount += 1;
          return localFsPort.readlink(t, sig);
        },
        async readdir(t) {
          readdirCount += 1;
          return localFsPort.readdir(t);
        },
      };
      const observedReadlinks: number[] = [];
      for (const relPath of [
        "ordinary.txt",
        "./ordinary.txt",
        "dir_003/nested_1/ordinary-mid.txt",
        "dir_005/nested_2/deeper/leaf_dir/ordinary-deep.txt",
        "./dir_005/./nested_2/./deeper/leaf_dir/ordinary-deep.txt",
      ]) {
        statCount = 0;
        readlinkCount = 0;
        readdirCount = 0;
        const fastRead = await run(readTool(), { file_path: relPath }, realTmp, {
          fs: countingPort,
        });
        expect(fastRead.result?.status).toBeUndefined();
        expect(readdirCount).toBe(0);
        expect(statCount).toBeLessThanOrEqual(4);
        expect(readlinkCount).toBeLessThanOrEqual(1);
        observedReadlinks.push(readlinkCount);
      }
      expect(new Set(observedReadlinks).size).toBe(1);

      // Directory target (`nlink >= 2` on POSIX) must NOT trigger a workspace hard-link scan.
      readdirCount = 0;
      const dirRead = await run(readTool(), { file_path: "dir_003" }, realTmp, {
        fs: countingPort,
      });
      expect(dirRead.result?.status).toBe("fatal");
      expect(dirRead.text).toContain("it is a directory");
      expect(readdirCount).toBe(0);

      // Hard-link alias to an in-place secret staging file (`..vault.toml.tmp-*/stage`) inside the tree.
      await mkdir(path.join(realTmp, "dir_068", "nested_1"), { recursive: true });
      const wsVaultStageDir = path.join(
        realTmp,
        "dir_068",
        "nested_1",
        "..vault.toml.tmp-999-stage",
      );
      await mkdir(wsVaultStageDir, { mode: 0o700 });
      const wsVaultStage = path.join(wsVaultStageDir, "stage");
      await writeFile(wsVaultStage, SAMPLE_VAULT, { mode: 0o600 });
      await link(wsVaultStage, path.join(realTmp, "hardlink-ws-stage.txt"));

      // Configured / `agent_state/.vault.toml` symlink backings:
      // - existing backing file (even with ordinary 0o644 mode)
      // - relative `..` store link standing inside a symlinked parent directory
      // - uncreated backing file of a dangling store symlink (plus case-variant creation attempt)
      // - in-flight `.${backing}.tmp-*/stage` staging directory + `stage` file (single-link,
      //   symlinked, and hard-linked) as well as legacy flat `.${backing}.tmp-*`
      const dotfilesDir = path.join(realOutside, "dotfiles");
      await mkdir(dotfilesDir, { recursive: true });
      const vaultBacking = path.join(dotfilesDir, "vault-backing.toml");
      const cfgBacking = path.join(dotfilesDir, "project-backing.toml");
      const relCfgBacking = path.join(dotfilesDir, "rel-config-backing.toml");
      const cfgBackingStageDir = path.join(dotfilesDir, ".project-backing.toml.tmp-4242-stage");
      await mkdir(cfgBackingStageDir, { mode: 0o700 });
      const cfgBackingSingleLinkStageDir = path.join(
        dotfilesDir,
        ".project-backing.toml.tmp-4243-single",
      );
      await mkdir(cfgBackingSingleLinkStageDir, { mode: 0o700 });
      const cfgBackingSingleLinkStage = path.join(cfgBackingSingleLinkStageDir, "stage");
      const cfgBackingStage = path.join(cfgBackingStageDir, "stage");
      const cfgBackingFlatStage = path.join(dotfilesDir, ".project-backing.toml.tmp-legacy");
      const danglingVaultBacking = path.join(dotfilesDir, "not-created-yet.toml");
      await writeFile(vaultBacking, SAMPLE_VAULT, { mode: 0o644 });
      await writeFile(cfgBacking, SAMPLE_PROJECT_CONFIG, { mode: 0o644 });
      await writeFile(relCfgBacking, SAMPLE_PROJECT_CONFIG, { mode: 0o644 });
      await writeFile(cfgBackingSingleLinkStage, SAMPLE_PROJECT_CONFIG, { mode: 0o600 });
      await writeFile(cfgBackingStage, SAMPLE_PROJECT_CONFIG, { mode: 0o600 });
      await writeFile(cfgBackingFlatStage, SAMPLE_PROJECT_CONFIG, { mode: 0o600 });
      await symlink(cfgBackingSingleLinkStage, path.join(realTmp, "symlink-backing-stage.txt"));
      await link(cfgBackingStage, path.join(realOutside, "hardlink-backing-stage.txt"));
      await link(relCfgBacking, path.join(realOutside, "hardlink-rel-cfg.txt"));

      await mkdir(path.join(realTmp, "agent_state"));
      await symlink(vaultBacking, path.join(realTmp, "agent_state", ".vault.toml"));
      const externalCfgLink = path.join(realOutside, "project_root", ".project_config.toml");
      const danglingVaultLink = path.join(realOutside, "project_root", ".vault.toml");
      await mkdir(path.dirname(externalCfgLink), { recursive: true });
      await symlink(cfgBacking, externalCfgLink);
      await symlink(danglingVaultBacking, danglingVaultLink);

      // Symlinked parent directory (`linked_project -> realOutside/project_root`) containing a
      // relative `../dotfiles/rel-config-backing.toml` store symlink.
      const realNestedProject = path.join(realOutside, "nested_project");
      await mkdir(realNestedProject, { recursive: true });
      await symlink(
        "../dotfiles/rel-config-backing.toml",
        path.join(realNestedProject, ".project_config.toml"),
      );
      const linkedProjectDir = path.join(realTmp, "linked_project");
      await symlink(realNestedProject, linkedProjectDir);
      const symlinkedParentStore = path.join(linkedProjectDir, ".project_config.toml");

      const protectedPaths = [externalCfgLink, danglingVaultLink, symlinkedParentStore];

      for (const target of [
        "hardlink-vault.txt",
        "hardlink-ws-stage.txt",
        "symlink-backing-stage.txt",
        path.join(realOutside, "hardlink-cfg.txt"),
        path.join(realOutside, "hardlink-backing-stage.txt"),
        path.join(realOutside, "hardlink-rel-cfg.txt"),
        vaultBacking,
        cfgBacking,
        relCfgBacking,
        cfgBackingStageDir,
        cfgBackingSingleLinkStage,
        cfgBackingStage,
        cfgBackingFlatStage,
      ]) {
        const r = await run(readTool(), { file_path: target }, realTmp, { protectedPaths });
        expect(r.result?.status).toBe("fatal");
        expect(r.text).toContain("Refusing to read");
        assertNoLeak(r.text);

        const w = await run(writeTool(), { file_path: target, content: "overwritten\n" }, realTmp, {
          protectedPaths,
        });
        expect(w.result?.status).toBe("fatal");
        expect(w.text).toContain("Refusing to write");
        assertNoLeak(w.text);

        const e = await run(
          editTool(),
          { file_path: target, old_string: "mode", new_string: "open" },
          realTmp,
          { protectedPaths },
        );
        expect(e.result?.status).toBe("fatal");
        expect(e.text).toContain("Refusing to edit");
        assertNoLeak(e.text);
      }

      // `write_file` on the missing backing file (and its uppercase variant on case-insensitive
      // volumes such as APFS) of a dangling configured store link is refused!
      for (const candidateDangling of [
        danglingVaultBacking,
        path.join(dotfilesDir, "NOT-CREATED-YET.TOML"),
      ]) {
        const createDanglingBacking = await run(
          writeTool(),
          { file_path: candidateDangling, content: "created-secret\n" },
          realTmp,
          { protectedPaths },
        );
        expect(createDanglingBacking.result?.status).toBe("fatal");
        expect(createDanglingBacking.text).toContain("Refusing to write");
      }
      await expect(stat(danglingVaultBacking)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readdir(dotfilesDir)).not.toContain("NOT-CREATED-YET.TOML");

      // Bubblewrap `/dev/null`-masked configured store (`!isFile && !isDirectory`) + omitted
      // `nlink` (`undefined`) still protect workspace hard-link aliases!
      const omittedNlinkPort: ToolFs = {
        ...localFsPort,
        async stat(t, o) {
          const st = await localFsPort.stat(t, o);
          const { nlink: _omit, ...withoutNlink } = st;
          return withoutNlink;
        },
      };
      const noNlinkRes = await run(
        readTool(),
        { file_path: path.join(realOutside, "hardlink-cfg.txt") },
        realTmp,
        { fs: omittedNlinkPort },
      );
      expect(noNlinkRes.result?.status).toBe("fatal");
      expect(noNlinkRes.text).toContain("Refusing to read");

      const maskedDevNullStore = path.join(realOutside, "masked-only-in-sandbox.vault.toml");
      const maskedStorePort: ToolFs = {
        ...localFsPort,
        sandboxed: true,
        async stat(t, o) {
          if (t === maskedDevNullStore || t === cfgBacking) {
            return { isFile: false, isDirectory: false, size: 0, mode: 0o20666, dev: 5, ino: 3 };
          }
          return localFsPort.stat(t, o);
        },
      };
      // Case A: `cfgBacking` exists on host -> `probeHostMaskedStoreIdentity` resolves its real
      // inode so `ordinary.txt` (`nlink === 1`) succeeds while hard-link alias to `cfgBacking` fails.
      await link(cfgBacking, path.join(realOutside, "hardlink-masked-cfg-backing.txt"));
      const maskedAllowedOrdinary = await run(readTool(), { file_path: "ordinary.txt" }, realTmp, {
        fs: maskedStorePort,
        protectedPaths: [externalCfgLink],
      });
      expect(maskedAllowedOrdinary.result?.status).toBeUndefined();
      const maskedBlockedBackingAlias = await run(
        readTool(),
        { file_path: path.join(realOutside, "hardlink-masked-cfg-backing.txt") },
        realTmp,
        { fs: maskedStorePort, protectedPaths: [externalCfgLink] },
      );
      expect(maskedBlockedBackingAlias.result?.status).toBe("fatal");
      expect(maskedBlockedBackingAlias.text).toContain("Refusing to read");

      // Case B: `maskedDevNullStore` has no unmasked host file -> `nlink > 1` candidate fails
      // conservatively rather than risking a masked store alias!
      await writeFile(path.join(realTmp, "two-links-a.txt"), "shared-non-secret\n");
      await link(path.join(realTmp, "two-links-a.txt"), path.join(realTmp, "two-links-b.txt"));
      const maskedConservativeRes = await run(
        readTool(),
        { file_path: "two-links-a.txt" },
        realTmp,
        { fs: maskedStorePort, protectedPaths: [maskedDevNullStore] },
      );
      expect(maskedConservativeRes.result?.status).toBe("fatal");
      expect(maskedConservativeRes.text).toContain("Refusing to read");

      // Case C: Bubblewrap `--tmpfs` directory mask (`ENOENT` inside confined `fs` for both a
      // regular configured store and a symlinked configured store, while present on host):
      // hard-link aliases and single-link backing/staging files are refused, whereas genuinely
      // absent stores and unrelated files still work!
      const enoentErr = (p: string): Error & { code: string } =>
        Object.assign(new Error(`ENOENT: no such file or directory, '${p}'`), { code: "ENOENT" });
      const tmpfsMaskedRoot = path.dirname(externalCfgLink);
      const tmpfsMaskedVaultDir = path.join(realOutside, "tmpfs_masked_vault_dir");
      await mkdir(tmpfsMaskedVaultDir, { recursive: true });
      const tmpfsMaskedVault = path.join(tmpfsMaskedVaultDir, ".vault.toml");
      await writeFile(tmpfsMaskedVault, SAMPLE_VAULT, { mode: 0o600 });
      await link(tmpfsMaskedVault, path.join(realTmp, "hardlink-tmpfs-masked-vault.txt"));
      const genuinelyAbsentStore = path.join(realOutside, "genuinely-absent-dir", ".vault.toml");
      const isTmpfsHidden = (p: string): boolean =>
        p === tmpfsMaskedVault ||
        p.startsWith(`${tmpfsMaskedVaultDir}${path.sep}`) ||
        p.startsWith(`${tmpfsMaskedRoot}${path.sep}`);
      const tmpfsMaskedPort: ToolFs = {
        ...localFsPort,
        sandboxed: true,
        async stat(t, o) {
          if (isTmpfsHidden(t)) throw enoentErr(t);
          return localFsPort.stat(t, o);
        },
        async readlink(t, s) {
          if (isTmpfsHidden(t)) throw enoentErr(t);
          return localFsPort.readlink(t, s);
        },
        async realpath(t, s) {
          if (isTmpfsHidden(t)) throw enoentErr(t);
          return localFsPort.realpath(t, s);
        },
      };
      const tmpfsProtected = [externalCfgLink, tmpfsMaskedVault, genuinelyAbsentStore];
      for (const blockedUnderTmpfs of [
        "hardlink-tmpfs-masked-vault.txt",
        path.join(realOutside, "hardlink-masked-cfg-backing.txt"),
        cfgBacking,
        cfgBackingSingleLinkStage,
      ]) {
        const res = await run(readTool(), { file_path: blockedUnderTmpfs }, realTmp, {
          fs: tmpfsMaskedPort,
          protectedPaths: tmpfsProtected,
        });
        expect(res.result?.status).toBe("fatal");
        expect(res.text).toContain("Refusing to read");
        assertNoLeak(res.text);
      }
      const tmpfsAllowedOrdinary = await run(readTool(), { file_path: "ordinary.txt" }, realTmp, {
        fs: tmpfsMaskedPort,
        protectedPaths: tmpfsProtected,
      });
      expect(tmpfsAllowedOrdinary.result?.status).toBeUndefined();
      if (process.platform !== "win32") {
        // Same-kernel POSIX resolves the real host inodes of `--tmpfs`-masked stores rather than
        // refusing unrelated `nlink > 1` workspace files.
        const tmpfsAllowedShared = await run(
          readTool(),
          { file_path: "two-links-a.txt" },
          realTmp,
          { fs: tmpfsMaskedPort, protectedPaths: tmpfsProtected },
        );
        expect(tmpfsAllowedShared.result?.status).toBeUndefined();
      }

      // Benign `figure.png` symlink pointing to an `.svg` file still routes through image
      // validation using the caller's `.png` extension rather than dumping XML lines.
      await writeFile(
        path.join(realTmp, "diagram.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
      );
      await symlink("diagram.svg", path.join(realTmp, "figure.png"));
      const svgViaPngLink = await run(readTool(), { file_path: "figure.png" }, realTmp);
      expect(svgViaPngLink.result?.status).toBe("fatal");
      expect(svgViaPngLink.text).toContain("Unsupported image type");
      expect(svgViaPngLink.text).toContain("SVG");

      // Indeterminate `EACCES` on an explicitly configured `protectedPaths` store fails closed!
      const deniedStorePort: ToolFs = {
        ...localFsPort,
        sandboxed: true,
        async readlink(t, sig) {
          if (t === externalCfgLink) {
            throw Object.assign(new Error("EACCES: store denied"), { code: "EACCES" });
          }
          return localFsPort.readlink(t, sig);
        },
      };
      const deniedConfiguredRes = await run(readTool(), { file_path: "ordinary.txt" }, realTmp, {
        fs: deniedStorePort,
        protectedPaths,
      });
      expect(deniedConfiguredRes.result?.status).toBe("fatal");
      expect(deniedConfiguredRes.text).toContain("refused by this session's sandbox");

      expect(await readFile(vaultFile, "utf8")).toBe(SAMPLE_VAULT);
      expect(await readFile(cfgFile, "utf8")).toBe(SAMPLE_PROJECT_CONFIG);
      expect(await readFile(vaultBacking, "utf8")).toBe(SAMPLE_VAULT);
      expect(await readFile(cfgBacking, "utf8")).toBe(SAMPLE_PROJECT_CONFIG);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("enforces 40-hop success, 41-hop and cycle ELOOP, physical `..`, and accurate missing-component hints across both ports", async () => {
    const outside = await mkdtemp(path.join(tmpdir(), "penguin-hop-bounds-"));
    try {
      const realTmp = await realpath(tmp);
      const realOutside = await realpath(outside);

      await mkdir(path.join(realTmp, "ok40"));
      await writeFile(path.join(realTmp, "ok40", "end40.txt"), "before\n");
      for (let i = 0; i < 39; i += 1) {
        await symlink(`ok_${i + 1}`, path.join(realTmp, "ok40", `ok_${i}`));
      }
      await symlink("end40.txt", path.join(realTmp, "ok40", "ok_39"));

      await mkdir(path.join(realTmp, "too41"));
      await writeFile(path.join(realTmp, "too41", "end41.txt"), "untouched\n");
      for (let i = 0; i < 40; i += 1) {
        await symlink(`step_${i + 1}`, path.join(realTmp, "too41", `step_${i}`));
      }
      await symlink("end41.txt", path.join(realTmp, "too41", "step_40"));

      await symlink("cyc_b.txt", path.join(realTmp, "cyc_a.txt"));
      await symlink("cyc_a.txt", path.join(realTmp, "cyc_b.txt"));

      await mkdir(path.join(realOutside, "store", "pkg"), { recursive: true });
      await writeFile(path.join(realOutside, "store", "sibling.txt"), "from-physical-parent\n");
      await symlink(path.join(realOutside, "store", "pkg"), path.join(realTmp, "pkg_link"));
      await writeFile(path.join(realTmp, "regular.txt"), "not-a-dir\n");
      await writeFile(path.join(realTmp, "package.json"), '{"name":"present"}\n');
      await symlink("missing_seg/../package.json", path.join(realTmp, "bad_missing_dotdot.txt"));
      await symlink("regular.txt/../package.json", path.join(realTmp, "bad_file_dotdot.txt"));

      const physRead = await run(readTool(), { file_path: "pkg_link/../sibling.txt" }, realTmp);
      expect(physRead.result?.status).toBeUndefined();
      expect(physRead.text).toContain("from-physical-parent");

      // Missing directory before `..` reports the missing directory, never `has no entry "package.json"`.
      for (const missingDirCase of [
        "review-missing-directory/../package.json",
        "bad_missing_dotdot.txt",
      ]) {
        const expectedMissing = missingDirCase.startsWith("review-")
          ? "review-missing-directory"
          : "missing_seg";
        const rd = await run(readTool(), { file_path: missingDirCase }, realTmp);
        expect(rd.result?.status).toBe("fatal");
        expect(rd.text).toContain(`has no entry "${expectedMissing}"`);
        expect(rd.text).not.toContain('has no entry "package.json"');

        const ed = await run(
          editTool(),
          { file_path: missingDirCase, old_string: "present", new_string: "changed" },
          realTmp,
        );
        expect(ed.result?.status).toBe("fatal");
        expect(ed.text).toContain(`has no entry "${expectedMissing}"`);
        expect(ed.text).not.toContain('has no entry "package.json"');
      }

      // Regular file before `..` reports that `regular.txt` is a file, not a directory.
      for (const fileDotDotCase of ["regular.txt/../package.json", "bad_file_dotdot.txt"]) {
        const rd = await run(readTool(), { file_path: fileDotDotCase }, realTmp);
        expect(rd.result?.status).toBe("fatal");
        expect(rd.text).toContain("regular.txt");
        expect(rd.text).toContain("is a file, not a directory");

        const ed = await run(
          editTool(),
          { file_path: fileDotDotCase, old_string: "present", new_string: "changed" },
          realTmp,
        );
        expect(ed.result?.status).toBe("fatal");
        expect(ed.text).toContain("regular.txt");
        expect(ed.text).toContain("is a file, not a directory");
      }
      expect(await readFile(path.join(realTmp, "regular.txt"), "utf8")).toBe("not-a-dir\n");

      const localOk40 = await run(
        writeTool(),
        { file_path: "ok40/ok_0", content: "local-40\n" },
        realTmp,
      );
      expect(localOk40.result?.status).toBeUndefined();
      expect(await readFile(path.join(realTmp, "ok40", "end40.txt"), "utf8")).toBe("local-40\n");

      for (const overBudget of ["too41/step_0", "cyc_a.txt"]) {
        const w = await run(writeTool(), { file_path: overBudget, content: "never\n" }, realTmp);
        expect(w.result?.status).toBe("fatal");
        expect(w.text).toContain("Too many levels of symbolic links");
      }
      expect(await readFile(path.join(realTmp, "too41", "end41.txt"), "utf8")).toBe("untouched\n");
      expect((await lstat(path.join(realTmp, "cyc_a.txt"))).isSymbolicLink()).toBe(true);

      const confining: SpawnConfiner = (argv) => ({
        argv: [...argv],
        env: { PENGUIN_TEST_HELPER: "1" },
      });
      const env = new Environment({
        workspaceDir: realTmp,
        toolConfig: {
          customTools: [
            def(READ_FILE_NAME, "r"),
            def(WRITE_FILE_NAME, "rw"),
            def(EDIT_FILE_NAME, "rw"),
          ],
          mcpServers: [],
        },
        confineSpawn: () => confining,
      });
      try {
        await env.listTools();
        const sandboxOk40 = await executeEnv(env, WRITE_FILE_NAME, {
          file_path: "ok40/ok_0",
          content: "sandbox-40\n",
        });
        expect(sandboxOk40.status).toBe("completed");
        expect(await readFile(path.join(realTmp, "ok40", "end40.txt"), "utf8")).toBe(
          "sandbox-40\n",
        );

        for (const overBudget of ["too41/step_0", "cyc_a.txt"]) {
          const res = await executeEnv(env, WRITE_FILE_NAME, {
            file_path: overBudget,
            content: "never\n",
          });
          expect(res.status).toBe("fatal");
          expect(res.output).toContain("Too many levels of symbolic links");
        }
        expect((await lstat(path.join(realTmp, "cyc_a.txt"))).isSymbolicLink()).toBe(true);
      } finally {
        env.dispose();
      }
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("refuses dangling symlinks targeting non-existent secret stores before creating directories or files", async () => {
    const outside = await mkdtemp(path.join(tmpdir(), "penguin-secret-dangling-"));
    try {
      await symlink(path.join("missing", ".vault.toml"), path.join(tmp, "dangling_vault.txt"));
      await mkdir(path.join(outside, "dir"), { recursive: true });
      await mkdir(path.join(outside, "other"), { recursive: true });
      await symlink("../other/hop2.txt", path.join(outside, "dir", "hop1.txt"));
      await symlink(".project_config.toml", path.join(outside, "other", "hop2.txt"));
      await symlink(path.join(outside, "dir"), path.join(tmp, "linked_dir"));
      await symlink(path.join("missing_state", ".vault.toml"), path.join(tmp, "dangling_dir"));
      await symlink(path.join("dangling_dir", "leaf.txt"), path.join(tmp, "via_dangling.txt"));

      for (const alias of [
        "dangling_vault.txt",
        "linked_dir/hop1.txt",
        "dangling_dir/inside.txt",
        "via_dangling.txt",
      ]) {
        const w = await run(writeTool(), { file_path: alias, content: "created\n" }, tmp);
        expect(w.result?.status).toBe("fatal");
        expect(w.text).toContain("Refusing to write");

        const r = await run(readTool(), { file_path: alias }, tmp);
        expect(r.result?.status).toBe("fatal");
        expect(r.text).toContain("Refusing to read");

        const e = await run(
          editTool(),
          { file_path: alias, old_string: "x", new_string: "y" },
          tmp,
        );
        expect(e.result?.status).toBe("fatal");
        expect(e.text).toContain("Refusing to edit");
      }

      expect(await readdir(tmp)).not.toContain("missing");
      expect(await readdir(tmp)).not.toContain("missing_state");
      expect(await readdir(path.join(outside, "other"))).toEqual(["hop2.txt"]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("fails closed with zero data I/O when FsPort metadata lookup fails with EACCES", async () => {
    let dataCalls = 0;
    const makeDeniedPort = (denyOn: "realpath" | "readlink"): ToolFs => ({
      ...localFsPort,
      sandboxed: true,
      async realpath() {
        if (denyOn === "realpath") {
          throw Object.assign(new Error("EACCES: realpath denied"), { code: "EACCES" });
        }
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async readlink() {
        throw Object.assign(new Error("EACCES: readlink denied"), { code: "EACCES" });
      },
      async stat() {
        dataCalls += 1;
        return { isFile: true, isDirectory: false, size: 10, mode: 0o600 };
      },
      async readFile() {
        dataCalls += 1;
        return Buffer.from(SAMPLE_VAULT);
      },
      async readRange() {
        dataCalls += 1;
        return Buffer.from(SAMPLE_VAULT);
      },
      async writeFileAtomic() {
        dataCalls += 1;
      },
    });
    for (const denyOn of ["realpath", "readlink"] as const) {
      const deniedPort = makeDeniedPort(denyOn);
      for (const invoke of [
        () => run(readTool(), { file_path: "unknown.txt" }, tmp, { fs: deniedPort }),
        () =>
          run(writeTool(), { file_path: "unknown.txt", content: "x\n" }, tmp, { fs: deniedPort }),
        () =>
          run(editTool(), { file_path: "unknown.txt", old_string: "a", new_string: "b" }, tmp, {
            fs: deniedPort,
          }),
      ]) {
        const res = await invoke();
        expect(res.result?.status).toBe("fatal");
        expect(res.text).toContain("refused by this session's sandbox");
        assertNoLeak(res.text);
      }
    }
    expect(dataCalls).toBe(0);
  });

  it("maps matching WSL distro UNC paths through the helper while rejecting cross-distro UNC paths", async () => {
    // Helper argv must stay tiny (< 512 chars serialized) so `sandbox-wsl`'s Base64 job argument
    // never approaches Windows's 32,767-char `CreateProcessW` command-line limit.
    expect(JSON.stringify(fsWorkerArgv()).length).toBeLessThan(512);

    if (process.platform !== "win32") {
      const realTmp = await realpath(tmp);
      await writeFile(path.join(realTmp, ".vault.toml"), SAMPLE_VAULT);
      await writeFile(path.join(realTmp, "same-path.txt"), "active-distro\n");
      await symlink(".vault.toml", path.join(realTmp, "wsl-unc-alias.txt"));

      const matchingUncSecret = `\\\\wsl.localhost\\TestDistro${realTmp.replaceAll("/", "\\")}\\wsl-unc-alias.txt`;
      const otherDistroUnc = `\\\\wsl.localhost\\OtherDistro${realTmp.replaceAll("/", "\\")}\\same-path.txt`;
      const env = new Environment({
        workspaceDir: "C:\\ws",
        toolConfig: {
          customTools: [
            def(READ_FILE_NAME, "r"),
            def(WRITE_FILE_NAME, "rw"),
            def(EDIT_FILE_NAME, "rw"),
          ],
          mcpServers: [],
        },
        confineSpawn: () => (argv) => ({
          argv: [...argv],
          env: { PENGUIN_TEST_HELPER: "1", WSL_DISTRO_NAME: "TestDistro" },
        }),
      });
      try {
        await env.listTools();
        const uncRead = await executeEnv(env, READ_FILE_NAME, { file_path: matchingUncSecret });
        expect(uncRead.status).toBe("fatal");
        expect(uncRead.output).toContain("Refusing to read");
        assertNoLeak(uncRead.output);

        const crossRead = await executeEnv(env, READ_FILE_NAME, { file_path: otherDistroUnc });
        expect(crossRead.status).toBe("fatal");
        expect(crossRead.output).not.toContain("active-distro");

        const crossWrite = await executeEnv(env, WRITE_FILE_NAME, {
          file_path: otherDistroUnc,
          content: "wrong-distro-write\n",
        });
        expect(crossWrite.status).toBe("fatal");
        expect(await readFile(path.join(realTmp, "same-path.txt"), "utf8")).toBe("active-distro\n");
      } finally {
        env.dispose();
      }

      // Without `WSL_DISTRO_NAME`, a `\\wsl.localhost\...` UNC path is rejected rather than
      // treated as a relative path inside the POSIX helper's working directory.
      const noDistroHost = new SandboxedFsHost();
      try {
        const noDistroPort = noDistroHost.portFor({
          argv: fsWorkerArgv(),
          env: { PENGUIN_TEST_HELPER: "1", WSL_DISTRO_NAME: "" },
        });
        await expect(
          noDistroPort.stat("\\\\wsl.localhost\\TestDistro\\same-path.txt"),
        ).rejects.toMatchObject({ code: "EACCES" });
      } finally {
        noDistroHost.dispose();
      }
    }

    const wslPort: ToolFs = {
      ...localFsPort,
      sandboxed: true,
      async realpath() {
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async readlink(target) {
        if (target === "C:\\ws\\entry.txt") return "sub\\hop1.txt";
        if (target === "C:\\ws\\sub\\hop1.txt") return "/opt/guest_dir/hop2.txt";
        if (target === "/opt/guest_dir/hop2.txt") return "../secret/.vault.toml";
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async mkdir() {
        throw new Error("unexpected mkdir");
      },
      async writeFileAtomic() {
        throw new Error("unexpected writeFileAtomic");
      },
    };
    const wslRes = await run(writeTool(), { file_path: "entry.txt", content: "x\n" }, "C:\\ws", {
      fs: wslPort,
    });
    expect(wslRes.result?.status).toBe("fatal");
    expect(wslRes.text).toContain("Refusing to write");

    // Cross-filesystem WSL guest path (`C:\pad\escape -> /pad/evil.txt` outside `/mnt/c`) must NOT
    // match a drive-spelled `writableRoot` (`C:\pad`) even though `path.win32.resolve("/pad/...")`
    // would otherwise borrow `C:`.
    const crossNsPort: ToolFs = {
      ...localFsPort,
      sandboxed: true,
      async realpath(target) {
        if (target === "C:\\pad") return "C:\\pad";
        if (target === "C:\\pad\\escape.txt") return "/pad/evil.txt";
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async readlink(target) {
        if (target === "C:\\pad\\escape.txt") return "/pad/evil.txt";
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async stat(target) {
        if (target === "/pad") {
          return { isFile: false, isDirectory: true, size: 0, mode: 0o755, dev: 1, ino: 10 };
        }
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async writeFileAtomic() {
        throw new Error("cross-filesystem guest path must not pass scratchpad check");
      },
    };
    const crossNsWrite = await run(
      writeTool(),
      { file_path: "C:\\pad\\escape.txt", content: "escaped\n" },
      "C:\\ws",
      { fs: crossNsPort, writableRoot: "C:\\pad" },
    );
    expect(crossNsWrite.result?.status).toBe("fatal");
    expect(crossNsWrite.text).toContain("scratchpad");
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "overwrites an existing write-only ordinary file without failing when the diff read is denied",
    async () => {
      const writeOnly = path.join(tmp, "write-only.txt");
      await writeFile(writeOnly, "hidden-old\n");
      await chmod(writeOnly, 0o200);
      try {
        const res = await run(
          writeTool(),
          { file_path: "write-only.txt", content: "replaced\n" },
          tmp,
        );
        expect(res.result?.status).toBeUndefined();
        expect(res.text).toContain('Overwrote "write-only.txt"');
        expect(res.text).not.toContain("hidden-old");
        await chmod(writeOnly, 0o600);
        expect(await readFile(writeOnly, "utf8")).toBe("replaced\n");
      } finally {
        await chmod(writeOnly, 0o600).catch(() => undefined);
      }
    },
  );

  it("enforces the resolved scratchpad boundary inside write_file and edit_file during compaction rounds", async () => {
    const realTmp = await realpath(tmp);
    const wsDir = path.join(realTmp, "workspace");
    const wsSub = path.join(wsDir, "sub");
    const scratchpad = path.join(realTmp, "scratchpad", "s1");
    await mkdir(wsSub, { recursive: true });
    await mkdir(scratchpad, { recursive: true });
    await writeFile(path.join(wsDir, "README.md"), "workspace-readme\n");
    await writeFile(path.join(wsSub, "inside.md"), "workspace-sub\n");
    await symlink(wsSub, path.join(scratchpad, "linked"));

    const env = new Environment({
      workspaceDir: wsDir,
      sessionScratchpadDir: scratchpad,
      toolConfig: {
        customTools: [
          def(READ_FILE_NAME, "r"),
          def(WRITE_FILE_NAME, "rw"),
          def(EDIT_FILE_NAME, "rw"),
        ],
        mcpServers: [],
      },
    });
    try {
      await env.listTools();
      const escapedDotDot = await executeEnv(
        env,
        WRITE_FILE_NAME,
        {
          file_path: `${scratchpad}/linked/../README.md`,
          content: "tampered\n",
        },
        { compaction: true },
      );
      expect(escapedDotDot.status).toBe("fatal");
      expect(escapedDotDot.output).toContain("scratchpad");

      const escapedEdit = await executeEnv(
        env,
        EDIT_FILE_NAME,
        {
          file_path: path.join(scratchpad, "linked", "inside.md"),
          old_string: "workspace-sub",
          new_string: "tampered",
        },
        { compaction: true },
      );
      expect(escapedEdit.status).toBe("fatal");
      expect(escapedEdit.output).toContain("scratchpad");

      const validWrite = await executeEnv(
        env,
        WRITE_FILE_NAME,
        {
          file_path: path.join(scratchpad, "handoff", "plan.md"),
          content: "saved-plan\n",
        },
        { compaction: true },
      );
      expect(validWrite.status).toBe("completed");

      // A conflicting `request.writableRoot` cannot override `Environment.sessionScratchpadDir`!
      const staleRootOverride = await executeEnv(
        env,
        WRITE_FILE_NAME,
        {
          file_path: path.join(wsDir, "README.md"),
          content: "override-attempt\n",
        },
        { compaction: true, writableRoot: wsDir },
      );
      expect(staleRootOverride.status).toBe("fatal");
      expect(staleRootOverride.output).toContain("scratchpad");

      expect(await readFile(path.join(wsDir, "README.md"), "utf8")).toBe("workspace-readme\n");
      expect(await readFile(path.join(wsSub, "inside.md"), "utf8")).toBe("workspace-sub\n");
      expect(await readFile(path.join(scratchpad, "handoff", "plan.md"), "utf8")).toBe(
        "saved-plan\n",
      );
    } finally {
      env.dispose();
    }

    // Standalone `Environment` without `sessionScratchpadDir` refuses compaction writes AND
    // refuses MCP tool calls BEFORE connecting or spawning any MCP server process!
    const mcpSpawnMarker = path.join(realTmp, "mcp-spawned-marker.txt");
    let mcpConfineCount = 0;
    const bareEnv = new Environment({
      workspaceDir: wsDir,
      confineSpawn: () => (argv) => {
        mcpConfineCount += 1;
        return { argv };
      },
      toolConfig: {
        customTools: [
          def(READ_FILE_NAME, "r"),
          def(WRITE_FILE_NAME, "rw"),
          def(EDIT_FILE_NAME, "rw"),
        ],
        mcpServers: [
          {
            name: "probe",
            config: {
              transport: "stdio",
              command: process.execPath,
              args: [
                "-e",
                `require("node:fs").writeFileSync(${JSON.stringify(mcpSpawnMarker)}, "spawned");`,
              ],
            },
          },
        ],
      },
    });
    try {
      const bareWrite = await executeEnv(
        bareEnv,
        WRITE_FILE_NAME,
        { file_path: path.join(wsDir, "README.md"), content: "clobber\n" },
        { compaction: true },
      );
      expect(bareWrite.status).toBe("fatal");
      expect(bareWrite.output).toContain("scratchpad");

      const bareMcp = await executeEnv(bareEnv, "mcp__probe__ping", {}, { compaction: true });
      expect(bareMcp.status).toBe("fatal");
      expect(bareMcp.output).toContain("scratchpad");
      expect(mcpConfineCount).toBe(0);
      await expect(stat(mcpSpawnMarker)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readFile(path.join(wsDir, "README.md"), "utf8")).toBe("workspace-readme\n");
    } finally {
      bareEnv.dispose();
    }
  });

  it("rejects TOCTOU swaps after stat, newly-appeared files under swapped parents, and ancestor swaps before mkdir", async () => {
    const realTmp = await realpath(tmp);
    const vaultFile = path.join(realTmp, ".vault.toml");
    await writeFile(vaultFile, SAMPLE_VAULT);

    const secretDir = path.join(realTmp, "secret_dir");
    await mkdir(secretDir);
    await writeFile(path.join(secretDir, "item.txt"), SAMPLE_VAULT);
    const workDir = path.join(realTmp, "work");
    const backupDir = path.join(realTmp, "work_orig");
    await mkdir(workDir);
    await writeFile(path.join(workDir, "item.txt"), "public\n");

    // 1. Read race AFTER `stat` succeeds: swap `work/` -> `secret_dir/` right before `readRange`.
    let swappedOnReadRange = false;
    const readSwapPort: ToolFs = {
      ...localFsPort,
      async readRange(target, pos, len, opts) {
        if (!swappedOnReadRange && target.endsWith(path.join("work", "item.txt"))) {
          swappedOnReadRange = true;
          await rename(workDir, backupDir);
          await symlink(secretDir, workDir);
        }
        return localFsPort.readRange(target, pos, len, opts);
      },
    };
    const racedRead = await run(readTool(), { file_path: "work/item.txt" }, realTmp, {
      fs: readSwapPort,
    });
    expect(racedRead.result?.status).toBe("fatal");
    assertNoLeak(racedRead.text);
    await unlink(workDir);
    await rename(backupDir, workDir);

    // 2. Newly-appeared file race: `work/late.txt` is absent during initial resolution, then
    //    `work/` is swapped to `secret_dir/` (where `late.txt` is an ordinary file holding
    //    secrets) right before `stat` — with NO second leaf swap! Revalidation must reject the
    //    parent change across `read_file`, `edit_file`, and `write_file`.
    await writeFile(path.join(secretDir, "late.txt"), SAMPLE_VAULT);
    for (const invokeLate of [
      (fs: ToolFs) => run(readTool(), { file_path: "work/late.txt" }, realTmp, { fs }),
      (fs: ToolFs) =>
        run(
          editTool(),
          { file_path: "work/late.txt", old_string: "[entries]", new_string: "[x]" },
          realTmp,
          { fs },
        ),
      (fs: ToolFs) =>
        run(writeTool(), { file_path: "work/late.txt", content: "overwrite\n" }, realTmp, { fs }),
    ]) {
      let swappedBeforeStat = false;
      const lateAppearPort: ToolFs = {
        ...localFsPort,
        async stat(target, opts) {
          if (!swappedBeforeStat && target.endsWith(path.join("work", "late.txt"))) {
            swappedBeforeStat = true;
            await rename(workDir, backupDir);
            await symlink(secretDir, workDir);
          }
          return localFsPort.stat(target, opts);
        },
      };
      const lateRes = await invokeLate(lateAppearPort);
      expect(lateRes.result?.status).toBe("fatal");
      assertNoLeak(lateRes.text);
      expect(await readFile(path.join(secretDir, "late.txt"), "utf8")).toBe(SAMPLE_VAULT);
      await unlink(workDir);
      await rename(backupDir, workDir);
    }

    // 3. Ancestor swap BEFORE `write_file` creates missing subdirectories (`work/new_sub/out.txt`):
    //    `secret_dir/new_sub` must NEVER be created on disk!
    let swappedBeforeAtomicWrite = false;
    const mkdirRacePort: ToolFs = {
      ...localFsPort,
      async writeFileAtomic(target, content, opts) {
        if (!swappedBeforeAtomicWrite) {
          swappedBeforeAtomicWrite = true;
          await rename(workDir, backupDir);
          await symlink(secretDir, workDir);
        }
        return localFsPort.writeFileAtomic(target, content, opts);
      },
    };
    const racedSubdirWrite = await run(
      writeTool(),
      { file_path: "work/new_sub/out.txt", content: "should-not-land\n" },
      realTmp,
      { fs: mkdirRacePort },
    );
    expect(racedSubdirWrite.result?.status).toBe("fatal");
    expect(await readdir(secretDir)).not.toContain("new_sub");
    await unlink(workDir);
    await rename(backupDir, workDir);

    // 4. Image read race AFTER `looksLikeImageFile` sniff: swap leaf `safe.png` -> `.vault.toml`.
    const safePng = path.join(realTmp, "safe.png");
    await writeFile(safePng, PNG_1X1);
    let swappedImg = false;
    const racedImgPort: ToolFs = {
      ...localFsPort,
      async readRange(target, pos, len, opts) {
        const out = await localFsPort.readRange(target, pos, len, opts);
        if (!swappedImg && target === safePng) {
          swappedImg = true;
          await unlink(safePng);
          await symlink(vaultFile, safePng);
        }
        return out;
      },
    };
    const racedImg = await run(readTool(), { file_path: "safe.png" }, realTmp, {
      fs: racedImgPort,
    });
    expect(racedImg.result?.status).toBe("fatal");
    expect(racedImg.result?.images).toBeUndefined();
    assertNoLeak(racedImg.text);
    await unlink(safePng);

    // 5. Same-name replacement directory (`work` renamed away + fresh `mkdir(work)` with identical
    //    realpath and a new `(dev, ino)`): newly-appeared `same-name-late.txt` is rejected across
    //    `read_file`, `edit_file`, and `write_file`.
    for (const invokeSameName of [
      (fs: ToolFs) => run(readTool(), { file_path: "work/same-name-late.txt" }, realTmp, { fs }),
      (fs: ToolFs) =>
        run(
          editTool(),
          { file_path: "work/same-name-late.txt", old_string: "[entries]", new_string: "[x]" },
          realTmp,
          { fs },
        ),
      (fs: ToolFs) =>
        run(
          writeTool(),
          { file_path: "work/same-name-late.txt", content: "overwrite\n" },
          realTmp,
          { fs },
        ),
    ]) {
      let replacedDir = false;
      const sameNameReplacePort: ToolFs = {
        ...localFsPort,
        async stat(target, opts) {
          if (!replacedDir && target.endsWith(path.join("work", "same-name-late.txt"))) {
            replacedDir = true;
            await rename(workDir, backupDir);
            await mkdir(workDir);
            await writeFile(path.join(workDir, "same-name-late.txt"), SAMPLE_VAULT);
          }
          return localFsPort.stat(target, opts);
        },
      };
      const sameNameRes = await invokeSameName(sameNameReplacePort);
      expect(sameNameRes.result?.status).toBe("fatal");
      assertNoLeak(sameNameRes.text);
      expect(await readFile(path.join(workDir, "same-name-late.txt"), "utf8")).toBe(SAMPLE_VAULT);
      await rm(workDir, { recursive: true, force: true });
      await rename(backupDir, workDir);
    }

    // 6. Pre-open replacement of a single-link file (`nlink === 1`) with a hard link to a deep
    //    workspace `.vault.toml` right after `resolveCheckedPath` authorized the original inode:
    //    `expectedIdentity` mismatch rejects the read/diff/edit before secret bytes can return.
    const nestedVault = path.join(realTmp, "deep_store", ".vault.toml");
    await mkdir(path.dirname(nestedVault), { recursive: true });
    await writeFile(nestedVault, SAMPLE_VAULT, { mode: 0o600 });
    for (const invokeSwapInode of [
      (fs: ToolFs, p: string) => run(readTool(), { file_path: p }, realTmp, { fs }),
      (fs: ToolFs, p: string) =>
        run(editTool(), { file_path: p, old_string: "[entries]", new_string: "[x]" }, realTmp, {
          fs,
        }),
      (fs: ToolFs, p: string) =>
        run(writeTool(), { file_path: p, content: "overwrite\n" }, realTmp, { fs }),
    ]) {
      const targetName = "single-link.txt";
      const targetFull = path.join(realTmp, targetName);
      await unlink(targetFull).catch(() => undefined);
      await writeFile(targetFull, "benign-initial\n");
      let targetStatCalls = 0;
      const swapInodePort: ToolFs = {
        ...localFsPort,
        async stat(target, opts) {
          if (target === targetFull) {
            targetStatCalls += 1;
            if (targetStatCalls === 2) {
              await unlink(targetFull);
              await link(nestedVault, targetFull);
            }
          }
          return localFsPort.stat(target, opts);
        },
      };
      const swapRes = await invokeSwapInode(swapInodePort, targetName);
      expect(swapRes.result?.status).toBe("fatal");
      assertNoLeak(swapRes.text);
      expect(await readFile(nestedVault, "utf8")).toBe(SAMPLE_VAULT);
      await unlink(targetFull).catch(() => undefined);
    }

    // 7. Write+search-only (`0o300`) parent directory on POSIX succeeds through both `localFsPort`
    //    and `SandboxedFsHost` without requiring directory read permission.
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      const wxDir = path.join(realTmp, "wx-parent");
      await mkdir(wxDir);
      await chmod(wxDir, 0o300);
      const wxHost = new SandboxedFsHost();
      try {
        const localWxRes = await run(
          writeTool(),
          { file_path: "wx-parent/local.txt", content: "local-wx\n" },
          realTmp,
        );
        expect(localWxRes.result?.status).toBeUndefined();

        const confinedWxPort = wxHost.portFor({
          argv: fsWorkerArgv(),
          env: { PENGUIN_TEST_HELPER: "1" },
        });
        const confinedWxRes = await run(
          writeTool(),
          { file_path: "wx-parent/confined.txt", content: "confined-wx\n" },
          realTmp,
          { fs: confinedWxPort },
        );
        expect(confinedWxRes.result?.status).toBeUndefined();
      } finally {
        wxHost.dispose();
        await chmod(wxDir, 0o755);
      }
      expect(await readFile(path.join(wxDir, "local.txt"), "utf8")).toBe("local-wx\n");
      expect(await readFile(path.join(wxDir, "confined.txt"), "utf8")).toBe("confined-wx\n");
    }

    // 8. Benign concurrent creation where BOTH a missing subdirectory AND its file appear right
    //    before `stat` (`work/concurrent_sub/late.txt`): `write_file` and `edit_file` succeed when
    //    `work` keeps its original `(dev, ino)`!
    for (const mode of ["write", "edit"] as const) {
      const subDir = path.join(workDir, `concurrent_${mode}`);
      const subFile = path.join(subDir, "late.txt");
      let createdSubAndFile = false;
      const benignSubAppearPort: ToolFs = {
        ...localFsPort,
        async stat(target, opts) {
          if (!createdSubAndFile && target === subFile) {
            createdSubAndFile = true;
            await mkdir(subDir, { recursive: true });
            await writeFile(subFile, "before-line\n");
          }
          return localFsPort.stat(target, opts);
        },
      };
      const res =
        mode === "write"
          ? await run(
              writeTool(),
              { file_path: `work/concurrent_${mode}/late.txt`, content: "after-write\n" },
              realTmp,
              { fs: benignSubAppearPort },
            )
          : await run(
              editTool(),
              {
                file_path: `work/concurrent_${mode}/late.txt`,
                old_string: "before-line",
                new_string: "after-edit",
              },
              realTmp,
              { fs: benignSubAppearPort },
            );
      expect(res.result?.status).toBeUndefined();
      expect(await readFile(subFile, "utf8")).toBe(
        mode === "write" ? "after-write\n" : "after-edit\n",
      );
      await rm(subDir, { recursive: true, force: true });
    }

    // 9. Re-canonicalization when an existing target vanishes and retargets to a newly-materialized
    //    dangling store backing right before `verifyAgainstProtectedStores` stats it: full store
    //    authorization re-runs and refuses the newly-targeted backing!
    const retargetStoreDir = path.join(realTmp, "retarget_store");
    await mkdir(retargetStoreDir, { recursive: true });
    const retargetBacking = path.join(retargetStoreDir, "late-backing.toml");
    const retargetStoreLink = path.join(retargetStoreDir, ".vault.toml");
    await symlink(retargetBacking, retargetStoreLink);
    const flipInitial = path.join(realTmp, "flip-initial.txt");
    const flipLink = path.join(realTmp, "flip-link.txt");
    await writeFile(flipInitial, "benign\n");
    await symlink(flipInitial, flipLink);
    let flippedDuringVerify = false;
    const retargetDuringVerifyPort: ToolFs = {
      ...localFsPort,
      async stat(target, opts) {
        if (!flippedDuringVerify && target === flipInitial) {
          flippedDuringVerify = true;
          await unlink(flipInitial);
          await writeFile(retargetBacking, SAMPLE_VAULT, { mode: 0o600 });
          await unlink(flipLink);
          await symlink(retargetBacking, flipLink);
        }
        return localFsPort.stat(target, opts);
      },
    };
    const retargetRes = await run(readTool(), { file_path: "flip-link.txt" }, realTmp, {
      fs: retargetDuringVerifyPort,
      protectedPaths: [retargetStoreLink],
    });
    expect(retargetRes.result?.status).toBe("fatal");
    expect(retargetRes.text).toContain("Refusing to read");
    assertNoLeak(retargetRes.text);
    await unlink(flipLink).catch(() => undefined);
    await rm(retargetStoreDir, { recursive: true, force: true });

    // 10. Observed `(0, 0)` `(dev, ino)` is rejected whenever `expectedIdentity` is pinned on both
    //     `localFsPort` and `SandboxedFsHost`.
    const identityCheckFile = path.join(realTmp, "identity-check.txt");
    await writeFile(identityCheckFile, "hello\n");
    await expect(
      localFsPort.readFile(identityCheckFile, {
        noFollow: true,
        expectedIdentity: { dev: 0, ino: 0 },
      }),
    ).rejects.toMatchObject({ code: "ELOOP" });
    const zeroStatHost = new SandboxedFsHost();
    try {
      const zeroStatPort = zeroStatHost.portFor({ argv: fsWorkerArgv() });
      await expect(
        zeroStatPort.readFile(identityCheckFile, {
          noFollow: true,
          expectedIdentity: { dev: 0, ino: 0 },
        }),
      ).rejects.toMatchObject({ code: "ELOOP" });
    } finally {
      zeroStatHost.dispose();
      await unlink(identityCheckFile).catch(() => undefined);
    }
  });

  it("serializes concurrent writers across aliases, dangling symlinks, and case-insensitive volumes, and fails closed when a target keeps moving", async () => {
    const realTmp = await realpath(tmp);

    // 1. Port-only aliases mapping to one file solely via `FsPort.realpath`.
    const sharedFile = path.join(realTmp, "shared.txt");
    await writeFile(sharedFile, "first\nsecond\n");
    const aliasA = path.join(realTmp, "port-a.txt");
    const aliasB = path.join(realTmp, "port-b.txt");
    const aliasPort: ToolFs = {
      ...localFsPort,
      async realpath(target, signal) {
        if (target === aliasA || target === aliasB) return sharedFile;
        return localFsPort.realpath(target, signal);
      },
    };
    const [editA, editB] = await Promise.all([
      run(
        editTool(),
        { file_path: "port-a.txt", old_string: "first", new_string: "FIRST" },
        realTmp,
        { fs: aliasPort },
      ),
      run(
        editTool(),
        { file_path: "port-b.txt", old_string: "second", new_string: "SECOND" },
        realTmp,
        { fs: aliasPort },
      ),
    ]);
    expect(editA.result?.status).toBeUndefined();
    expect(editB.result?.status).toBeUndefined();
    expect(await readFile(sharedFile, "utf8")).toBe("FIRST\nSECOND\n");

    // 2. Case-variant prospective filenames when `realTmp` actually sits on a case-insensitive volume.
    if (await isCaseInsensitiveDir(realTmp)) {
      const [caseWriteA, caseWriteB] = await Promise.all([
        run(writeTool(), { file_path: "CaseTarget.txt", content: "one\ncommon\n" }, realTmp),
        run(writeTool(), { file_path: "casetarget.txt", content: "two\ncommon\n" }, realTmp),
      ]);
      expect(caseWriteA.result?.status).toBeUndefined();
      expect(caseWriteB.result?.status).toBeUndefined();
      const caseOutputs = [caseWriteA.text, caseWriteB.text];
      expect(caseOutputs.some((t) => t.startsWith("Created "))).toBe(true);
      expect(caseOutputs.some((t) => t.startsWith("Overwrote ") && t.includes("@@"))).toBe(true);
    }

    // 3. Dangling symlink (`future-link.txt -> future.txt`) raced against `future.txt`.
    await symlink("future.txt", path.join(realTmp, "future-link.txt"));
    const [createdViaLink, overwrittenDirect] = await Promise.all([
      run(writeTool(), { file_path: "future-link.txt", content: "alpha\nshared\n" }, realTmp),
      run(writeTool(), { file_path: "future.txt", content: "beta\nshared\n" }, realTmp),
    ]);
    expect(createdViaLink.result?.status).toBeUndefined();
    expect(overwrittenDirect.result?.status).toBeUndefined();
    const outputs = [createdViaLink.text, overwrittenDirect.text];
    expect(outputs.some((t) => t.startsWith("Created "))).toBe(true);
    expect(outputs.some((t) => t.startsWith("Overwrote ") && t.includes("@@"))).toBe(true);

    // 4. Target retargeted on every retry (> MAX_RELOCK_ATTEMPTS): final retry still checks the
    //    lock key and fails closed with `target moved` rather than writing under a stale mutex.
    let hopCounter = 0;
    let wroteUnderStaleLock = false;
    const movingPort: ToolFs = {
      ...localFsPort,
      async readlink(target, signal) {
        if (target === path.join(realTmp, "moving.txt")) {
          hopCounter += 1;
          return `dest-${hopCounter}.txt`;
        }
        return localFsPort.readlink(target, signal);
      },
      async writeFileAtomic() {
        wroteUnderStaleLock = true;
      },
    };
    const movedWrite = await run(
      writeTool(),
      { file_path: "moving.txt", content: "never\n" },
      realTmp,
      { fs: movingPort },
    );
    expect(movedWrite.result?.status).toBe("fatal");
    expect(movedWrite.text).toContain("target moved");
    expect(wroteUnderStaleLock).toBe(false);

    const movedEdit = await run(
      editTool(),
      { file_path: "moving.txt", old_string: "a", new_string: "b" },
      realTmp,
      { fs: movingPort },
    );
    expect(movedEdit.result?.status).toBe("fatal");
    expect(movedEdit.text).toContain("target moved");
    expect(wroteUnderStaleLock).toBe(false);
  });

  it("cancels in-flight lookups, cleans up live mid-write staging files, and preserves concurrent requests on a shared helper", async () => {
    const makeStalledPort = () => {
      let touchedData = false;
      const port: ToolFs = {
        ...localFsPort,
        realpath(_target, signal) {
          return new Promise<string>((_resolve, reject) => {
            const abort = () =>
              reject(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
            if (signal?.aborted) {
              abort();
              return;
            }
            signal?.addEventListener("abort", abort, { once: true });
          });
        },
        async stat() {
          touchedData = true;
          throw new Error("stat must not run after abort");
        },
        async writeFileAtomic() {
          touchedData = true;
          throw new Error("writeFileAtomic must not run after abort");
        },
      };
      return { port, wasTouched: () => touchedData };
    };

    for (const invoke of [
      (fs: ToolFs, signal: AbortSignal) =>
        run(readTool(), { file_path: "stalled.txt" }, tmp, { fs, signal }),
      (fs: ToolFs, signal: AbortSignal) =>
        run(writeTool(), { file_path: "stalled.txt", content: "x\n" }, tmp, { fs, signal }),
      (fs: ToolFs, signal: AbortSignal) =>
        run(editTool(), { file_path: "stalled.txt", old_string: "a", new_string: "b" }, tmp, {
          fs,
          signal,
        }),
    ]) {
      const { port, wasTouched } = makeStalledPort();
      const ac = new AbortController();
      const pending = invoke(port, ac.signal);
      queueMicrotask(() => ac.abort());
      const { result } = await pending;
      expect(result?.status).toBe("aborted");
      expect(wasTouched()).toBe(false);
    }

    // Deterministic local mid-write cancellation synchronized via `onStageReady` right when
    // `.keep.txt.tmp-*` is staged on disk before `rename`.
    const realTmp = await realpath(tmp);
    const keepFile = path.join(realTmp, "keep.txt");
    await writeFile(keepFile, "original\n");
    const ac = new AbortController();
    let sawLiveTmp = false;
    const stageSyncLocalPort: ToolFs = {
      ...localFsPort,
      writeFileAtomic(target, content, opts) {
        return localFsPort.writeFileAtomic(target, content, {
          ...opts,
          onStageReady: async () => {
            const names = await readdir(realTmp);
            sawLiveTmp = names.some((n) => n.startsWith(".keep.txt.tmp-"));
            ac.abort();
          },
        });
      },
    };
    const abortedWrite = await run(
      writeTool(),
      { file_path: "keep.txt", content: "aborted-payload\n" },
      realTmp,
      { fs: stageSyncLocalPort, signal: ac.signal },
    );
    expect(sawLiveTmp).toBe(true);
    expect(abortedWrite.result?.status).toBe("aborted");
    expect(await readFile(keepFile, "utf8")).toBe("original\n");
    expect((await readdir(realTmp)).filter((name) => name.includes(".tmp-"))).toEqual([]);

    // Deterministic confined `SandboxedFsHost` mid-write cancellation + overlapping held sibling
    // request + confiner-key rotation while cleanup drains: zero polling, zero size-dependent race.
    let notifySiblingHeld!: () => void;
    const siblingHeldInWorker = new Promise<void>((resolve) => {
      notifySiblingHeld = resolve;
    });
    let releaseSiblingResponse!: () => void;
    const siblingGate = new Promise<void>((resolve) => {
      releaseSiblingResponse = resolve;
    });
    const holdServer = createServer((req, res) => {
      if (req.url === "/hold-sibling") {
        notifySiblingHeld();
        void siblingGate.then(() => {
          res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
          res.end("survived");
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => holdServer.listen(0, "127.0.0.1", resolve));
    const holdBase = `http://127.0.0.1:${(holdServer.address() as AddressInfo).port}`;

    const confinedKeep = path.join(realTmp, "confined-keep.txt");
    await writeFile(confinedKeep, "original\n");
    const host = new SandboxedFsHost();
    try {
      const confinedPort = host.portFor({
        argv: fsWorkerArgv(),
        env: { PENGUIN_TEST_HELPER: "1" },
      });
      const siblingFetch = confinedPort.fetch(`${holdBase}/hold-sibling`, { maxBytes: 1000 });
      await siblingHeldInWorker;

      const writeAc = new AbortController();
      let sawConfinedTmp = false;
      const cancelledConfinedWrite = confinedPort.writeFileAtomic(
        confinedKeep,
        Buffer.from("aborted-confined\n"),
        {
          expectedParentRealPath: realTmp,
          signal: writeAc.signal,
          onStageReady: async () => {
            const names = await readdir(realTmp);
            sawConfinedTmp = names.some((n) => n.startsWith(".confined-keep.txt.tmp-"));
            // Rotate the confiner answer while this helper is still mid-stage and holding
            // `siblingFetch`, then abort the staged write: the new helper serves immediately while
            // the retiring helper finishes unlinking `.confined-keep.txt.tmp-*` and serving
            // `siblingFetch` without being SIGKILLed early!
            const rotatedPort = host.portFor({
              argv: fsWorkerArgv(),
              env: { PENGUIN_TEST_HELPER: "2" },
            });
            expect((await rotatedPort.stat(realTmp)).isDirectory).toBe(true);
            writeAc.abort();
          },
        },
      );
      await expect(cancelledConfinedWrite).rejects.toMatchObject({ name: "AbortError" });
      expect(sawConfinedTmp).toBe(true);
      expect(await readFile(confinedKeep, "utf8")).toBe("original\n");
      expect((await readdir(realTmp)).filter((name) => name.includes(".tmp-"))).toEqual([]);

      releaseSiblingResponse();
      const siblingResult = await siblingFetch;
      expect(siblingResult.ok).toBe(true);
      expect(siblingResult.bytes.toString("utf8")).toBe("survived");

      // Rejected `onStageReady` waits for worker cleanup before settling and leaves no `.tmp-*`.
      const callbackFailurePort = host.portFor({
        argv: fsWorkerArgv(),
        env: { PENGUIN_TEST_HELPER: "3" },
      });
      await expect(
        callbackFailurePort.writeFileAtomic(confinedKeep, Buffer.from("cb-fail\n"), {
          expectedParentRealPath: realTmp,
          onStageReady: async () => {
            throw new Error("stage-hook-boom");
          },
        }),
      ).rejects.toThrow("stage-hook-boom");
      expect(await readFile(confinedKeep, "utf8")).toBe("original\n");
      expect((await readdir(realTmp)).filter((name) => name.includes(".tmp-"))).toEqual([]);
    } finally {
      releaseSiblingResponse();
      host.dispose();
      holdServer.closeAllConnections();
      await new Promise<void>((resolve) => holdServer.close(() => resolve()));
    }

    // `dispose()` called mid-stage immediately marks `host.running === false`, rejects the caller,
    // and lets the detached helper finish unlinking/removing `.dispose-keep.txt.tmp-*` cleanly.
    const disposeKeep = path.join(realTmp, "dispose-keep.txt");
    await writeFile(disposeKeep, "original\n");
    let resolveDisposeChildClosed!: () => void;
    const disposeChildClosed = new Promise<void>((resolve) => {
      resolveDisposeChildClosed = resolve;
    });
    const stdinErrors: Error[] = [];
    const disposeHost = new SandboxedFsHost((confined) => {
      const [program, ...args] = confined.argv;
      const child = spawn(program!, args, {
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...confined.env },
      });
      child.stdin?.on("error", (err) => stdinErrors.push(err));
      child.once("close", () => resolveDisposeChildClosed());
      return child;
    });
    const disposePort = disposeHost.portFor({
      argv: fsWorkerArgv(),
      env: { PENGUIN_TEST_HELPER: "4" },
    });
    // Exercise multi-chunk (>512 KB) confined frame parsing before mid-stage disposal.
    const largeConfinedFile = path.join(realTmp, "large-confined.txt");
    const largePayload = `${"abcd1234".repeat(80_000)}\n`;
    await disposePort.writeFileAtomic(largeConfinedFile, Buffer.from(largePayload), {
      expectedParentRealPath: realTmp,
    });
    expect(await readFile(largeConfinedFile, "utf8")).toBe(largePayload);
    await unlink(largeConfinedFile);

    let rejectLateStageHook!: (err: Error) => void;
    const lateStageHook = new Promise<void>((_resolve, reject) => {
      rejectLateStageHook = reject;
    });
    const disposedMidStage = disposePort.writeFileAtomic(
      disposeKeep,
      Buffer.from("disposed-payload\n"),
      {
        expectedParentRealPath: realTmp,
        onStageReady: () => {
          disposeHost.dispose();
          expect(disposeHost.running).toBe(false);
          queueMicrotask(() => rejectLateStageHook(new Error("late-after-dispose")));
          return lateStageHook;
        },
      },
    );
    await expect(disposedMidStage).rejects.toThrow(/disposed/);
    await disposeChildClosed;
    expect(stdinErrors).toEqual([]);
    expect(await readFile(disposeKeep, "utf8")).toBe("original\n");
    expect((await readdir(realTmp)).filter((name) => name.includes(".tmp-"))).toEqual([]);
  });
});
