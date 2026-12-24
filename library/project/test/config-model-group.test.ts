/**
 * Integration tests for the group form of `penguin config model` (run through commander's
 * parseAsync for the full command path): `model add --provider <group>` without `--model-id`
 * writes the group's connection to `[providers.<id>]` in the hidden .project_config.toml under
 * --root (mode 0600), sets and clears each field on its own, takes a protocol on any group but
 * Penguin Go (fixed to mmsp, for its models too), and never touches a model's own value; the
 * flags that describe one model, and a base URL that is not an absolute http(s) URL, are refused
 * there.
 * `model remove --provider <group>` without `--model-id` drops the table and keeps the models.
 * `model add --model-id … --api-key` stores the key on the group and says so; it stays on the model
 * when that already has its own, when the group holds another key, or when the group's key would not
 * reach the model. `--api-key-scope` names the place, and is refused where it cannot be followed.
 * A key new on a group says how many of its models ran on an environment key, or on none, until
 * then, counting the models it reaches after the command.
 * The `--clear-*` flags clear a model's own value too. `model list` prints the groups' tables,
 * then what each model is used with, read from the file alone: a group value marked
 * `(provider)`, nothing from the catalog, and the group key only where it reaches the model.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { parse as parseToml } from "smol-toml";
import {
  DEFAULT_PROJECT_ID,
  projectConfigPath,
  renderProjectConfigToml,
} from "@prismshadow/penguin-core";
import { registerConfigCommand } from "../src/cli/config.js";
import { configEn, type ConfigMessages } from "../src/cli/config.messages.js";
import { seedProject } from "./seeded-project.js";

/** The config command's bundle in English: the locale, the shared options it registers, and its own groups. */
const messages: ConfigMessages = {
  language: "en",
  common: {
    projectId: "Project id",
    agentId: "Agent id",
    root: "Data root directory (overrides PENGUIN_HOME and ~/.penguin/data)",
  },
  error: (message) => `[error] ${message}`,
  ...configEn,
};

let tmpHome: string;
let tmpRoot: string;
let prevHome: string | undefined;

beforeEach(async () => {
  prevHome = process.env.PENGUIN_HOME;
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cli-home-"));
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cli-root-"));
  // A Project as the server seeds one: core's own default carries no models.
  await seedProject(tmpRoot);
  process.env.PENGUIN_HOME = tmpHome;
});

afterEach(async () => {
  if (prevHome === undefined) delete process.env.PENGUIN_HOME;
  else process.env.PENGUIN_HOME = prevHome;
  await fs.rm(tmpHome, { recursive: true, force: true });
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

/**
 * Runs a `penguin config model …` command, capturing stdout / stderr and the exit code
 * (commander usage errors are thrown under exitOverride and turned into a non-zero code).
 */
async function run(args: string[]): Promise<{ out: string; err: string; code: number }> {
  const program = new Command();
  program.exitOverride();
  registerConfigCommand(program.command("config"), messages);
  const out: string[] = [];
  const err: string[] = [];
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    err.push(String(chunk));
    return true;
  });
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync(["node", "penguin", "config", "model", ...args, "--root", tmpRoot]);
    return { out: out.join(""), err: err.join(""), code: Number(process.exitCode ?? 0) };
  } catch (e) {
    const exitCode = (e as { exitCode?: number }).exitCode;
    return { out: out.join(""), err: err.join(""), code: exitCode || 1 };
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
    process.exitCode = prevExitCode;
  }
}

interface StoredConfig {
  providers?: Record<string, Record<string, unknown>>;
  models: Array<Record<string, unknown>>;
}

const configFile = (): string => projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID);

async function readConfig(): Promise<StoredConfig> {
  return parseToml(await fs.readFile(configFile(), "utf8")) as unknown as StoredConfig;
}

/** The `model list` line of one (provider, model_id) pair. */
async function listLine(provider: string, modelId: string): Promise<string | undefined> {
  const list = await run(["list"]);
  return list.out
    .split("\n")
    .find(
      (l) =>
        l.trim().replace(/^\* /, "").split(/\s+/).slice(0, 2).join(" ") ===
        `${provider} ${modelId}`,
    );
}

/** The line of one group in the `Groups:` block of `model list`. */
async function groupLine(group: string): Promise<string | undefined> {
  const list = await run(["list"]);
  const [groups = ""] = list.out.split("Models:");
  return groups.split("\n").find((l) => l.split(/\s+/)[0] === group);
}

describe("penguin config model add without --model-id: the group's connection", () => {
  it("writes the group key once under --root (0600), and the group's models use it", async () => {
    const set = await run(["add", "--provider", "tokendance", "--api-key", "td-group-key-aaaa"]);
    expect(set.code).toBe(0);

    if (process.platform !== "win32") {
      expect((await fs.stat(configFile())).mode & 0o777).toBe(0o600);
    }
    // --root beats PENGUIN_HOME.
    await expect(fs.access(projectConfigPath(tmpHome, DEFAULT_PROJECT_ID))).rejects.toThrow();

    const stored = await readConfig();
    expect(stored.providers?.tokendance?.api_key).toBe("td-group-key-aaaa");
    expect(typeof stored.providers?.tokendance?.created_at).toBe("string");
    // The key is stored on the group, not copied onto its rows.
    const rows = stored.models.filter((m) => m.provider === "tokendance");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((m) => m.api_key === undefined)).toBe(true);

    const line = await listLine("tokendance", "kimi-k3");
    expect(line).toContain("api_key=****aaaa (provider)");
    expect(await groupLine("tokendance")).toContain("api_key=****aaaa");
    expect((await run(["list"])).out).not.toContain("td-group-key-aaaa");
  });

  it("stores a key typed for one model on its group, and a second, different one on its own model", async () => {
    const model = (id: string, key: string, ...more: string[]) =>
      run(["add", "--provider", "tokendance", "--model-id", id, "--api-key", key, ...more]);
    const first = await model("kimi-k3", "td-first-key-aaaa");
    expect(first.out).toContain("stored for all models of tokendance");
    expect(await listLine("tokendance", "kimi-k3")).toContain("api_key=****aaaa (provider)");
    expect(await listLine("tokendance", "glm-5.3")).toContain("api_key=****aaaa (provider)");

    const second = await model("glm-5.3", "td-second-key-bbbb");
    expect(second.out).toContain("model_id=glm-5.3) only");
    expect(await listLine("tokendance", "glm-5.3")).toMatch(/api_key=\*{4}bbbb(\s|$)/);
    expect(await listLine("tokendance", "kimi-k3")).toContain("api_key=****aaaa (provider)");

    // Asked for by name, the group's key is replaced and the model follows it again.
    await model("glm-5.3", "td-third-key-cccc", "--api-key-scope", "provider");
    expect(await listLine("tokendance", "glm-5.3")).toContain("api_key=****cccc (provider)");
    expect(await listLine("tokendance", "kimi-k3")).toContain("api_key=****cccc (provider)");
    expect(`${first.out}${second.out}`).not.toMatch(/td-(first|second)-key/);
  });

  it("replaces the key of a model that has its own, and leaves the group without one", async () => {
    const add = (key: string, ...more: string[]) =>
      run(["add", "--provider", "tokendance", "--model-id", "kimi-k3", "--api-key", key, ...more]);
    await add("td-own-key-aaaa", "--api-key-scope", "model");
    expect((await add("td-newer-key-bbbb")).out).toContain("model_id=kimi-k3) only");
    expect(await listLine("tokendance", "kimi-k3")).toMatch(/api_key=\*{4}bbbb(\s|$)/);
    expect((await readConfig()).providers?.tokendance?.api_key).toBeUndefined();
  });

  it("says which models a key new on the group switches off the environment's key, or off none", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-env-invented-0001");
    try {
      const keyed = ["--api-key", "sk-ds-invented-0002"];
      const one = await run([
        "add",
        "--provider",
        "deepseek",
        "--model-id",
        "deepseek-flash",
        ...keyed,
      ]);
      expect(one.out).toMatch(/\d+ models that used DEEPSEEK_API_KEY from the environment now/);
      expect(one.out).not.toContain("sk-env-invented");
      // The group has the key now: no model is left for a second one to switch.
      const again = await run(["add", "--provider", "deepseek", ...keyed]);
      expect(again.out).not.toContain("DEEPSEEK_API_KEY");
    } finally {
      vi.unstubAllEnvs();
    }
    const vllm = await run(["add", "--provider", "vllm", "--api-key", "vllm-invented-key-0003"]);
    expect(vllm.out).toMatch(/\d+ models that were used without a key now send this one/);
  });

  /**
   * One command that sets the group's key and base URL together: the models the key reaches are
   * the ones the new base URL makes reachable, whatever they were before it.
   */
  describe("counts the models a key switches once the same command has moved the base URL", () => {
    const VLLM = "openai-chat-vllm-adapter";
    const DEEPSEEK = "https://api.deepseek.com";
    const PROXY = "https://proxy.invalid/v1";
    const LAB = "https://lab.invalid/v1";
    const LOCAL = "http://127.0.0.1:25752/v1";
    const BOX = "http://10.0.0.5:8000/v1";
    const OWN = "sk-row-invented-0002";
    interface Case {
      what: string;
      provider: string;
      moveTo: string;
      group?: { base_url?: string; client_type?: string };
      models: { model_id: string; base_url?: string; client_type?: string; api_key?: string }[];
      env: string[];
      /** How many stop using each variable, and how many were used without a key. */
      says: Record<string, number>;
    }
    const cases: Case[] = [
      {
        what: "a model on the client's default host, written out",
        provider: "deepseek",
        moveTo: DEEPSEEK,
        models: [
          { model_id: "deepseek-flash" },
          { model_id: "deepseek-v4-pro" },
          { model_id: "deepseek-search", base_url: PROXY },
          { model_id: "deepseek-old", base_url: DEEPSEEK },
        ],
        env: ["DEEPSEEK_API_KEY"],
        says: { DEEPSEEK_API_KEY: 3 },
      },
      {
        what: "the same, all but one following the group",
        provider: "deepseek",
        moveTo: DEEPSEEK,
        models: [
          { model_id: "deepseek-flash" },
          { model_id: "deepseek-v4-pro" },
          { model_id: "deepseek-search", base_url: DEEPSEEK },
          { model_id: "deepseek-old" },
        ],
        env: ["DEEPSEEK_API_KEY"],
        says: { DEEPSEEK_API_KEY: 4 },
      },
      {
        what: "the same, beside models with keys of their own",
        provider: "deepseek",
        moveTo: DEEPSEEK,
        models: [
          { model_id: "deepseek-flash", api_key: OWN },
          { model_id: "deepseek-v4-pro", api_key: OWN },
          { model_id: "deepseek-search" },
          { model_id: "deepseek-old", base_url: DEEPSEEK },
        ],
        env: ["DEEPSEEK_API_KEY"],
        says: { DEEPSEEK_API_KEY: 2 },
      },
      {
        what: "the same, beside models that stay on another host",
        provider: "deepseek",
        moveTo: DEEPSEEK,
        models: [
          { model_id: "deepseek-flash", base_url: DEEPSEEK },
          { model_id: "deepseek-v4-pro" },
          { model_id: "deepseek-search", base_url: PROXY },
          { model_id: "deepseek-old", base_url: PROXY },
        ],
        env: ["DEEPSEEK_API_KEY"],
        says: { DEEPSEEK_API_KEY: 2 },
      },
      {
        what: "an open server the group moves to, and a model on a variable",
        provider: "my-lab",
        moveTo: LAB,
        group: { client_type: "mmsp" },
        models: [
          { model_id: "claude-opus-5", base_url: LAB },
          { model_id: "gpt-5.5", client_type: VLLM },
          { model_id: "home", api_key: OWN },
        ],
        env: ["VLLM_API_KEY"],
        says: { VLLM_API_KEY: 1, none: 1 },
      },
      {
        what: "an open server the group leaves",
        provider: "my-lab",
        moveTo: LAB,
        group: { base_url: LOCAL, client_type: VLLM },
        models: [
          { model_id: "claude-opus-5" },
          { model_id: "gpt-5.5", base_url: LOCAL },
          { model_id: "home" },
        ],
        env: [],
        says: { none: 2 },
      },
      {
        what: "an open server only one model was on",
        provider: "my-lab",
        moveTo: LOCAL,
        models: [
          { model_id: "claude-opus-5", base_url: LOCAL, client_type: "mmsp" },
          { model_id: "gpt-5.5", base_url: LAB },
          { model_id: "home", base_url: LOCAL },
        ],
        env: [],
        says: { none: 1 },
      },
      {
        what: "a vLLM server another model was on already",
        provider: "vllm",
        moveTo: BOX,
        group: { base_url: "http://127.0.0.1:8000/v1", client_type: VLLM },
        models: [
          { model_id: "guarded", base_url: BOX },
          { model_id: "open", api_key: OWN },
          { model_id: "third", api_key: OWN },
        ],
        env: [],
        says: { none: 1 },
      },
      {
        what: "a vLLM server beside a model on the variable",
        provider: "vllm",
        moveTo: BOX,
        models: [
          { model_id: "guarded", client_type: VLLM },
          { model_id: "open", base_url: BOX, client_type: VLLM },
          { model_id: "third" },
        ],
        env: ["VLLM_API_KEY"],
        says: { VLLM_API_KEY: 1, none: 1 },
      },
    ];
    afterEach(() => void vi.unstubAllEnvs());

    it.each(cases)("$what", async ({ provider, moveTo, group, models, env, says }) => {
      for (const name of ["DEEPSEEK_API_KEY", "VLLM_API_KEY", "MMSP_API_KEY", "OPENAI_API_KEY"]) {
        vi.stubEnv(name, env.includes(name) ? "sk-env-invented-0001" : "");
      }
      const table = {
        providers: group === undefined ? {} : { [provider]: group },
        models: models.map((m) => ({ provider, ...m })),
      };
      await fs.writeFile(configFile(), renderProjectConfigToml(table));
      const key = ["--api-key", "sk-typed-invented-0003"];
      const set = await run(["add", "--provider", provider, ...key, "--base-url", moveTo]);
      expect(set.code).toBe(0);
      const said: Record<string, number> = {};
      for (const [, n, variable] of set.out.matchAll(/(\d+) models? that used (\S+) from the/g)) {
        said[variable!] = Number(n);
      }
      const none = /(\d+) models? that (?:was|were) used without a key/.exec(set.out);
      if (none !== null) said.none = Number(none[1]);
      expect(said).toEqual(says);
    });
  });

  it("keeps a key on a model the group's key would not reach, and refuses to put it on the group", async () => {
    const elsewhere = [
      ...["add", "--provider", "tokendance", "--model-id", "kimi-k3"],
      ...["--base-url", "https://elsewhere.example/v1", "--api-key", "td-own-key-dddd"],
    ];
    const seeded = await fs.readFile(configFile(), "utf8");
    const refused = await run([...elsewhere, "--api-key-scope", "provider"]);
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("would not reach model");
    expect(await fs.readFile(configFile(), "utf8")).toBe(seeded);

    expect((await run(elsewhere)).code).toBe(0);
    expect(await listLine("tokendance", "kimi-k3")).toMatch(/api_key=\*{4}dddd(\s|$)/);
    expect((await readConfig()).providers?.tokendance?.api_key).toBeUndefined();
  });

  it("leaves a model's own key in place and says how many models keep their own", async () => {
    await run([
      "add",
      "--provider",
      "tokendance",
      "--model-id",
      "kimi-k3",
      "--api-key",
      "td-own-key-bbbb",
      "--api-key-scope",
      "model",
    ]);

    const set = await run(["add", "--provider", "tokendance", "--api-key", "td-group-key-aaaa"]);
    expect(set.code).toBe(0);
    expect(set.out).toContain("1 model sets its own value and is unaffected");

    const stored = await readConfig();
    const own = stored.models.find((m) => m.provider === "tokendance" && m.model_id === "kimi-k3");
    expect(own?.api_key).toBe("td-own-key-bbbb");
    // The override is used as the model's own; its neighbours follow the group.
    expect(await listLine("tokendance", "kimi-k3")).toMatch(/api_key=\*{4}bbbb(\s|$)/);
    expect(await listLine("tokendance", "glm-5.3")).toContain("api_key=****aaaa (provider)");
  });

  it("a group key does not reach a model whose own base URL is on another host, and the count says so", async () => {
    // Custom's preset carries its own endpoint; a key issued for the group's endpoint (or for
    // no endpoint at all) is not sent there.
    const set = await run(["add", "--provider", "custom", "--api-key", "custom-key-cccc"]);
    expect(set.code).toBe(0);
    expect(set.out).toContain("1 model sets its own value and is unaffected");
    expect(await listLine("custom", "Atria-Dawn")).toContain("api_key=-");

    // A model added without a base URL of its own goes where the group goes and takes the key.
    await run([
      "add",
      "--provider",
      "custom",
      "--base-url",
      "http://127.0.0.1:11434/v1",
      "--client-type",
      "openai-chat",
    ]);
    await run(["add", "--provider", "custom", "--model-id", "qwen3.8-27b-local"]);
    expect(await listLine("custom", "qwen3.8-27b-local")).toContain("api_key=****cccc (provider)");
    expect(await listLine("custom", "Atria-Dawn")).toContain("api_key=-");
  });

  it("sets and clears each field on its own; a cleared field falls to the client default, never to the catalog", async () => {
    // A new Project's file already holds OpenRouter's endpoint and protocol on the group.
    expect(await groupLine("openrouter")).toMatch(
      /base_url=https:\/\/openrouter\.ai\/api\/v1\s+client_type=openai-responses\s+api_key=-/,
    );
    await run([
      "add",
      "--provider",
      "openrouter",
      "--base-url",
      "https://proxy.example/openrouter/v1",
      "--client-type",
      "openai-chat",
    ]);
    const followed = await listLine("openrouter", "openrouter/free");
    expect(followed).toContain("client_type=openai-chat (provider)");
    expect(followed).toContain("base_url=https://proxy.example/openrouter/v1 (provider)");

    const cleared = await run(["add", "--provider", "openrouter", "--clear-base-url"]);
    expect(cleared.code).toBe(0);
    expect((await readConfig()).providers?.openrouter).toEqual({ client_type: "openai-chat" });
    // Cleared: nothing stands in for it; the model goes to its client's default endpoint.
    expect(await listLine("openrouter", "openrouter/free")).not.toContain("base_url=");
    expect(await groupLine("openrouter")).toContain("base_url=-");

    await run(["add", "--provider", "openrouter", "--clear-client-type"]);
    expect((await readConfig()).providers?.openrouter).toBeUndefined();
    expect(await listLine("openrouter", "openrouter/free")).not.toContain("client_type=");
    expect(await groupLine("openrouter")).toBeUndefined();
  });

  it("any group takes a protocol, OpenCode Go included; a model's own protocol still wins", async () => {
    const set = await run(["add", "--provider", "opencode-go", "--client-type", "openai-chat"]);
    expect(set.code).toBe(0);
    expect((await readConfig()).providers?.["opencode-go"]?.client_type).toBe("openai-chat");
    // The OpenCode Go presets store their own protocol, which the group's does not override.
    const messages = await listLine("opencode-go", "qwen4-max");
    expect(messages).toContain("client_type=ant-messages");
    expect(messages).not.toContain("client_type=ant-messages (provider)");
  });

  it("Penguin Go's protocol is fixed to mmsp: another one, or clearing the group's, is refused", async () => {
    expect((await run(["add", "--provider", "penguin-go", "--client-type", "mmsp"])).code).toBe(0);
    const before = await fs.readFile(configFile(), "utf8");
    for (const args of [
      ["--client-type", "openai-chat"],
      ["--clear-client-type"],
      ["--model-id", "gemini-3.8-flash", "--client-type", "google-genai"],
    ]) {
      const refused = await run(["add", "--provider", "penguin-go", ...args]);
      expect(refused.code, args.join(" ")).toBe(1);
      expect(refused.err, args.join(" ")).toContain("mmsp");
    }
    expect(await fs.readFile(configFile(), "utf8")).toBe(before);
  });

  it("a group of the user's own takes its connection first, and the models added to it follow", async () => {
    const set = await run([
      "add",
      "--provider",
      "my-ollama",
      "--base-url",
      "http://127.0.0.1:11434/v1",
      "--client-type",
      "openai-chat",
      "--api-key",
      "ollama-placeholder-dddd",
    ]);
    expect(set.code).toBe(0);
    expect(set.out).toContain("has no models yet");

    const add = await run(["add", "--provider", "my-ollama", "--model-id", "qwen3.8-27b-local"]);
    expect(add.code).toBe(0);
    const row = (await readConfig()).models.find((m) => m.provider === "my-ollama");
    // Nothing is copied onto the row: not even the openai-chat default a custom-like model
    // gets when its group has no protocol to give it.
    expect(row).toEqual({ provider: "my-ollama", model_id: "qwen3.8-27b-local" });

    const line = await listLine("my-ollama", "qwen3.8-27b-local");
    expect(line).toContain("client_type=openai-chat (provider)");
    expect(line).toContain("api_key=****dddd (provider)");
    expect(line).toContain("base_url=http://127.0.0.1:11434/v1 (provider)");

    // The group exists through its models: its connection goes with the last of them.
    await run(["remove", "--provider", "my-ollama", "--model-id", "qwen3.8-27b-local"]);
    expect((await readConfig()).providers?.["my-ollama"]).toBeUndefined();
  });

  it("refuses the flags that describe one model, and writes nothing", async () => {
    const seeded = await fs.readFile(configFile(), "utf8");
    const rowOnly = [
      ["--context-window", "32768"],
      ["--max-tokens", "8000"],
      ["--vision"],
      ["--no-vision"],
      ["--fast-mode"],
      ["--no-fast-mode"],
      ["--price-output", "1"],
      ["--set-default"],
      ["--api-key-scope", "model"],
    ];
    for (const flags of rowOnly) {
      const refused = await run([
        "add",
        "--provider",
        "tokendance",
        "--api-key",
        "td-group-key-aaaa",
        ...flags,
      ]);
      expect(refused.code, flags.join(" ")).toBe(1);
      expect(refused.err, flags.join(" ")).toContain(
        "describe one model: add --model-id <upstream id>, or drop them to set the tokendance group's connection.",
      );
    }
    expect(await fs.readFile(configFile(), "utf8")).toBe(seeded);
  });

  it("refuses an ambiguous or empty request before anything is written", async () => {
    const seeded = await fs.readFile(configFile(), "utf8");
    const refusals = [
      ["--api-key", "td-group-key-aaaa", "--clear-api-key"],
      ["--api-key", " "],
      [],
    ];
    for (const flags of refusals) {
      const refused = await run(["add", "--provider", "tokendance", ...flags]);
      expect(refused.code, flags.join(" ")).toBe(1);
    }
    const nothing = await run(["add", "--provider", "tokendance"]);
    expect(nothing.err).toContain("Nothing to change for group tokendance");
    const badName = await run(["add", "--provider", "My Lab", "--base-url", "http://x/v1"]);
    expect(badName.code).toBe(1);
    expect(badName.err).toContain("My Lab");
    expect(await fs.readFile(configFile(), "utf8")).toBe(seeded);
  });

  it("refuses a group base URL that is not an absolute http(s) URL, and writes nothing", async () => {
    const seeded = await fs.readFile(configFile(), "utf8");
    for (const baseUrl of ["not-a-url", "127.0.0.1:11434/v1", "ftp://lab.example/v1"]) {
      const refused = await run(["add", "--provider", "my-lab", "--base-url", baseUrl]);
      expect(refused.code, baseUrl).toBe(1);
      expect(refused.err, baseUrl).toContain(`Invalid --base-url "${baseUrl}"`);
    }
    expect(await fs.readFile(configFile(), "utf8")).toBe(seeded);
  });
});

describe("penguin config model add --clear-* on one model", () => {
  it("clears the model's own key, base URL and protocol, after which it follows its group", async () => {
    await run([
      "add",
      "--provider",
      "my-lab",
      "--base-url",
      "https://lab.example/v1",
      "--api-key",
      "lab-group-key-eeee",
    ]);
    await run([
      "add",
      "--provider",
      "my-lab",
      "--model-id",
      "lab-1",
      "--api-key",
      "lab-own-key-ffff",
      "--base-url",
      "https://lab.example/other/v1",
      "--client-type",
      "openai-responses",
    ]);
    const own = (await readConfig()).models.find((m) => m.model_id === "lab-1");
    expect(own).toMatchObject({
      api_key: "lab-own-key-ffff",
      base_url: "https://lab.example/other/v1",
      client_type: "openai-responses",
    });

    const cleared = await run([
      "add",
      "--provider",
      "my-lab",
      "--model-id",
      "lab-1",
      "--clear-api-key",
      "--clear-base-url",
      "--clear-client-type",
    ]);
    expect(cleared.code).toBe(0);
    expect(cleared.out).toContain("Updated model (provider=my-lab, model_id=lab-1).");
    const row = (await readConfig()).models.find((m) => m.model_id === "lab-1");
    expect(row).toEqual({ provider: "my-lab", model_id: "lab-1" });
    const line = await listLine("my-lab", "lab-1");
    expect(line).toContain("api_key=****eeee (provider)");
    expect(line).toContain("base_url=https://lab.example/v1 (provider)");
  });

  it("refuses a value and its --clear-* flag together, or a blank value, on a model as on a group", async () => {
    await run(["add", "--provider", "custom", "--model-id", "keep-key", "--api-key", "sk-keep"]);
    for (const flags of [
      ["--api-key", "sk-other", "--clear-api-key"],
      ["--api-key", ""],
    ]) {
      const refused = await run([
        "add",
        "--provider",
        "custom",
        "--model-id",
        "keep-key",
        ...flags,
      ]);
      expect(refused.code, flags.join(" ")).toBe(1);
    }
    const row = (await readConfig()).models.find((m) => m.model_id === "keep-key");
    expect(row?.api_key).toBe("sk-keep");
  });
});

describe("penguin config model remove without --model-id: the group's connection", () => {
  it("drops the group's table and keeps its models, which then use the client defaults", async () => {
    await run(["add", "--provider", "openrouter", "--api-key", "sk-or-group-gggg"]);
    const before = (await readConfig()).models.filter((m) => m.provider === "openrouter").length;

    const removed = await run(["remove", "--provider", "openrouter"]);
    expect(removed.code).toBe(0);
    expect(removed.out).toContain(
      `Removed the openrouter group's connection. Its ${before} models stay; the ones without a value of their own now use the client defaults.`,
    );
    const stored = await readConfig();
    expect(stored.providers?.openrouter).toBeUndefined();
    expect(stored.models.filter((m) => m.provider === "openrouter")).toHaveLength(before);
    const line = await listLine("openrouter", "openrouter/free");
    expect(line).toContain("api_key=-");
    expect(line).not.toContain("base_url=");
  });

  it("refuses a group that stores no connection, pointing at --model-id", async () => {
    await run(["add", "--provider", "custom", "--model-id", "seed"]);
    const refused = await run(["remove", "--provider", "deepseek"]);
    expect(refused.code).toBe(1);
    expect(refused.err).toContain(
      "Group deepseek has no connection to remove. To remove a model, add --model-id <upstream id>.",
    );
    expect(
      (await readConfig()).models.some(
        (m) => m.provider === "deepseek" && m.model_id === "deepseek-flash",
      ),
    ).toBe(true);
  });
});

describe("penguin config model list", () => {
  it("prints the groups' stored connections above the models, keys masked", async () => {
    await run(["add", "--provider", "vllm", "--base-url", "http://10.0.0.5:8000/v1"]);
    const list = await run(["list"]);
    expect(list.code).toBe(0);
    expect(list.out.indexOf("Groups:")).toBeLessThan(list.out.indexOf("Models:"));
    expect(await groupLine("vllm")).toMatch(
      /^vllm\s+base_url=http:\/\/10\.0\.0\.5:8000\/v1\s+client_type=openai-chat-vllm-adapter\s+api_key=-$/,
    );
    // A vendor group that stores nothing has no line; its models go to the client defaults.
    expect(await groupLine("deepseek")).toBeUndefined();
  });
});
