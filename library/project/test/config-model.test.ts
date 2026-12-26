/**
 * Integration tests for `penguin config model add|default|vision|list|remove` (run through
 * commander's parseAsync for the full command path): --model-id always takes the
 * upstream id, paired with --provider to form a (provider, model_id) reference
 * (--provider is required on every subcommand that names an entry — the group is never
 * inferred — and default / vision / remove report an error when the reference isn't found in
 * models; no string concatenation is ever performed); remove also clears the default /
 * vision pointers that named the removed entry; --root
 * specifies the data root directory (takes priority over PENGUIN_HOME); persisted to a
 * single hidden .project_config.toml (mode 0600, credentials inline, provider and
 * model_id as separate columns); list displays provider and model_id as separate
 * columns.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { parse as parseToml } from "smol-toml";
import { DEFAULT_PROJECT_ID, projectConfigPath } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { registerConfigCommand } from "../src/cli/config.js";
import { configEn, type ConfigMessages } from "../src/cli/config.messages.js";
import { ProjectConfigService } from "../src/project-config-service.js";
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

interface TomlModelRef {
  provider: string;
  model_id: string;
}

/**
 * Runs a `penguin config model …` command, capturing stdout / stderr and the exit code
 * (without actually exiting the process; under exitOverride, commander usage errors —
 * such as a missing required option — are thrown as a CommanderError, which is
 * converted to a non-zero exit code).
 */
async function runModel(args: string[]): Promise<{ out: string; err: string; code: number }> {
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
    await program.parseAsync(["node", "penguin", "config", "model", ...args]);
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

describe("penguin config model add/list (--root plus provider / model_id stored as separate fields)", () => {
  it("--root beats PENGUIN_HOME: written to the hidden .project_config.toml under the given root (0600)", async () => {
    const add = await runModel([
      "add",
      "--model-id",
      "my-own-model",
      "--provider",
      "custom",
      "--api-key",
      "sk-root-secret-1",
      "--root",
      tmpRoot,
    ]);
    expect(add.code).toBe(0);
    // The named group is stored as a separate field, never concatenated into the id.
    expect(add.out).toContain("Added model (provider=custom, model_id=my-own-model).");

    const file = projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID);
    expect(path.basename(file)).toBe(".project_config.toml");
    // POSIX-only: Windows has no owner-only mode bits (chmod maps to the read-only attribute).
    if (process.platform !== "win32") {
      expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    }
    const parsed = parseToml(await fs.readFile(file, "utf8")) as {
      models: Array<Record<string, unknown>>;
    };
    const entry = parsed.models.find(
      (m) => m.provider === "custom" && m.model_id === "my-own-model",
    );
    expect(entry).toBeDefined();
    expect(entry?.api_key).toBe("sk-root-secret-1");
    // Concatenated storage id and request_model_id have been removed.
    expect(entry?.request_model_id).toBeUndefined();
    // The root directory pointed to by PENGUIN_HOME is unaffected.
    await expect(fs.access(projectConfigPath(tmpHome, DEFAULT_PROJECT_ID))).rejects.toThrow();

    // list also reads --root: provider and model_id as separate columns + masked api_key (the request column has been removed).
    const list = await runModel(["list", "--root", tmpRoot]);
    expect(list.code).toBe(0);
    const line = list.out.split("\n").find((l) => l.includes("my-own-model"));
    expect(line).toMatch(/custom\s+my-own-model/);
    expect(line).toContain("api_key=****et-1");
    expect(list.out).not.toContain("request=");
    expect(list.out).not.toContain("sk-root-secret-1");
  });

  it("naming an existing pair updates that preset entry in place; --set-default writes a pair reference", async () => {
    const add = await runModel([
      "add",
      "--model-id",
      "claude-sonnet-4-6",
      "--provider",
      "anthropic",
      "--set-default",
      "--root",
      tmpRoot,
    ]);
    expect(add.code).toBe(0);
    expect(add.out).toContain("Updated model (provider=anthropic, model_id=claude-sonnet-4-6).");
    expect(add.out).toContain("Default model: (provider=anthropic, model_id=claude-sonnet-4-6)");

    const parsed = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as unknown as { default_model: TomlModelRef; models: Array<Record<string, unknown>> };
    expect(parsed.default_model).toEqual({
      provider: "anthropic",
      model_id: "claude-sonnet-4-6",
    });
    expect(
      parsed.models.find((m) => m.provider === "anthropic" && m.model_id === "claude-sonnet-4-6"),
    ).toBeDefined();
  });

  it("--provider picks the grouping explicitly: a same-name upstream id does not clash with the preset entry (independent entries)", async () => {
    const add = await runModel([
      "add",
      "--model-id",
      "claude-sonnet-4-6",
      "--provider",
      "myproxy",
      "--base-url",
      "https://proxy.example/v1",
      "--root",
      tmpRoot,
    ]);
    expect(add.code).toBe(0);
    expect(add.out).toContain("Added model (provider=myproxy, model_id=claude-sonnet-4-6).");

    const list = await runModel(["list", "--root", tmpRoot]);
    const line = list.out.split("\n").find((l) => l.includes("myproxy"));
    expect(line).toMatch(/myproxy\s+claude-sonnet-4-6/);
    expect(line).toContain("base_url=https://proxy.example/v1");
    // The pre-existing anthropic entry remains (the (provider, model_id) pair naturally disambiguates).
    expect(list.out.split("\n").some((l) => /anthropic\s+claude-sonnet-4-6/.test(l))).toBe(true);
  });

  it("client_type defaults by grouping semantics (PRN-021): custom and self-built groups get openai-chat, a group whose table sets a protocol hands it over without writing it", async () => {
    // The custom group and self-hosted groups (--provider not a catalog value): default to client_type=openai-chat.
    await runModel([
      "add",
      "--model-id",
      "my-openai-proxy",
      "--provider",
      "custom",
      "--root",
      tmpRoot,
    ]);
    await runModel(["add", "--model-id", "in-house-1", "--provider", "mylab", "--root", tmpRoot]);
    // A new Project's [providers.vllm] sets the adapter and the local server's address for every
    // entry, the models a user serves included: the entry stores neither, and resolves to the
    // group's.
    await runModel([
      "add",
      "--model-id",
      "my-served-model",
      "--provider",
      "vllm",
      "--root",
      tmpRoot,
    ]);
    // An explicit --client-type is persisted as-is, not overridden by the default rule.
    await runModel([
      "add",
      "--model-id",
      "special-1",
      "--provider",
      "mylab",
      "--client-type",
      "verbatim-type",
      "--root",
      tmpRoot,
    ]);

    const parsed = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as { models: Array<Record<string, unknown>> };
    const by = (p: string, id: string) =>
      parsed.models.find((m) => m.provider === p && m.model_id === id)!;
    expect(by("custom", "my-openai-proxy").client_type).toBe("openai-chat");
    expect(by("mylab", "in-house-1").client_type).toBe("openai-chat");
    expect(by("vllm", "my-served-model").client_type).toBeUndefined();
    expect(by("vllm", "my-served-model").base_url).toBeUndefined();
    expect(by("mylab", "special-1").client_type).toBe("verbatim-type");
    const list = await runModel(["list", "--root", tmpRoot]);
    const vllmLine = list.out.split("\n").find((l) => l.includes("my-served-model"));
    expect(vllmLine).toContain("client_type=openai-chat-vllm-adapter (provider)");
    expect(vllmLine).toContain("base_url=http://127.0.0.1:8000/v1 (provider)");
  });

  it("refuses a NEW vendor-group entry whose id MMSP cannot route, and leaves the config untouched", async () => {
    // The Web App no longer offers an add entry point on a vendor group at all; this command
    // writes the same file without passing through the server, so it has to refuse the same
    // configuration rather than leave a second way into it.
    const stored = async (p: string, id: string) => {
      const parsed = parseToml(
        await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
      ) as { models: Array<Record<string, unknown>> };
      return parsed.models.find((m) => m.provider === p && m.model_id === id);
    };
    // One accepted add first, so there is a config file on disk for the refusal to leave alone.
    await runModel(["add", "--model-id", "seed", "--provider", "custom", "--root", tmpRoot]);
    const refused = await runModel([
      "add",
      "--model-id",
      "qwen/qwen3.8-flash-next",
      "--provider",
      "deepseek",
      "--root",
      tmpRoot,
    ]);
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("cannot be routed");
    expect(refused.err).toContain("custom group");
    expect(await stored("deepseek", "qwen/qwen3.8-flash-next")).toBeUndefined();

    // The same id is fine wherever the group itself answers the protocol question.
    const custom = await runModel([
      "add",
      "--model-id",
      "qwen/qwen3.8-flash-next",
      "--provider",
      "custom",
      "--base-url",
      "https://gateway.example/v1",
      "--root",
      tmpRoot,
    ]);
    expect(custom.code).toBe(0);

    // Naming its own protocol makes the id routable inside a vendor group; but a model that is
    // no preset is not added there by hand at all.
    const pinned = await runModel([
      "add",
      "--model-id",
      "qwen/qwen3.8-flash-next",
      "--provider",
      "deepseek",
      "--client-type",
      "openai-chat",
      "--root",
      tmpRoot,
    ]);
    expect(pinned.code).toBe(1);
    expect(pinned.err).toContain("cannot be added");
    expect(await stored("deepseek", "qwen/qwen3.8-flash-next")).toBeUndefined();
  });

  it("refuses a NEW entry that is no preset in a built-in group that takes no hand-added models, and takes a preset back", async () => {
    // The models PUT refuses the same rows; this command writes the file without the server,
    // so it enforces the rule again rather than leave a second door open.
    const file = projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID);
    const stored = async (p: string, id: string) => {
      const parsed = parseToml(await fs.readFile(file, "utf8")) as {
        models: Array<Record<string, unknown>>;
      };
      return parsed.models.find((m) => m.provider === p && m.model_id === id);
    };
    await runModel(["add", "--model-id", "seed", "--provider", "custom", "--root", tmpRoot]);
    // Two gateways and a vendor group, with ids each one's client would happily serve.
    for (const [provider, id] of [
      ["fireworks", "accounts/acme/models/some-model"],
      ["modelscope", "acme/some-model"],
      ["deepseek", "deepseek-v4-my-tune"],
    ] as const) {
      const refused = await runModel([
        "add",
        "--model-id",
        id,
        "--provider",
        provider,
        "--root",
        tmpRoot,
      ]);
      expect(refused.code, provider).toBe(1);
      expect(refused.err, provider).toContain("cannot be added");
      expect(refused.err, provider).toContain("custom group");
      expect(await stored(provider, id), provider).toBeUndefined();
    }
    // A preset the Project removed is the group's own model, and may come back.
    await runModel([
      "remove",
      "--model-id",
      "deepseek-v4-pro",
      "--provider",
      "deepseek",
      "--root",
      tmpRoot,
    ]);
    const back = await runModel([
      "add",
      "--model-id",
      "deepseek-v4-pro",
      "--provider",
      "deepseek",
      "--root",
      tmpRoot,
    ]);
    expect(back.code).toBe(0);
    expect(await stored("deepseek", "deepseek-v4-pro")).toBeDefined();
  });

  it("an entry already stored in a vendor group still updates, however its id routes", async () => {
    // Grandfathering, the same rule the models PUT applies: a row written before this rule
    // existed keeps every other operation working, so no legacy entry is left unmaintainable.
    const file = projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID);
    await runModel(["add", "--model-id", "seed", "--provider", "custom", "--root", tmpRoot]);
    await fs.appendFile(
      file,
      '\n[[models]]\nprovider = "deepseek"\nmodel_id = "legacy-fine-tune"\n' +
        '\n[[models]]\nprovider = "fireworks"\nmodel_id = "accounts/acme/models/legacy-pick"\n',
      "utf8",
    );

    const update = await runModel([
      "add",
      "--model-id",
      "legacy-fine-tune",
      "--provider",
      "deepseek",
      "--context-window",
      "65536",
      "--root",
      tmpRoot,
    ]);
    expect(update.code).toBe(0);
    const parsed = parseToml(await fs.readFile(file, "utf8")) as {
      models: Array<Record<string, unknown>>;
    };
    const entry = parsed.models.find((m) => m.model_id === "legacy-fine-tune");
    expect(entry?.context_window).toBe(65536);
    // A row added to a gateway before gateways stopped taking them updates the same way.
    const gateway = await runModel([
      "add",
      "--model-id",
      "accounts/acme/models/legacy-pick",
      "--provider",
      "fireworks",
      "--api-key",
      "sk-fw-legacy",
      "--root",
      tmpRoot,
    ]);
    expect(gateway.code).toBe(0);
  });

  it("a new entry in a group with a table stores nothing and resolves to the table's; --client-type and --base-url still win", async () => {
    // Re-adding a preset by hand writes only what the command is given: the endpoint comes
    // from the group's table, and the catalog's per-row pin is not copied in (the models
    // page's "Add new models" writes a preset with its catalog values instead).
    await runModel([
      "remove",
      "--model-id",
      "gemini-3.8-flash",
      "--provider",
      "penguin-go",
      "--root",
      tmpRoot,
    ]);
    await runModel([
      "add",
      "--model-id",
      "gemini-3.8-flash",
      "--provider",
      "penguin-go",
      "--client-type",
      "mmsp",
      "--root",
      tmpRoot,
    ]);
    // A group with no table hands nothing down: the direct deepseek-flash routes by its
    // `deepseek-` prefix to DeepSeek's own client and endpoint.
    await runModel([
      "remove",
      "--model-id",
      "deepseek-flash",
      "--provider",
      "deepseek",
      "--root",
      tmpRoot,
    ]);
    await runModel([
      "add",
      "--model-id",
      "deepseek-flash",
      "--provider",
      "deepseek",
      "--root",
      tmpRoot,
    ]);
    // The same id under a gateway that does not sell it and takes no hand-added models is no
    // preset there: refused, and nothing is written.
    const elsewhere = await runModel([
      "add",
      "--model-id",
      "deepseek-flash",
      "--provider",
      "fireworks",
      "--root",
      tmpRoot,
    ]);
    expect(elsewhere.code).toBe(1);
    // An explicit --client-type and --base-url are the entry's own, whatever the group says;
    // Penguin Go's protocol is fixed, so there --client-type takes mmsp only.
    await runModel([
      "remove",
      "--model-id",
      "deepseek-v4-pro",
      "--provider",
      "penguin-go",
      "--root",
      tmpRoot,
    ]);
    const proxied = (clientType: string) =>
      runModel([
        "add",
        "--model-id",
        "deepseek-v4-pro",
        "--provider",
        "penguin-go",
        "--client-type",
        clientType,
        "--base-url",
        "https://proxy.example/v1",
        "--root",
        tmpRoot,
      ]);
    expect((await proxied("openai-chat")).code).toBe(1);
    expect((await proxied("mmsp")).code).toBe(0);

    const parsed = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as { models: Array<Record<string, unknown>> };
    const by = (p: string, id: string) =>
      parsed.models.find((m) => m.provider === p && m.model_id === id)!;
    expect(by("penguin-go", "gemini-3.8-flash").client_type).toBe("mmsp");
    expect(by("penguin-go", "gemini-3.8-flash").base_url).toBeUndefined();
    expect(by("deepseek", "deepseek-flash").client_type).toBeUndefined();
    expect(by("deepseek", "deepseek-flash").base_url).toBeUndefined();
    expect(by("fireworks", "deepseek-flash")).toBeUndefined();
    expect(by("penguin-go", "deepseek-v4-pro").client_type).toBe("mmsp");
    expect(by("penguin-go", "deepseek-v4-pro").base_url).toBe("https://proxy.example/v1");

    const list = await runModel(["list", "--root", tmpRoot]);
    const line = (re: RegExp) => list.out.split("\n").find((l) => re.test(l));
    // The relay endpoint is the group's; the protocol is the row's own.
    const gemini = line(/penguin-go\s+gemini-3\.8-flash\s/);
    expect(gemini).toContain("base_url=https://go.penguin.ooo/api/v1 (provider)");
    expect(gemini).toMatch(/client_type=mmsp(\s|$)/);
    // No table, nothing stored: no endpoint and no protocol, MMSP routes the id.
    const direct = line(/deepseek\s+deepseek-flash\s/);
    expect(direct).not.toContain("base_url=");
    expect(direct).not.toContain("client_type=");
  });

  it("OpenRouter, TokenDance, SiliconFlow, Atlas Cloud and Runcrate take a hand-added model, stored bare so it follows the group", async () => {
    // The five gateways list a fraction of what they serve. A model added there stores only
    // its pair: the endpoint and protocol come from the group's table, which a new Project's
    // file carries, so a later change to the group (a proxy, a protocol) reaches it like the
    // presets.
    for (const provider of ["openrouter", "tokendance", "siliconflow", "atlascloud", "runcrate"]) {
      const added = await runModel([
        "add",
        "--model-id",
        "acme/some-model",
        "--provider",
        provider,
        "--root",
        tmpRoot,
      ]);
      expect(added.code, provider).toBe(0);
    }
    const parsed = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as { models: Array<Record<string, unknown>> };
    for (const provider of ["openrouter", "tokendance", "siliconflow", "atlascloud", "runcrate"]) {
      const row = parsed.models.find(
        (m) => m.provider === provider && m.model_id === "acme/some-model",
      );
      expect(row, provider).toBeDefined();
      expect(row?.client_type, provider).toBeUndefined();
      expect(row?.base_url, provider).toBeUndefined();
    }
    const list = await runModel(["list", "--root", tmpRoot]);
    const line = list.out.split("\n").find((l) => /openrouter\s+acme\/some-model\s/.test(l));
    expect(line).toContain("client_type=openai-responses (provider)");
    expect(line).toContain("base_url=https://openrouter.ai/api/v1 (provider)");
  });

  it("--max-tokens round-trips to the entry's max_tokens; 0/negative/non-number are rejected before anything is written", async () => {
    const add = await runModel([
      "add",
      "--model-id",
      "local-32k",
      "--provider",
      "custom",
      "--base-url",
      "http://127.0.0.1:8000/v1",
      "--max-tokens",
      "8000",
      "--root",
      tmpRoot,
    ]);
    expect(add.code).toBe(0);
    const entryOf = async () => {
      const parsed = parseToml(
        await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
      ) as { models: Array<Record<string, unknown>> };
      return parsed.models.find((m) => m.provider === "custom" && m.model_id === "local-32k");
    };
    expect((await entryOf())?.max_tokens).toBe(8000);

    // Upsert without --max-tokens keeps the existing annotation (same merge policy as context_window).
    const update = await runModel([
      "add",
      "--model-id",
      "local-32k",
      "--provider",
      "custom",
      "--context-window",
      "32768",
      "--root",
      tmpRoot,
    ]);
    expect(update.code).toBe(0);
    expect((await entryOf())?.max_tokens).toBe(8000);

    // 0 / negative: rejected with a clear error, and the config is untouched.
    for (const bad of ["0", "-5"]) {
      const res = await runModel([
        "add",
        "--model-id",
        "local-32k",
        "--provider",
        "custom",
        "--max-tokens",
        bad,
        "--root",
        tmpRoot,
      ]);
      expect(res.code).toBe(1);
      expect(res.err).toContain("--max-tokens must be a positive integer");
    }
    // Non-number: parseIntArg throws a commander usage error (nonzero exit).
    const nan = await runModel([
      "add",
      "--model-id",
      "local-32k",
      "--provider",
      "custom",
      "--max-tokens",
      "many",
      "--root",
      tmpRoot,
    ]);
    expect(nan.code).not.toBe(0);
    expect((await entryOf())?.max_tokens).toBe(8000);
  });

  it("--fast-mode round-trips as fast_mode=true; --no-fast-mode clears it; neither keeps current", async () => {
    const entryOf = async () => {
      const parsed = parseToml(
        await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
      ) as { models: Array<Record<string, unknown>> };
      return parsed.models.find((m) => m.provider === "custom" && m.model_id === "fast-1");
    };
    const add = await runModel([
      "add",
      "--model-id",
      "fast-1",
      "--provider",
      "custom",
      "--base-url",
      "http://127.0.0.1:8000/v1",
      "--fast-mode",
      "--root",
      tmpRoot,
    ]);
    expect(add.code).toBe(0);
    expect((await entryOf())?.fast_mode).toBe(true);

    // Upsert without either flag keeps the annotation (same merge policy as --vision).
    const keep = await runModel([
      "add",
      "--model-id",
      "fast-1",
      "--provider",
      "custom",
      "--context-window",
      "32768",
      "--root",
      tmpRoot,
    ]);
    expect(keep.code).toBe(0);
    expect((await entryOf())?.fast_mode).toBe(true);

    // --no-fast-mode clears the stored annotation entirely: only `true` is ever persisted
    // (absent = off), so no `fast_mode = false` is written either.
    const off = await runModel([
      "add",
      "--model-id",
      "fast-1",
      "--provider",
      "custom",
      "--no-fast-mode",
      "--root",
      tmpRoot,
    ]);
    expect(off.code).toBe(0);
    expect("fast_mode" in ((await entryOf()) ?? {})).toBe(false);
  });

  it("--fast-mode on a model whose client rejects it warns on stderr but still writes", async () => {
    // The Web dialog withholds the switch entirely for these models, so the flag is the way
    // into a config that fails every request; it stays a warning rather than a refusal
    // because an entry may point at an endpoint whose capability is not visible from here.
    const warned = await runModel([
      "add",
      "--model-id",
      "kimi-k3",
      "--provider",
      "moonshot",
      "--fast-mode",
      "--root",
      tmpRoot,
    ]);
    expect(warned.code).toBe(0);
    expect(warned.err).toContain("cannot serve fast mode");
    expect(warned.err).toContain("--no-fast-mode");

    // A model that can serve it is written without any warning.
    const quiet = await runModel([
      "add",
      "--model-id",
      "claude-fable-5",
      "--provider",
      "anthropic",
      "--fast-mode",
      "--root",
      tmpRoot,
    ]);
    expect(quiet.code).toBe(0);
    expect(quiet.err).toBe("");
  });

  it("model default sets the default model under the --root data root (--model-id upstream id + --provider as a pair)", async () => {
    const set = await runModel([
      "default",
      "--model-id",
      "deepseek-v4-pro",
      "--provider",
      "deepseek",
      "--root",
      tmpRoot,
    ]);
    expect(set.code).toBe(0);
    expect(set.out).toContain(
      "Default model set to (provider=deepseek, model_id=deepseek-v4-pro).",
    );
    const parsed = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as unknown as { default_model: TomlModelRef };
    expect(parsed.default_model).toEqual({
      provider: "deepseek",
      model_id: "deepseek-v4-pro",
    });
  });
});

describe("model add/default/vision: --provider is required, (provider, model_id) pair reference", () => {
  it("missing --provider: commander usage error, nonzero exit code", async () => {
    const bad = await runModel(["default", "--model-id", "deepseek-v4-flash", "--root", tmpRoot]);
    expect(bad.code).not.toBe(0);
    expect(bad.err).toContain("--provider");
  });

  it("add without --provider is a usage error too: the group is never inferred, so no config is written", async () => {
    const seeded = await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8");
    const bad = await runModel([
      "add",
      "--model-id",
      "claude-sonnet-4-6",
      "--api-key",
      "sk-never-stored",
      "--root",
      tmpRoot,
    ]);
    expect(bad.code).not.toBe(0);
    expect(bad.err).toContain("--provider");
    // The credential must not have landed on a guessed vendor: nothing was persisted at all.
    expect(await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8")).toBe(seeded);
  });

  it("dangling reference: the pair is not in models; the error carries the pair reference and a model list hint", async () => {
    const bad = await runModel([
      "default",
      "--model-id",
      "no-such-model",
      "--provider",
      "custom",
      "--root",
      tmpRoot,
    ]);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain("(provider=custom, model_id=no-such-model)");
    expect(bad.err).toContain("penguin config model list");
    // The upstream id matches a pre-existing entry but --provider names the wrong group: also not found (exact pair, no fuzzy matching).
    const wrongGroup = await runModel([
      "vision",
      "--model-id",
      "claude-sonnet-4-6",
      "--provider",
      "openai",
      "--root",
      tmpRoot,
    ]);
    expect(wrongGroup.code).toBe(1);
    expect(wrongGroup.err).toContain("(provider=openai, model_id=claude-sonnet-4-6)");
    expect(wrongGroup.err).toContain("penguin config model list");
  });

  it("model vision pair reference hit: sets the vision model (written as an inline table)", async () => {
    const ok = await runModel([
      "vision",
      "--model-id",
      "claude-sonnet-4-6",
      "--provider",
      "anthropic",
      "--root",
      tmpRoot,
    ]);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain(
      "Vision model set to (provider=anthropic, model_id=claude-sonnet-4-6).",
    );
    const parsed = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as unknown as { vision_model: TomlModelRef };
    expect(parsed.vision_model).toEqual({
      provider: "anthropic",
      model_id: "claude-sonnet-4-6",
    });
  });
});

describe("penguin config model remove", () => {
  /** Reads back the persisted config, whose pointers are the point of most assertions below. */
  async function readConfig(): Promise<{
    models: Array<Record<string, unknown>>;
    default_model?: TomlModelRef;
    vision_model?: TomlModelRef;
  }> {
    return parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as unknown as {
      models: Array<Record<string, unknown>>;
      default_model?: TomlModelRef;
      vision_model?: TomlModelRef;
    };
  }

  it("removes the named pair and leaves every other entry in place", async () => {
    await runModel(["add", "--model-id", "keep-me", "--provider", "custom", "--root", tmpRoot]);
    await runModel(["add", "--model-id", "drop-me", "--provider", "custom", "--root", tmpRoot]);

    const removed = await runModel([
      "remove",
      "--model-id",
      "drop-me",
      "--provider",
      "custom",
      "--root",
      tmpRoot,
    ]);
    expect(removed.code).toBe(0);
    expect(removed.out).toContain("Removed model (provider=custom, model_id=drop-me).");

    const parsed = await readConfig();
    expect(
      parsed.models.find((m) => m.provider === "custom" && m.model_id === "drop-me"),
    ).toBeUndefined();
    expect(
      parsed.models.find((m) => m.provider === "custom" && m.model_id === "keep-me"),
    ).toBeDefined();
  });

  it("removing the default model clears the pointer, so nothing is left naming a model that is gone", async () => {
    await runModel([
      "add",
      "--model-id",
      "my-default",
      "--provider",
      "custom",
      "--set-default",
      "--root",
      tmpRoot,
    ]);
    expect((await readConfig()).default_model).toEqual({
      provider: "custom",
      model_id: "my-default",
    });

    const removed = await runModel([
      "remove",
      "--model-id",
      "my-default",
      "--provider",
      "custom",
      "--root",
      tmpRoot,
    ]);
    expect(removed.code).toBe(0);
    // The confirmation carries the consequence: the Project no longer has a default model.
    expect(removed.out).toContain("Default model: (unset)");
    expect((await readConfig()).default_model).toBeUndefined();
  });

  it("removing the vision model clears that pointer and says so", async () => {
    await runModel(["add", "--model-id", "my-eyes", "--provider", "custom", "--root", tmpRoot]);
    await runModel(["vision", "--model-id", "my-eyes", "--provider", "custom", "--root", tmpRoot]);

    const removed = await runModel([
      "remove",
      "--model-id",
      "my-eyes",
      "--provider",
      "custom",
      "--root",
      tmpRoot,
    ]);
    expect(removed.code).toBe(0);
    expect(removed.out).toContain("vision model");
    expect((await readConfig()).vision_model).toBeUndefined();
  });

  it("removing an unrelated entry leaves both pointers untouched", async () => {
    await runModel([
      "add",
      "--model-id",
      "the-default",
      "--provider",
      "custom",
      "--set-default",
      "--root",
      tmpRoot,
    ]);
    await runModel(["add", "--model-id", "the-eyes", "--provider", "custom", "--root", tmpRoot]);
    await runModel(["vision", "--model-id", "the-eyes", "--provider", "custom", "--root", tmpRoot]);
    await runModel(["add", "--model-id", "unrelated", "--provider", "custom", "--root", tmpRoot]);

    const removed = await runModel([
      "remove",
      "--model-id",
      "unrelated",
      "--provider",
      "custom",
      "--root",
      tmpRoot,
    ]);
    expect(removed.code).toBe(0);
    expect(removed.out).not.toContain("vision model");

    const parsed = await readConfig();
    expect(parsed.default_model).toEqual({ provider: "custom", model_id: "the-default" });
    expect(parsed.vision_model).toEqual({ provider: "custom", model_id: "the-eyes" });
  });

  it("a pair the config doesn't have: reported on stderr with a nonzero exit code", async () => {
    const missing = await runModel([
      "remove",
      "--model-id",
      "no-such-model",
      "--provider",
      "custom",
      "--root",
      tmpRoot,
    ]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain("(provider=custom, model_id=no-such-model)");
    expect(missing.out).toBe("");
  });

  it("the pair is exact: the same upstream id under another group is a different entry and survives", async () => {
    await runModel([
      "add",
      "--model-id",
      "claude-sonnet-4-6",
      "--provider",
      "myproxy",
      "--root",
      tmpRoot,
    ]);

    // Naming the wrong group must not delete the preset entry that happens to share the id.
    const wrongGroup = await runModel([
      "remove",
      "--model-id",
      "claude-sonnet-4-6",
      "--provider",
      "openai",
      "--root",
      tmpRoot,
    ]);
    expect(wrongGroup.code).toBe(1);

    const removed = await runModel([
      "remove",
      "--model-id",
      "claude-sonnet-4-6",
      "--provider",
      "myproxy",
      "--root",
      tmpRoot,
    ]);
    expect(removed.code).toBe(0);

    const parsed = await readConfig();
    expect(
      parsed.models.find((m) => m.provider === "myproxy" && m.model_id === "claude-sonnet-4-6"),
    ).toBeUndefined();
    expect(
      parsed.models.find((m) => m.provider === "anthropic" && m.model_id === "claude-sonnet-4-6"),
    ).toBeDefined();
  });

  it("missing --provider: a bare model_id is a usage error, so no entry is removed by guesswork", async () => {
    await runModel(["add", "--model-id", "guard-me", "--provider", "custom", "--root", tmpRoot]);

    const bad = await runModel(["remove", "--model-id", "guard-me", "--root", tmpRoot]);
    expect(bad.code).not.toBe(0);
    expect(bad.err).toContain("--provider");

    const parsed = await readConfig();
    expect(
      parsed.models.find((m) => m.provider === "custom" && m.model_id === "guard-me"),
    ).toBeDefined();
  });
});

describe("CLI config model vs ProjectConfigService", () => {
  const previous = { provider: "deepseek", modelId: "deepseek-flash" };
  const flash = { provider: "tokendance", modelId: "deepseek-flash-latest" };
  const initialTools = {
    search: { provider: "penguin-go", model_id: "deepseek-search" },
    t2t: { provider: "deepseek", model_id: "deepseek-flash" },
  };

  async function setupSharedProject(): Promise<ProjectConfigService> {
    const svc = wire(ProjectConfigService, { paths: { root: tmpRoot } });
    const binding = (key: string, clientType: string) => ({
      key,
      title: { en: key, zh: key },
      package: "@penguinharness/multimodal-tools",
      code: { accepts: (model: { clientType?: string }) => model.clientType === clientType },
    });
    svc.setConnectToolBindings({
      declared: () => [binding("search", "deepseek-webtool")],
      changed: () => {},
    });
    await svc.writeRaw(DEFAULT_PROJECT_ID, {
      name: "Shared Workspace",
      account_note: "keep-account-metadata",
      default_model: { provider: previous.provider, model_id: previous.modelId },
      tools: initialTools,
      providers: {
        tokendance: { api_key: "sk-td-0001" },
        "penguin-go": { api_key: "ep_legacy_key", base_url: "https://token.penguin.ooo/api" },
      },
      models: [
        { provider: previous.provider, model_id: previous.modelId },
        { provider: flash.provider, model_id: flash.modelId },
        {
          provider: "penguin-go",
          model_id: "deepseek-flash",
          client_type: "deepseek-responses",
          base_url: "https://token.penguin.ooo/api",
        },
        { provider: "penguin-go", model_id: "deepseek-search" },
        { provider: flash.provider, model_id: "deepseek-search", client_type: "deepseek-webtool" },
      ],
    });
    return svc;
  }

  it("CLI default and vision keep [tools], account_note, and pre-MMSP routes", async () => {
    await setupSharedProject();
    const def = await runModel([
      "default",
      "--provider",
      flash.provider,
      "--model-id",
      flash.modelId,
      "--root",
      tmpRoot,
    ]);
    expect(def.code, def.err).toBe(0);
    const vis = await runModel([
      "vision",
      "--provider",
      previous.provider,
      "--model-id",
      previous.modelId,
      "--root",
      tmpRoot,
    ]);
    expect(vis.code, vis.err).toBe(0);

    const raw = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as Record<string, unknown>;
    expect(raw.default_model).toEqual({ provider: flash.provider, model_id: flash.modelId });
    expect(raw.vision_model).toEqual({ provider: previous.provider, model_id: previous.modelId });
    expect(raw.tools).toEqual(initialTools);
    expect(raw.account_note).toBe("keep-account-metadata");
    const legacy = (raw.models as Array<Record<string, unknown>>).find(
      (m) => m.provider === "penguin-go" && m.model_id === "deepseek-flash",
    );
    expect(legacy).toMatchObject({
      client_type: "deepseek-responses",
      base_url: "https://token.penguin.ooo/api",
    });
  });

  it("concurrent CLI vision and Server setToolModel keep both updates", async () => {
    const svc = await setupSharedProject();
    const [cli] = await Promise.all([
      runModel([
        "vision",
        "--provider",
        flash.provider,
        "--model-id",
        flash.modelId,
        "--root",
        tmpRoot,
      ]),
      svc.setToolModel(DEFAULT_PROJECT_ID, "search", {
        provider: flash.provider,
        modelId: "deepseek-search",
      }),
    ]);
    expect(cli.code, cli.err).toBe(0);

    const raw = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as Record<string, unknown>;
    expect(raw.vision_model).toEqual({ provider: flash.provider, model_id: flash.modelId });
    expect(raw.default_model).toEqual({ provider: previous.provider, model_id: previous.modelId });
    expect(raw.tools).toEqual({
      ...initialTools,
      search: { provider: flash.provider, model_id: "deepseek-search" },
    });
    expect(raw.account_note).toBe("keep-account-metadata");
  });

  it("concurrent CLI default and Web useConnectDefaults keep Web [tools]", async () => {
    const svc = await setupSharedProject();
    const [cli] = await Promise.all([
      runModel([
        "default",
        "--provider",
        previous.provider,
        "--model-id",
        previous.modelId,
        "--root",
        tmpRoot,
      ]),
      svc.setDefaultModelRef(DEFAULT_PROJECT_ID, flash, true),
    ]);
    expect(cli.code, cli.err).toBe(0);

    const raw = parseToml(
      await fs.readFile(projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID), "utf8"),
    ) as Record<string, unknown>;
    expect(raw.tools).toEqual({
      ...initialTools,
      search: { provider: flash.provider, model_id: "deepseek-search" },
    });
    expect(raw.account_note).toBe("keep-account-metadata");
  });
});
