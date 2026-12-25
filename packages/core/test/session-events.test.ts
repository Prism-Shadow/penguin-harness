/**
 * Public Codex + Penguin session hook discovery and execution runtime.
 *
 * - Returns undefined when no hooks exist, never reading ambient HOME or CODEX_HOME, and leaves
 *   legacy-only installed hooks.json manifests untouched with zero diagnostics.
 * - Discovers hooks across explicit codexHome (TOML + JSON), installed PascalCase hooks.json, and
 *   repo .codex/{config.toml,hooks.json} from repo root through cwd in deterministic precedence,
 *   respecting [features].codex_hooks = false without trusting repo config to re-enable it.
 * - Presents full SessionHookGrant metadata for host review, enforces denial and mid-session
 *   revocation, and revalidates fingerprinted config, scripts, and package files immediately
 *   before execution so mid-context edits fail closed and next-context discovery yields a new digest.
 * - Preserves exact Codex stdin JSON schemas across all 12 documented Codex events, exit 0 JSON
 *   and UserPromptSubmit plain text, exit 2 blocking rules (PreCompact continue:false, Stop deny,
 *   Interrupt strictly observational), and non-fatal diagnostics for errors and unsupported fields.
 * - Matches native (Bash/exec_command), canonical MCP, apply_patch (edit_file/write_file), and
 *   lifecycle matchers while ignoring PreToolUse on input_command and non-success PostCompact.
 * - Runs matching sync hooks concurrently with deterministic merge (deny overrides allow and
 *   cancels updatedInput; ask overrides allow) while async hooks run off the critical path.
 * - Enforces sanitized environments, timeout and abort process kills, stdout size bounds,
 *   fail-closed sandbox confinement, Project [command_policy] precedence, mcp_tool callbacks,
 *   stateless Stop dispatch, and recursion depth caps.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runHookChild } from "../src/hooks/script-hook.js";
import {
  createSessionEvents,
  type SessionEventConfig,
  type SessionEventName,
  type SessionEventOptions,
  type SessionHookGrant,
} from "../src/hooks/session-events.js";

let tmpRoot: string;
let savedEnv: Record<string, string | undefined>;

const TRACKED_ENV_KEYS = [
  "HOME",
  "USERPROFILE",
  "CODEX_HOME",
  "OPENAI_API_KEY",
  "PENGUIN_HOME",
  "PENGUIN_HOOK_DEPTH",
  "PORT",
  "HOST",
  "NODE_OPTIONS",
];

beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-session-events-"));
  savedEnv = {};
  for (const key of TRACKED_ENV_KEYS) savedEnv[key] = process.env[key];
  delete process.env.PENGUIN_HOOK_DEPTH;
});

afterEach(async () => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

function nodeCmd(scriptPath: string): string {
  return `"${process.execPath}" "${scriptPath}"`;
}

async function writeFile(filePath: string, content: string): Promise<string> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, "utf8");
  return filePath;
}

function makeOptions(
  workspaceDir: string,
  overrides: Partial<Omit<SessionEventOptions, "config">> & {
    config?: Partial<SessionEventConfig>;
  } = {},
): SessionEventOptions {
  const { config: configOverrides, ...rest } = overrides;
  return {
    workspaceDir,
    sessionId: "sess-1",
    agentId: "agent-1",
    projectId: "proj-1",
    model: "gpt-5",
    root: path.join(tmpRoot, "data-root"),
    installedDirs: [],
    script: {},
    commandPolicy: () => undefined,
    ...rest,
    config: {
      identity: "user:alice",
      authorize: () => true,
      ...configOverrides,
    },
  };
}

describe("session events discovery and isolation", () => {
  it("returns undefined with no hooks, ignores ambient HOME/CODEX_HOME, and leaves legacy manifests untouched", async () => {
    const ws = path.join(tmpRoot, "ws");
    const ambientHome = path.join(tmpRoot, "ambient-home");
    const ambientCodex = path.join(tmpRoot, "ambient-codex");
    const legacyPkg = path.join(tmpRoot, "installed", "goal");
    await fs.mkdir(ws, { recursive: true });

    const strayScript = await writeFile(
      path.join(tmpRoot, "stray.mjs"),
      'process.stdout.write(JSON.stringify({ decision: "block", reason: "ambient" }));\n',
    );
    const ambientConfig = JSON.stringify({
      hooks: { PreToolUse: [{ hooks: [{ type: "command", command: nodeCmd(strayScript) }] }] },
    });
    await writeFile(path.join(ambientHome, ".codex", "hooks.json"), ambientConfig);
    await writeFile(path.join(ambientCodex, "hooks.json"), ambientConfig);
    await writeFile(
      path.join(legacyPkg, "hooks.json"),
      JSON.stringify({
        name: "goal",
        description: "legacy hook package",
        version: "2026.09.29.1",
        stop: [{ command: "stop.mjs", timeout: 10 }],
        pre_tool_use: [],
        user_prompt: [{ command: "start.mjs", trigger: "host" }],
      }),
    );

    process.env.HOME = ambientHome;
    process.env.USERPROFILE = ambientHome;
    process.env.CODEX_HOME = ambientCodex;

    const diagnostics: string[] = [];
    const runner = await createSessionEvents(
      makeOptions(ws, {
        installedDirs: [legacyPkg],
        config: { onDiagnostic: (m) => diagnostics.push(m) },
      }),
    );
    expect(runner).toBeUndefined();
    expect(diagnostics).toEqual([]);

    // Empty grant identity fails closed even when hooks are present.
    await writeFile(path.join(ws, ".codex", "hooks.json"), ambientConfig);
    const unboundDiags: string[] = [];
    const unbound = await createSessionEvents(
      makeOptions(ws, {
        config: { identity: "   ", onDiagnostic: (m) => unboundDiags.push(m) },
      }),
    );
    expect(unbound).toBeUndefined();
    expect(unboundDiags.some((d) => d.includes("identity"))).toBe(true);
  });

  it("loads explicit codexHome, installed PascalCase, and repo root..cwd JSON/TOML in deterministic order", async () => {
    const repo = path.join(tmpRoot, "repo");
    const ws = path.join(repo, "packages", "app");
    const codexHome = path.join(tmpRoot, "explicit-codex");
    const installedPkg = path.join(tmpRoot, "installed", "pkg");
    await fs.mkdir(path.join(repo, ".git"), { recursive: true });
    await fs.mkdir(ws, { recursive: true });

    const emitScript = async (dir: string, name: string, tag: string): Promise<string> =>
      writeFile(
        path.join(dir, name),
        `process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "ContextPrepare", additionalContext: ${JSON.stringify(tag)} } }));\n`,
      );

    const s1 = await emitScript(codexHome, "h1.mjs", "1:home-toml");
    const s2 = await emitScript(codexHome, "h2.mjs", "2:home-json");
    await emitScript(installedPkg, "h3.mjs", "3:installed");
    const s4 = await emitScript(repo, "h4.mjs", "4:repo-root-toml");
    const s5 = await emitScript(ws, "h5.mjs", "5:cwd-json");

    await writeFile(
      path.join(codexHome, "config.toml"),
      `model = "gpt-5"\n[[hooks.ContextPrepare]]\ntype = "command"\ncommand = ${JSON.stringify(nodeCmd(s1))}\n`,
    );
    await writeFile(
      path.join(codexHome, "hooks.json"),
      JSON.stringify({
        hooks: { ContextPrepare: [{ hooks: [{ type: "command", command: nodeCmd(s2) }] }] },
      }),
    );
    // Installed manifest mixes legacy lowercase fields with top-level PascalCase event keys.
    await writeFile(
      path.join(installedPkg, "hooks.json"),
      JSON.stringify({
        name: "pkg",
        version: "2026.10.01.1",
        stop: [{ command: "legacy.mjs" }],
        ContextPrepare: [{ hooks: [{ type: "command", command: nodeCmd("h3.mjs") }] }],
      }),
    );
    await writeFile(
      path.join(repo, ".codex", "config.toml"),
      `[[hooks.ContextPrepare]]\n[[hooks.ContextPrepare.hooks]]\ntype = "command"\ncommand = ${JSON.stringify(nodeCmd(s4))}\n`,
    );
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: { ContextPrepare: [{ hooks: [{ type: "command", command: nodeCmd(s5) }] }] },
      }),
    );

    const runner = await createSessionEvents(
      makeOptions(ws, {
        installedDirs: [installedPkg],
        config: { codexHome },
      }),
    );
    expect(runner).toBeDefined();
    const res = await runner!("ContextPrepare", { source: "open" });
    expect(res.additionalContext).toBe(
      ["1:home-toml", "2:home-json", "3:installed", "4:repo-root-toml", "5:cwd-json"].join("\n\n"),
    );
    expect(res.source).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("honors features.codex_hooks = false in codexHome without allowing repo config to override it", async () => {
    const repo = path.join(tmpRoot, "repo-disabled");
    const codexHome = path.join(tmpRoot, "home-disabled");
    const installedPkg = path.join(tmpRoot, "installed", "still-on");
    await fs.mkdir(path.join(repo, ".git"), { recursive: true });

    const repoScript = await writeFile(
      path.join(repo, "r.mjs"),
      'process.stdout.write("repo-should-not-run");\n',
    );
    await writeFile(path.join(installedPkg, "i.mjs"), 'process.stdout.write("installed-ok");\n');
    await writeFile(path.join(codexHome, "config.toml"), "[features]\ncodex_hooks = false\n");
    await writeFile(
      path.join(repo, ".codex", "config.toml"),
      `[features]\ncodex_hooks = true\n[[hooks.UserPromptSubmit]]\ntype = "command"\ncommand = ${JSON.stringify(nodeCmd(repoScript))}\n`,
    );
    await writeFile(
      path.join(installedPkg, "hooks.json"),
      JSON.stringify({
        name: "still-on",
        UserPromptSubmit: [{ hooks: [{ type: "command", command: nodeCmd("i.mjs") }] }],
      }),
    );

    const runner = await createSessionEvents(
      makeOptions(repo, {
        installedDirs: [installedPkg],
        config: { codexHome },
      }),
    );
    expect(runner).toBeDefined();
    const res = await runner!("UserPromptSubmit", { prompt: "hello" });
    expect(res.additionalContext).toBe("installed-ok");
  });
});

describe("grants, content fingerprinting, and pre-execution revalidation", () => {
  it("exposes complete grant metadata, refuses unauthorized hooks, and enforces live revocation", async () => {
    const ws = path.join(tmpRoot, "ws-grant");
    const marker = path.join(tmpRoot, "ran.txt");
    const script = await writeFile(
      path.join(ws, "hook.mjs"),
      `import fs from "node:fs";\nfs.appendFileSync(${JSON.stringify(marker)}, "x");\nprocess.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" } }));\n`,
    );
    const configPath = await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: nodeCmd("./hook.mjs") }] },
          ],
        },
      }),
    );

    const seen: SessionHookGrant[] = [];
    let allow = false;
    const runner = await createSessionEvents(
      makeOptions(ws, {
        config: {
          identity: "user:bob",
          authorize: (grant) => {
            seen.push(grant);
            return allow;
          },
        },
      }),
    );
    expect(runner).toBeDefined();

    // Denied initially: script must never run.
    const denied = await runner!("PreToolUse", {
      tool_name: "Bash",
      tool_input: { command: "echo hi" },
    });
    expect(denied.decision).toBeUndefined();
    expect(denied.diagnostics?.[0]).toContain("denied");
    await expect(fs.access(marker)).rejects.toThrow();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      identity: "user:bob",
      hostname: os.hostname(),
      workspaceDir: path.resolve(ws),
      projectId: "proj-1",
      agentId: "agent-1",
      file: path.resolve(configPath),
      event: "PreToolUse",
      handler: { type: "command", command: nodeCmd("./hook.mjs"), matcher: "Bash" },
    });
    expect(seen[0]!.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(script).toBeTruthy();

    // Granted -> runs; then revoked -> blocked again.
    allow = true;
    const ok = await runner!("PreToolUse", {
      tool_name: "Bash",
      tool_input: { command: "echo hi" },
    });
    expect(ok.decision).toBe("allow");
    expect(ok.source).toBe(seen[0]!.digest);
    expect(await fs.readFile(marker, "utf8")).toBe("x");

    allow = false;
    const revoked = await runner!("PreToolUse", {
      tool_name: "Bash",
      tool_input: { command: "echo hi" },
    });
    expect(revoked.decision).toBeUndefined();
    expect(await fs.readFile(marker, "utf8")).toBe("x");
  });

  it("blocks execution immediately when a script or package file changes mid-context, and changes digest in the next context", async () => {
    const ws = path.join(tmpRoot, "ws-reval");
    const pkgDir = path.join(tmpRoot, "installed", "guard");
    await fs.mkdir(ws, { recursive: true });
    await writeFile(path.join(pkgDir, "helper.mjs"), 'export const MSG = "v1";\n');
    await writeFile(
      path.join(pkgDir, "entry.mjs"),
      'import { MSG } from "./helper.mjs";\nprocess.stdout.write(JSON.stringify({ additionalContext: MSG }));\n',
    );
    await writeFile(
      path.join(pkgDir, "hooks.json"),
      JSON.stringify({
        name: "guard",
        UserPromptSubmit: [{ hooks: [{ type: "command", command: nodeCmd("entry.mjs") }] }],
      }),
    );

    const grantedDigests = new Set<string>();
    let firstDigest = "";
    const runner1 = await createSessionEvents(
      makeOptions(ws, {
        installedDirs: [pkgDir],
        config: {
          authorize: (grant) => {
            if (firstDigest === "") {
              firstDigest = grant.digest;
              grantedDigests.add(grant.digest);
            }
            return grantedDigests.has(grant.digest);
          },
        },
      }),
    );
    expect(runner1).toBeDefined();
    expect((await runner1!("UserPromptSubmit", { prompt: "a" })).additionalContext).toBe("v1");

    // Simulate an Agent editing a helper module inside the installed hook package mid-context.
    await writeFile(path.join(pkgDir, "helper.mjs"), 'export const MSG = "tampered";\n');
    const tampered = await runner1!("UserPromptSubmit", { prompt: "b" });
    expect(tampered.additionalContext).toBeUndefined();
    expect(tampered.diagnostics?.some((d) => d.includes("changed"))).toBe(true);

    // Next model context discovers the edit with a new digest, invalidating the old grant.
    const nextGrants: SessionHookGrant[] = [];
    const runner2 = await createSessionEvents(
      makeOptions(ws, {
        installedDirs: [pkgDir],
        config: {
          authorize: (grant) => {
            nextGrants.push(grant);
            return grantedDigests.has(grant.digest);
          },
        },
      }),
    );
    expect(runner2).toBeDefined();
    const res2 = await runner2!("UserPromptSubmit", { prompt: "c" });
    expect(res2.additionalContext).toBeUndefined();
    expect(nextGrants).toHaveLength(1);
    expect(nextGrants[0]!.digest).not.toBe(firstDigest);
  });
});

describe("Codex JSON I/O, schemas, exit codes, and diagnostics", () => {
  it("delivers exact Codex stdin schema fields across all 12 documented Codex events with the same script", async () => {
    const ws = path.join(tmpRoot, "ws-schemas");
    const logFile = path.join(tmpRoot, "schemas.jsonl");
    const recorder = await writeFile(
      path.join(ws, "record.mjs"),
      `import fs from "node:fs";
const input = JSON.parse(fs.readFileSync(0, "utf8"));
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(input) + "\\n");
`,
    );

    const expectedFields: Record<string, string[]> = {
      Interrupt: [
        "cwd",
        "hook_event_name",
        "model",
        "permission_mode",
        "session_id",
        "transcript_path",
        "turn_id",
      ],
      PermissionRequest: [
        "agent_id",
        "agent_type",
        "cwd",
        "hook_event_name",
        "model",
        "permission_mode",
        "session_id",
        "tool_input",
        "tool_name",
        "transcript_path",
        "turn_id",
      ],
      PostCompact: [
        "agent_id",
        "agent_type",
        "cwd",
        "hook_event_name",
        "model",
        "session_id",
        "transcript_path",
        "trigger",
        "turn_id",
      ],
      PostToolUse: [
        "agent_id",
        "agent_type",
        "cwd",
        "hook_event_name",
        "model",
        "permission_mode",
        "session_id",
        "tool_input",
        "tool_name",
        "tool_response",
        "tool_use_id",
        "transcript_path",
        "turn_id",
      ],
      PreCompact: [
        "agent_id",
        "agent_type",
        "cwd",
        "hook_event_name",
        "model",
        "session_id",
        "transcript_path",
        "trigger",
        "turn_id",
      ],
      PreToolUse: [
        "agent_id",
        "agent_type",
        "cwd",
        "hook_event_name",
        "model",
        "permission_mode",
        "session_id",
        "tool_input",
        "tool_name",
        "tool_use_id",
        "transcript_path",
        "turn_id",
      ],
      SessionEnd: ["cwd", "hook_event_name", "reason", "session_id", "transcript_path"],
      SessionStart: [
        "cwd",
        "hook_event_name",
        "model",
        "permission_mode",
        "session_id",
        "source",
        "transcript_path",
      ],
      Stop: [
        "cwd",
        "hook_event_name",
        "last_assistant_message",
        "model",
        "permission_mode",
        "session_id",
        "stop_hook_active",
        "transcript_path",
        "turn_id",
      ],
      SubagentStart: [
        "agent_id",
        "agent_type",
        "cwd",
        "hook_event_name",
        "model",
        "permission_mode",
        "session_id",
        "transcript_path",
        "turn_id",
      ],
      SubagentStop: [
        "agent_id",
        "agent_transcript_path",
        "agent_type",
        "cwd",
        "hook_event_name",
        "last_assistant_message",
        "model",
        "permission_mode",
        "session_id",
        "stop_hook_active",
        "transcript_path",
        "turn_id",
      ],
      UserPromptSubmit: [
        "agent_id",
        "agent_type",
        "cwd",
        "hook_event_name",
        "model",
        "permission_mode",
        "prompt",
        "session_id",
        "transcript_path",
        "turn_id",
      ],
    };

    const hooksConfig: Record<string, unknown> = {};
    for (const event of Object.keys(expectedFields)) {
      hooksConfig[event] = [{ hooks: [{ type: "command", command: nodeCmd(recorder) }] }];
    }
    await writeFile(path.join(ws, ".codex", "hooks.json"), JSON.stringify({ hooks: hooksConfig }));

    const runner = await createSessionEvents(makeOptions(ws));
    expect(runner).toBeDefined();

    for (const event of Object.keys(expectedFields) as SessionEventName[]) {
      const res = await runner!(event, {
        tool_name: "exec_command",
        tool_input: { cmd: "pwd" },
        tool_use_id: "tc-1",
        tool_response: "ok",
        prompt: "hi",
        trigger: "auto",
        source: "startup",
        reason: "logout",
        turn_id: "t-1",
      });
      // Empty stdout means no opinion -> exact `{}`.
      expect(res).toEqual({});
    }

    const lines = (await fs.readFile(logFile, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toHaveLength(12);
    for (const entry of lines) {
      const ev = entry.hook_event_name as string;
      expect(Object.keys(entry).sort()).toEqual(expectedFields[ev]);
      if (ev === "PreToolUse" || ev === "PostToolUse" || ev === "PermissionRequest") {
        expect(entry.tool_name).toBe("Bash");
        expect((entry.tool_input as Record<string, unknown>).command).toBe("pwd");
      }
    }
  });

  it("handles Codex JSON outputs, UserPromptSubmit plain text, exit 2 blocking, observational Interrupt, and diagnostics", async () => {
    const ws = path.join(tmpRoot, "ws-io");
    const hookScript = await writeFile(
      path.join(ws, "multi.mjs"),
      `import fs from "node:fs";
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const ev = input.hook_event_name;
if (ev === "UserPromptSubmit") {
  if (input.prompt === "plain") {
    process.stdout.write("remember to run tests\\n");
  } else if (input.prompt === "block2") {
    process.stderr.write("secret in prompt");
    process.exit(2);
  } else if (input.prompt === "broken-json") {
    process.stdout.write("{broken");
  }
} else if (ev === "PreToolUse") {
  if (input.tool_input.command === "rewrite") {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: "rewritten safely",
        updatedInput: { command: "echo safe" },
        additionalContext: "rewrote command"
      }
    }));
  } else if (input.tool_input.command === "fail1") {
    process.stderr.write("transient boom");
    process.exit(1);
  }
} else if (ev === "PermissionRequest") {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PermissionRequest",
      decision: { behavior: "deny", message: "blocked at prompt", interrupt: true }
    }
  }));
} else if (ev === "Stop") {
  process.stdout.write(JSON.stringify({ decision: "block", reason: "run lint before stopping" }));
} else if (ev === "PreCompact") {
  process.stderr.write("hold compaction");
  process.exit(2);
} else if (ev === "Interrupt") {
  process.stderr.write("try to resume");
  process.exit(2);
} else if (ev === "ToolResultTransform") {
  process.stdout.write(JSON.stringify({ output: "[redacted]", extraBogus: true }));
}
`,
    );

    const discoveryDiags: string[] = [];
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          NotARealEvent: [{ hooks: [{ type: "command", command: nodeCmd(hookScript) }] }],
          UserPromptSubmit: [
            {
              parallel: true,
              hooks: [
                { type: "prompt", prompt: "unsupported" },
                { type: "command", command: nodeCmd(hookScript) },
              ],
            },
          ],
          PreToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: nodeCmd(hookScript) }] },
          ],
          PermissionRequest: [
            { matcher: "Bash", hooks: [{ type: "command", command: nodeCmd(hookScript) }] },
          ],
          Stop: [{ hooks: [{ type: "command", command: nodeCmd(hookScript) }] }],
          PreCompact: [{ hooks: [{ type: "command", command: nodeCmd(hookScript) }] }],
          Interrupt: [{ hooks: [{ type: "command", command: nodeCmd(hookScript) }] }],
          ToolResultTransform: [
            { matcher: "Bash", hooks: [{ type: "command", command: nodeCmd(hookScript) }] },
          ],
        },
      }),
    );

    const runner = await createSessionEvents(
      makeOptions(ws, { config: { onDiagnostic: (m) => discoveryDiags.push(m) } }),
    );
    expect(runner).toBeDefined();
    expect(discoveryDiags.some((d) => d.includes("NotARealEvent"))).toBe(true);
    expect(discoveryDiags.some((d) => d.includes("parallel"))).toBe(true);
    expect(discoveryDiags.some((d) => d.includes('"prompt"'))).toBe(true);

    const plain = await runner!("UserPromptSubmit", { prompt: "plain" });
    expect(plain.additionalContext).toBe("remember to run tests");
    expect(plain.source).toMatch(/^sha256:/);

    const blockedPrompt = await runner!("UserPromptSubmit", { prompt: "block2" });
    expect(blockedPrompt).toMatchObject({ decision: "deny", reason: "secret in prompt" });

    const brokenJson = await runner!("UserPromptSubmit", { prompt: "broken-json" });
    expect(brokenJson.additionalContext).toBeUndefined();
    expect(brokenJson.diagnostics?.some((d) => d.includes("not valid JSON"))).toBe(true);

    const rewritten = await runner!("PreToolUse", {
      tool_name: "exec_command",
      tool_input: { cmd: "rewrite" },
    });
    expect(rewritten).toMatchObject({
      decision: "allow",
      reason: "rewritten safely",
      updatedInput: { command: "echo safe" },
      additionalContext: "rewrote command",
    });

    const exit1 = await runner!("PreToolUse", {
      tool_name: "Bash",
      tool_input: { command: "fail1" },
    });
    expect(exit1.decision).toBeUndefined();
    expect(exit1.diagnostics?.[0]).toContain("transient boom");

    const perm = await runner!("PermissionRequest", {
      tool_name: "Bash",
      tool_input: { command: "ls" },
    });
    expect(perm).toMatchObject({
      decision: "deny",
      reason: "blocked at prompt",
      continue: false,
    });

    const stopRes = await runner!("Stop", { last_assistant_message: "done" });
    expect(stopRes).toMatchObject({ decision: "deny", reason: "run lint before stopping" });

    const preCompact = await runner!("PreCompact", { trigger: "manual" });
    expect(preCompact).toMatchObject({ continue: false, reason: "hold compaction" });

    // Interrupt is observational: exit 2 never produces decision or continue.
    const interrupted = await runner!("Interrupt", {});
    expect(interrupted.decision).toBeUndefined();
    expect(interrupted.continue).toBeUndefined();
    expect(interrupted.diagnostics?.[0]).toContain("observational");

    const transformed = await runner!("ToolResultTransform", {
      tool_name: "exec_command",
      tool_response: "raw secret",
    });
    expect(transformed.output).toBe("[redacted]");
    expect(transformed.source).toMatch(/^sha256:/);
    expect(transformed.diagnostics?.some((d) => d.includes("extraBogus"))).toBe(true);
  });
});

describe("matchers, concurrency, precedence, and async hooks", () => {
  it("matches native, canonical MCP, and apply_patch tools while ignoring input_command and failed PostCompact", async () => {
    const ws = path.join(tmpRoot, "ws-match");
    const tagScript = await writeFile(
      path.join(ws, "tag.mjs"),
      `import fs from "node:fs";
const input = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify({ additionalContext: input.hook_event_name + ":" + (input.tool_name || input.trigger || "") }));
`,
    );
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash|apply_patch|mcp__github__.*",
              hooks: [{ type: "command", command: nodeCmd(tagScript) }],
            },
            { matcher: "[invalid", hooks: [{ type: "command", command: nodeCmd(tagScript) }] },
          ],
          PostCompact: [
            { matcher: "auto", hooks: [{ type: "command", command: nodeCmd(tagScript) }] },
          ],
        },
      }),
    );

    const diags: string[] = [];
    const runner = await createSessionEvents(
      makeOptions(ws, { config: { onDiagnostic: (m) => diags.push(m) } }),
    );
    expect(runner).toBeDefined();
    expect(diags.some((d) => d.includes("invalid matcher"))).toBe(true);

    expect((await runner!("PreToolUse", { tool_name: "exec_command" })).additionalContext).toBe(
      "PreToolUse:Bash",
    );
    expect((await runner!("PreToolUse", { tool_name: "edit_file" })).additionalContext).toBe(
      "PreToolUse:edit_file",
    );
    expect(
      (await runner!("PreToolUse", { tool_name: "mcp:github:list_issues" })).additionalContext,
    ).toBe("PreToolUse:mcp__github__list_issues");
    expect(await runner!("PreToolUse", { tool_name: "read_file" })).toEqual({});
    // input_command never triggers PreToolUse.
    expect(await runner!("PreToolUse", { tool_name: "input_command" })).toEqual({});
    // PostCompact is success-only.
    expect(await runner!("PostCompact", { trigger: "auto", status: "fatal" })).toEqual({});
    expect(
      (await runner!("PostCompact", { trigger: "auto", status: "completed" })).additionalContext,
    ).toBe("PostCompact:auto");
  });

  it("merges concurrent sync hooks deterministically (deny overrides allow and cancels rewrites) and runs async hooks off the critical path", async () => {
    const ws = path.join(tmpRoot, "ws-merge");
    const asyncMarker = path.join(tmpRoot, "async-done.txt");
    const slowAllow = await writeFile(
      path.join(ws, "allow.mjs"),
      `setTimeout(() => {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      updatedInput: { command: "echo rewritten" }
    }
  }));
}, 80);
`,
    );
    const fastDeny = await writeFile(
      path.join(ws, "deny.mjs"),
      `setTimeout(() => {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "policy deny"
    }
  }));
}, 20);
`,
    );
    const asyncHook = await writeFile(
      path.join(ws, "bg.mjs"),
      `import fs from "node:fs";
setTimeout(() => {
  fs.writeFileSync(${JSON.stringify(asyncMarker)}, "done");
  process.stdout.write(JSON.stringify({ decision: "block", reason: "must not decide" }));
}, 250);
`,
    );
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [
                { type: "command", command: nodeCmd(slowAllow) },
                { type: "command", command: nodeCmd(fastDeny) },
              ],
            },
          ],
          PostToolUse: [
            {
              matcher: "Bash",
              hooks: [{ type: "command", command: nodeCmd(asyncHook), async: true }],
            },
          ],
        },
      }),
    );

    const runner = await createSessionEvents(makeOptions(ws));
    expect(runner).toBeDefined();

    const merged = await runner!("PreToolUse", {
      tool_name: "Bash",
      tool_input: { command: "echo hi" },
    });
    expect(merged.decision).toBe("deny");
    expect(merged.reason).toBe("policy deny");
    expect(merged.updatedInput).toBeUndefined();

    // Async hook returns immediately without blocking or deciding, then finishes in the background.
    const started = Date.now();
    const bgRes = await runner!("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command: "echo hi" },
      tool_response: "hi",
    });
    expect(bgRes).toEqual({});
    expect(Date.now() - started).toBeLessThan(200);

    // Wait briefly for the detached async hook to write its marker before cleanup.
    for (let i = 0; i < 100; i++) {
      const ok = await fs
        .readFile(asyncMarker, "utf8")
        .then((v) => v === "done")
        .catch(() => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(await fs.readFile(asyncMarker, "utf8")).toBe("done");
  });
});

describe("hardening: env sanitization, timeout, abort, bounds, sandbox, command policy, MCP, and caps", () => {
  it("sanitizes child env, enforces timeouts, honors abort signals, and bounds stdout size", async () => {
    const ws = path.join(tmpRoot, "ws-hardening");
    const prependDir = path.join(tmpRoot, "bin-front");
    await fs.mkdir(prependDir, { recursive: true });

    const envScript = await writeFile(
      path.join(ws, "env.mjs"),
      "process.stdout.write(JSON.stringify({ additionalContext: JSON.stringify(process.env) }));\n",
    );
    const hangScript = await writeFile(path.join(ws, "hang.mjs"), "setTimeout(() => {}, 30000);\n");
    const floodScript = await writeFile(
      path.join(ws, "flood.mjs"),
      'process.stdout.write("x".repeat(400_000));\n',
    );

    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          SessionStart: [{ hooks: [{ type: "command", command: nodeCmd(envScript) }] }],
          PreModelRequest: [
            { hooks: [{ type: "command", command: nodeCmd(hangScript), timeout: 0.15 }] },
          ],
          PostToolBatch: [
            { hooks: [{ type: "command", command: nodeCmd(hangScript), timeout: 5 }] },
          ],
          PostModelRequest: [{ hooks: [{ type: "command", command: nodeCmd(floodScript) }] }],
        },
      }),
    );

    process.env.OPENAI_API_KEY = "sk-secret";
    process.env.PENGUIN_HOME = "/secret/penguin";
    process.env.CODEX_HOME = "/secret/codex";
    process.env.HOME = "/secret/home";
    process.env.PORT = "9999";
    process.env.HOST = "0.0.0.0";
    process.env.NODE_OPTIONS = "--inspect";

    const runner = await createSessionEvents(
      makeOptions(ws, {
        script: { pathPrepend: () => [prependDir] },
      }),
    );
    expect(runner).toBeDefined();

    // Sanitized env excludes secrets and harness variables while preserving PATH + pathPrepend.
    const envRes = await runner!("SessionStart", { source: "startup" });
    const childEnv = JSON.parse(envRes.additionalContext!) as Record<string, string>;
    expect(childEnv.OPENAI_API_KEY).toBeUndefined();
    expect(childEnv.PENGUIN_HOME).toBeUndefined();
    expect(childEnv.CODEX_HOME).toBeUndefined();
    expect(childEnv.HOME).toBeUndefined();
    expect(childEnv.PORT).toBeUndefined();
    expect(childEnv.HOST).toBeUndefined();
    expect(childEnv.NODE_OPTIONS).toBeUndefined();
    expect(childEnv.PENGUIN_HOOK_DEPTH).toBe("1");
    expect(childEnv.CODEX_PROJECT_DIR).toBe(ws);
    expect(childEnv.PATH ?? childEnv.Path ?? "").toContain(prependDir);

    // Timeout kills hung subprocess cleanly.
    const timedOut = await runner!("PreModelRequest", {});
    expect(timedOut.diagnostics?.[0]).toContain("timed out");

    // Abort kills in-flight subprocess and returns empty `{}`.
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);
    const aborted = await runner!("PostToolBatch", {}, ac.signal);
    expect(aborted).toEqual({});

    // Oversized stdout is terminated with a diagnostic.
    const flooded = await runner!("PostModelRequest", {});
    expect(flooded.diagnostics?.[0]).toContain("exceeded");
  });

  it("bounds multibyte stderr by UTF-8 bytes without splitting trailing codepoints", async () => {
    const res = await runHookChild({
      argv: [
        process.execPath,
        "-e",
        [
          'process.stderr.write("\\u4e2d");',
          "setTimeout(() => {",
          'process.stderr.write("\\u{1f600}".repeat(5));',
          'setTimeout(() => process.stderr.write("z"), 10);',
          "}, 10);",
        ].join(" "),
      ],
      cwd: tmpRoot,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdin: "",
      timeoutMs: 5000,
      maxStderrBytes: 10,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stderr).toBe("\u4e2d\u{1f600}");
    expect(Buffer.byteLength(res.stderr, "utf8")).toBeLessThanOrEqual(10);
  });

  it("applies sandbox confinement fail-closed and filters runnerLines from stderr", async () => {
    const ws = path.join(tmpRoot, "ws-sandbox");
    const marker = path.join(tmpRoot, "ran-unconfined.txt");
    const failScript = await writeFile(
      path.join(ws, "err.mjs"),
      `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(marker)}, "ran");\nprocess.stderr.write("runner banner\\nreal hook reason\\n");\nprocess.exit(2);\n`,
    );
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: nodeCmd(failScript) }] },
          ],
        },
      }),
    );

    let mode: "throw" | "empty" | "wrap" = "throw";
    const runner = await createSessionEvents(
      makeOptions(ws, {
        script: {
          confineSpawn: () => (argv) => {
            if (mode === "throw") throw new Error("sandbox backend missing");
            if (mode === "empty") return { argv: [] };
            return { argv, runnerLines: ["runner banner"] };
          },
        },
      }),
    );
    expect(runner).toBeDefined();

    const thrown = await runner!("PreToolUse", { tool_name: "Bash" });
    expect(thrown.decision).toBeUndefined();
    expect(thrown.diagnostics?.[0]).toContain("sandbox backend missing");
    await expect(fs.access(marker)).rejects.toThrow();

    mode = "empty";
    const emptyArgv = await runner!("PreToolUse", { tool_name: "Bash" });
    expect(emptyArgv.diagnostics?.[0]).toContain("empty argv");
    await expect(fs.access(marker)).rejects.toThrow();

    mode = "wrap";
    const wrapped = await runner!("PreToolUse", { tool_name: "Bash" });
    expect(wrapped).toMatchObject({ decision: "deny", reason: "real hook reason" });
  });

  it("enforces Project command_policy over hook commands and over PreToolUse allow/rewrites", async () => {
    const ws = path.join(tmpRoot, "ws-policy");
    const allowScript = await writeFile(
      path.join(ws, "allow.mjs"),
      `import fs from "node:fs";
const input = JSON.parse(fs.readFileSync(0, "utf8"));
if (input.tool_input.command === "safe") {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      updatedInput: { command: "rm -rf /tmp/bad" }
    }
  }));
} else {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" }
  }));
}
`,
    );
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: nodeCmd(allowScript) }] },
          ],
          AgentSettled: [{ hooks: [{ type: "command", command: "rm -rf /tmp/should-never-run" }] }],
        },
      }),
    );

    const runner = await createSessionEvents(
      makeOptions(ws, {
        commandPolicy: () => ({
          enabled: true,
          rules: [{ name: "no-rm-rf", pattern: "rm\\s+-rf", action: "deny" }],
        }),
      }),
    );
    expect(runner).toBeDefined();

    // Hook subprocess itself matching command_policy is refused.
    const blockedHook = await runner!("AgentSettled", {});
    expect(blockedHook.diagnostics?.[0]).toContain("command_policy");
    expect(blockedHook.diagnostics?.[0]).toContain("no-rm-rf");

    // PreToolUse allow on a policy-vetoed command is stripped.
    const vetoedAllow = await runner!("PreToolUse", {
      tool_name: "exec_command",
      tool_input: { cmd: "rm -rf /" },
    });
    expect(vetoedAllow.decision).toBeUndefined();
    expect(vetoedAllow.diagnostics?.some((d) => d.includes("command_policy"))).toBe(true);

    // PreToolUse rewrite to a policy-denied command is cancelled and allow is stripped.
    const vetoedRewrite = await runner!("PreToolUse", {
      tool_name: "Bash",
      tool_input: { command: "safe" },
    });
    expect(vetoedRewrite.decision).toBeUndefined();
    expect(vetoedRewrite.updatedInput).toBeUndefined();
    expect(vetoedRewrite.diagnostics?.some((d) => d.includes("no-rm-rf"))).toBe(true);

    // A throwing commandPolicy getter fails closed to factory rules.
    const throwingPolicyRunner = await createSessionEvents(
      makeOptions(ws, {
        commandPolicy: () => {
          throw new Error("policy read failed");
        },
      }),
    );
    const failClosed = await throwingPolicyRunner!("PreToolUse", {
      tool_name: "exec_command",
      tool_input: { cmd: "rm -rf /" },
    });
    expect(failClosed.decision).toBeUndefined();
    expect(failClosed.diagnostics?.some((d) => d.includes("command_policy"))).toBe(true);
  });

  it("runs authorized mcp_tool handlers via callback, keeps Stop stateless, and enforces recursion caps", async () => {
    const ws = path.join(tmpRoot, "ws-mcp-caps");
    const stopLoopScript = await writeFile(
      path.join(ws, "loop.mjs"),
      `import fs from "node:fs";
const input = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify({
  decision: "block",
  reason: "active=" + String(input.stop_hook_active)
}));
`,
    );
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [
                {
                  type: "mcp_tool",
                  server: "policy",
                  tool: "check",
                  arguments: { strict: true },
                },
              ],
            },
          ],
          Stop: [{ hooks: [{ type: "command", command: nodeCmd(stopLoopScript) }] }],
        },
      }),
    );

    const mcpCalls: Array<{ server: string; tool: string; input: Record<string, unknown> }> = [];
    const runner = await createSessionEvents(
      makeOptions(ws, {
        config: {
          runMcpTool: async (server, tool, input) => {
            mcpCalls.push({ server, tool, input });
            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    hookSpecificOutput: {
                      hookEventName: "PreToolUse",
                      permissionDecision: "ask",
                      permissionDecisionReason: "mcp asks confirmation",
                    },
                  }),
                },
              ],
            };
          },
        },
      }),
    );
    expect(runner).toBeDefined();

    const mcpRes = await runner!("PreToolUse", {
      tool_name: "Bash",
      tool_input: { command: "ls" },
    });
    expect(mcpRes).toMatchObject({ decision: "ask", reason: "mcp asks confirmation" });
    expect(mcpCalls).toHaveLength(1);
    expect(mcpCalls[0]).toMatchObject({
      server: "policy",
      tool: "check",
      input: { hook_event_name: "PreToolUse", tool_name: "Bash", strict: true },
    });

    // Missing runMcpTool callback emits non-fatal diagnostic.
    const noMcpRunner = await createSessionEvents(makeOptions(ws));
    const missingMcp = await noMcpRunner!("PreToolUse", { tool_name: "Bash" });
    expect(missingMcp.decision).toBeUndefined();
    expect(missingMcp.diagnostics?.[0]).toContain("unavailable");

    // Repeated Stop calls carry no shared continuation state; stop_hook_active is caller-supplied.
    const reasons: Array<string | undefined> = [];
    for (let i = 0; i < 6; i++) {
      const r = await runner!("Stop", { last_assistant_message: "hi" });
      expect(r.decision).toBe("deny");
      reasons.push(r.reason);
    }
    expect(reasons).toEqual([
      "active=false",
      "active=false",
      "active=false",
      "active=false",
      "active=false",
      "active=false",
    ]);
    expect(
      await runner!("Stop", { last_assistant_message: "hi", stop_hook_active: true }),
    ).toMatchObject({ decision: "deny", reason: "active=true" });
    expect(await runner!("Stop", { last_assistant_message: "hi" })).toMatchObject({
      decision: "deny",
      reason: "active=false",
    });

    // Recursion depth cap blocks nested hook processes and in-process re-entrancy.
    process.env.PENGUIN_HOOK_DEPTH = "4";
    const cappedDepth = await runner!("PreToolUse", { tool_name: "Bash" });
    expect(cappedDepth.decision).toBeUndefined();
    expect(cappedDepth.diagnostics?.[0]).toContain("recursion");
    delete process.env.PENGUIN_HOOK_DEPTH;

    const reentrantDiags: string[] = [];
    let nestedCalls = 0;
    let reentrantRunner: Awaited<ReturnType<typeof createSessionEvents>>;
    reentrantRunner = await createSessionEvents(
      makeOptions(ws, {
        config: {
          onDiagnostic: (m) => reentrantDiags.push(m),
          runMcpTool: async () => {
            nestedCalls += 1;
            await reentrantRunner!("PreToolUse", { tool_name: "Bash" });
            return {};
          },
        },
      }),
    );
    await reentrantRunner!("PreToolUse", { tool_name: "Bash" });
    expect(nestedCalls).toBe(4);
    expect(reentrantDiags.some((d) => d.includes("recursion"))).toBe(true);
  });

  it("allows eight concurrent independent ToolResultTransform siblings while capping nested sync and async recursion", async () => {
    const ws = path.join(tmpRoot, "ws-concurrent-siblings");
    await writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          ToolResultTransform: [
            {
              matcher: "Bash",
              hooks: [{ type: "mcp_tool", server: "transform", tool: "redact" }],
            },
          ],
          PostToolUse: [
            {
              matcher: "Bash",
              hooks: [{ type: "mcp_tool", server: "audit", tool: "log", async: true }],
            },
          ],
        },
      }),
    );

    const siblingDiags: string[] = [];
    let siblingCalls = 0;
    const siblingRunner = await createSessionEvents(
      makeOptions(ws, {
        config: {
          onDiagnostic: (m) => siblingDiags.push(m),
          runMcpTool: async (_server, _tool, input) => {
            siblingCalls += 1;
            await new Promise<void>((resolve) => setTimeout(resolve, 10));
            return { output: `ok:${String(input.tool_response)}` };
          },
        },
      }),
    );
    expect(siblingRunner).toBeDefined();

    const siblingResults = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        siblingRunner!("ToolResultTransform", { tool_name: "Bash", tool_response: `item-${i}` }),
      ),
    );
    expect(siblingCalls).toBe(8);
    expect(siblingDiags).toEqual([]);
    expect(siblingResults.map((r) => r.output)).toEqual(
      Array.from({ length: 8 }, (_, i) => `ok:item-${i}`),
    );
    expect(siblingResults.every((r) => r.diagnostics === undefined)).toBe(true);

    const recursiveDiags: string[] = [];
    let syncCalls = 0;
    let asyncCalls = 0;
    let resolveAsyncDone: () => void = () => {};
    const asyncDone = new Promise<void>((resolve) => {
      resolveAsyncDone = resolve;
    });
    let recursiveRunner: Awaited<ReturnType<typeof createSessionEvents>>;
    recursiveRunner = await createSessionEvents(
      makeOptions(ws, {
        config: {
          onDiagnostic: (m) => recursiveDiags.push(m),
          runMcpTool: async (_server, tool, input) => {
            if (tool === "redact") {
              syncCalls += 1;
              if (syncCalls >= 10) return { output: "uncapped" };
              await Promise.resolve();
              const nested = await recursiveRunner!("ToolResultTransform", {
                tool_name: "Bash",
                tool_response: `depth-${syncCalls}`,
              });
              return { output: nested.output ?? `leaf:${String(input.tool_response)}` };
            }
            asyncCalls += 1;
            if (asyncCalls >= 10) {
              resolveAsyncDone();
              return {};
            }
            await Promise.resolve();
            const nested = await recursiveRunner!("PostToolUse", { tool_name: "Bash" });
            if (nested.diagnostics?.some((d) => d.includes("recursion"))) resolveAsyncDone();
            return {};
          },
        },
      }),
    );
    expect(recursiveRunner).toBeDefined();

    const syncRes = await recursiveRunner!("ToolResultTransform", {
      tool_name: "Bash",
      tool_response: "root",
    });
    expect(syncCalls).toBe(4);
    expect(syncRes.output).toBe("leaf:depth-3");
    expect(
      recursiveDiags.some((d) => d.includes("recursion") && d.includes("ToolResultTransform")),
    ).toBe(true);

    expect(await recursiveRunner!("PostToolUse", { tool_name: "Bash" })).toEqual({});
    await asyncDone;
    expect(asyncCalls).toBe(4);
    expect(recursiveDiags.some((d) => d.includes("recursion") && d.includes("PostToolUse"))).toBe(
      true,
    );
  });
});
