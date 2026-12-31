/**
 * A Project's sandbox command policy (GET|PUT /api/projects/:p/command-policy, the
 * `[command_policy]` block of .project_config.toml).
 *
 * - A new Project is seeded with the factory rules, every one of which asks, and the policy
 *   switched off: its file says nothing of `enabled`, and only `enabled = true` is on. One from
 *   before seeding (no stored block) still serves the factory rules as its set, switched off
 *   too.
 * - Switching the policy on writes `enabled = true` into the file, the untouched factory rules
 *   with it, and reads back on; switching it off writes `enabled = false`.
 * - Any member reads; only the owner writes, and a non-member cannot tell the Project exists.
 * - The rules are plain data: edit, disable, delete and add all round-trip, as do an empty
 *   list and a disabled policy, and a PUT materializes the full list.
 * - A rule's action round-trips: an `ask` rule is stored as `action = "ask"`, and a `deny`
 *   rule — what a rule without an action does — is stored and served without one.
 * - An uncompilable pattern is refused by its rule's name, its index and the engine's reason,
 *   never by the pattern's own text; malformed bodies are refused.
 * - A stored rule this engine cannot compile (matching skips it) is served with the engine's
 *   reason, so the settings page can mark it; the other rules carry none.
 * - A block the file states in a way that cannot be read is served as it is enforced, never looser,
 *   and `unread` quotes what was not understood; the next PUT clears it, except for rules without
 *   a pattern.
 * - A stored rule without a pattern outlives every PUT, word for word, whatever list is written and
 *   whichever way the switch goes, also beside a valid rule of its name. A rule of that name
 *   brought in by the PUT takes its place.
 * - A PUT that hands back the revision it was served is refused once the block has changed, by
 *   another PUT or in the file, and writes nothing; one without a revision still writes.
 * - A key this version does not know is named in `unknownKeys`, and changes nothing.
 * - The write is read-modify-write: the models table survives.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import type { CommandPolicyDto } from "@prismshadow/penguin-library-project";
import type { ErrorBody } from "@prismshadow/penguin-library-http/errors";
import type { ModelsResponse } from "@prismshadow/penguin-library-model/model";
import type { ProjectCreateResponse } from "@prismshadow/penguin-library-project/projects-routes";
import { makeProjectHarness, type ApiClient, type ProjectHarness } from "./standalone-app.js";

describe("project command policy", () => {
  let t: ProjectHarness;
  let owner: ApiClient;
  let member: ApiClient;
  let outsider: ApiClient;
  let projectId: string;
  let url: string;

  beforeAll(async () => {
    t = await makeProjectHarness();
    owner = t.client(await t.user("owner_a"));
    member = t.client(await t.user("member_b"));
    outsider = t.client(await t.user("outsider_c"));
  });
  afterAll(async () => {
    await t.cleanup();
  });

  // Every case works in a Project of its own.
  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", { projectId: `owner_a-shared_${projects}`, name: "Shared" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    url = `/api/projects/${projectId}/command-policy`;
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "member_b" })).status,
    ).toBe(201);
  });

  const configFile = () => path.join(t.root, "projects", projectId, ".project_config.toml");
  const configInFile = async () =>
    parseToml(await fs.readFile(configFile(), "utf8")) as {
      command_policy?: { enabled?: unknown; rules?: unknown[] };
    };
  /** The `[command_policy]` block as the Project's file stores it. */
  const storedBlock = async () => (await configInFile()).command_policy;
  /** Somebody edits the rules in the file. */
  const setRulesInFile = async (rules: unknown[]) => {
    const config = await configInFile();
    const next = { ...config, command_policy: { ...config.command_policy, rules } };
    await fs.writeFile(configFile(), stringifyToml(next));
  };

  it("a new project is seeded with the factory rules, all asking, and the policy off; any member reads; a non-member gets 404", async () => {
    // Seeded at creation, model-presets style: the file itself carries the rules, and nothing
    // that switches them on.
    const block = await storedBlock();
    expect(block?.rules?.length).toBeGreaterThan(0);
    expect(block?.enabled).toBeUndefined();

    const res = await member.get(url);
    expect(res.status).toBe(200);
    const dto = (await res.json()) as CommandPolicyDto;
    expect(dto.enabled).toBe(false);
    expect(dto.rules.map((r) => r.name)).toContain("rm-recursive-force");
    expect(dto.rules.every((r) => r.enabled)).toBe(true);
    // A hit on any of them waits for a person; none refuses on its own.
    expect(dto.rules.every((r) => r.action === "ask")).toBe(true);
    expect(dto.defaultRules).toEqual(dto.rules);
    expect((await outsider.get(url)).status).toBe(404);
  });

  it("a pre-seeding project (no stored block) still serves the factory rules, switched off", async () => {
    // Strip the seeded block, mimicking a config written before the feature existed
    // (drop every command_policy lines up to the [[models]] section).
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    const lines = (await fs.readFile(file, "utf8")).split("\n");
    const start = lines.findIndex((l) => l.replace(/^\[+/, "").startsWith("command_policy"));
    const end = lines.findIndex((l) => l.startsWith("[[models]]"));
    expect(start).toBeGreaterThanOrEqual(0);
    await fs.writeFile(file, [...lines.slice(0, start), ...lines.slice(end)].join("\n"), "utf8");

    const dto = (await (await owner.get(url)).json()) as CommandPolicyDto;
    expect(dto.enabled).toBe(false);
    expect(dto.rules.map((r) => r.name)).toContain("rm-recursive-force");
    expect(dto.rules.every((r) => r.action === "ask")).toBe(true);
  });

  it("switching the policy on writes enabled = true with the untouched factory rules, and it stays on", async () => {
    const seeded = (await (await owner.get(url)).json()) as CommandPolicyDto;
    // What the settings page's switch sends: the stored rules as served, the flag flipped.
    expect((await owner.put(url, { enabled: true, rules: seeded.rules })).status).toBe(200);
    expect((await storedBlock())?.enabled).toBe(true);
    const on = (await (await member.get(url)).json()) as CommandPolicyDto;
    expect(on.enabled).toBe(true);
    expect(on.rules).toEqual(seeded.rules);

    expect((await owner.put(url, { enabled: false, rules: on.rules })).status).toBe(200);
    expect((await storedBlock())?.enabled).toBe(false);
  });

  it("names the keys it does not know, which change nothing", async () => {
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    const text = await fs.readFile(file, "utf8");
    // Before the seeded rules: a new Project's file has no switch of its own.
    const at = text.indexOf("[[command_policy.rules]]");
    expect(at).toBeGreaterThanOrEqual(0);
    await fs.writeFile(
      file,
      `${text.slice(0, at)}[command_policy]\nenabeld = true\n${text.slice(at)}`,
    );
    const dto = (await (await member.get(url)).json()) as CommandPolicyDto;
    expect(dto.enabled).toBe(false);
    expect(dto.unknownKeys).toEqual(["enabeld"]);
    expect(dto.unread).toBeUndefined();
  });

  it("serves what it cannot read as it is enforced, quoted as written, and a PUT keeps the rule without a pattern", async () => {
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    const text = await fs.readFile(file, "utf8");
    await fs.writeFile(
      file,
      [
        text.slice(0, text.search(/^\[+command_policy/m)),
        "[command_policy]",
        'enabled = "ture"',
        "[[command_policy.rules]]",
        'pattern = "\\\\bcurl\\\\b"',
        "[[command_policy.rules]]",
        'name = "no-push"',
        'patern = "git push"',
        text.slice(text.indexOf("[[models]]")),
      ].join("\n"),
    );
    const dto = (await (await member.get(url)).json()) as CommandPolicyDto;
    expect(dto.enabled).toBe(true);
    expect(dto.rules).toEqual([{ name: "rule 1", pattern: "\\bcurl\\b", enabled: true }]);
    expect(dto.unread).toEqual({ enabled: 'enabled = "ture"', noPattern: ["no-push"] });

    // The switch is now written as it was served; the broken rule is still there to be corrected.
    const broken = { name: "no-push", patern: "git push" };
    const put = await owner.put(url, { enabled: true, rules: dto.rules });
    expect(((await put.json()) as CommandPolicyDto).unread).toEqual({ noPattern: ["no-push"] });
    expect(await storedBlock()).toEqual({
      enabled: true,
      rules: [{ name: "rule 1", pattern: "\\bcurl\\b" }, broken],
    });
    expect((await owner.put(url, { enabled: false, rules: [] })).status).toBe(200);
    expect(await storedBlock()).toEqual({ enabled: false, rules: [broken] });

    // Beside a valid rule of its name, no save takes it for the replacement: the switch, a rule
    // added, one edited, and the list as it was served.
    const twin = { name: "curl", patern: "curl http" };
    const curl = { name: "curl", pattern: "curl", enabled: true };
    await setRulesInFile([{ name: "curl", pattern: "curl" }, twin]);
    for (const [enabled, rules] of [
      [false, [curl]],
      [true, [curl]],
      [true, [{ name: "wget", pattern: "wget" }, curl]],
      [true, [{ ...curl, pattern: "curl -k" }]],
    ] as const) {
      expect((await owner.put(url, { enabled, rules })).status).toBe(200);
      expect((await storedBlock())?.rules).toContainEqual(twin);
    }
    await setRulesInFile([broken]);

    // Written again under its name, with a pattern, it replaces the broken one.
    const repaired = { name: "no-push", pattern: "git push" };
    const fixed = await owner.put(url, { enabled: true, rules: [repaired] });
    expect(((await fixed.json()) as CommandPolicyDto).unread).toBeUndefined();
    expect((await storedBlock())?.rules).toEqual([repaired]);
  });

  it("a PUT made from an older policy is refused and writes nothing", async () => {
    const read = async () => (await (await owner.get(url)).json()) as CommandPolicyDto;
    // Writing moves a rule's sub-table behind its other keys; the revision doesn't mind.
    await setRulesInFile([{ name: "no-push", seen: { by: "me" }, note: 1 }]);
    const { revision, rules } = await read();
    const on = await owner.put(url, { enabled: true, rules, revision });
    expect(on.status).toBe(200);
    const next = (await on.json()) as CommandPolicyDto;
    expect(next.revision).not.toBe(revision);
    await fs.utimes(configFile(), new Date(0), new Date(0));
    expect((await read()).revision).toBe(next.revision);

    const added = [{ name: "no-push", pattern: "git push" }];
    await setRulesInFile(added);
    const stale = await owner.put(url, { enabled: false, rules, revision: next.revision });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as ErrorBody).error.code).toBe("command_policy_changed");
    expect((await storedBlock())?.rules).toEqual(added);
    expect((await owner.put(url, { enabled: false, rules })).status).toBe(200);
  });

  it("rules are editable data: edit, disable, delete and add all round-trip", async () => {
    const before = (await (await owner.get(url)).json()) as CommandPolicyDto;
    const edited = before.rules
      .filter((r) => r.name !== "fork-bomb") // delete one (its Windows counterpart stays)
      .map((r) =>
        r.name === "rm-recursive-force"
          ? { ...r, enabled: false } // disable one (the rm -rf node_modules escape hatch)
          : r.name === "mkfs"
            ? { ...r, name: "no-mkfs", description: "renamed by the owner" } // edit one
            : r,
      );
    edited.push({ name: "no-curl", pattern: "\\bcurl\\b", enabled: true });

    t.syncedProjects.length = 0;
    const put = await owner.put(url, { enabled: true, rules: edited });
    expect(put.status).toBe(200);
    expect(t.syncedProjects).toContain(projectId);
    const stored = (await put.json()) as CommandPolicyDto;
    expect(stored.rules).toEqual(edited);
    // The factory reference is unaffected by edits.
    expect(stored.defaultRules).toEqual(before.defaultRules);

    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).toContain('name = "no-mkfs"');
    // Keyed on the exact stored line: "fork-bomb" is also a substring of windows-fork-bomb.
    expect(toml).not.toContain('name = "fork-bomb"');

    // Restore defaults = PUT the served factory set back.
    const restore = await owner.put(url, { enabled: true, rules: stored.defaultRules });
    expect(((await restore.json()) as CommandPolicyDto).rules).toEqual(before.defaultRules);
  });

  it("a rule's action round-trips, stored only when it asks", async () => {
    const rules = [
      { name: "ask-deploy", pattern: "\\bfly deploy\\b", enabled: true, action: "ask" as const },
      { name: "deny-curl", pattern: "\\bcurl\\b", enabled: true, action: "deny" as const },
    ];
    const put = await owner.put(url, { enabled: true, rules });
    expect(put.status).toBe(200);
    const stored = (await put.json()) as CommandPolicyDto;
    expect(stored.rules).toEqual([
      rules[0],
      { name: "deny-curl", pattern: "\\bcurl\\b", enabled: true },
    ]);

    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml.match(/action = "ask"/g) ?? []).toHaveLength(1);
    expect(toml).not.toContain('action = "deny"');
  });

  it("an empty rules list and a disabled policy both round-trip", async () => {
    expect((await owner.put(url, { enabled: false, rules: [] })).status).toBe(200);
    const dto = (await (await owner.get(url)).json()) as CommandPolicyDto;
    expect(dto.enabled).toBe(false);
    expect(dto.rules).toEqual([]);
    // Factory reference still served for restore.
    expect(dto.defaultRules.length).toBeGreaterThan(0);
  });

  it("member PUT is 403; outsider PUT is 404", async () => {
    expect((await member.put(url, { rules: [] })).status).toBe(403);
    expect((await outsider.put(url, { rules: [] })).status).toBe(404);
  });

  it("refuses an uncompilable pattern by the rule's name, its place and the engine's reason, not by its text", async () => {
    const long = `${"(?:a|b)".repeat(60)}(`;
    const res = await owner.put(url, {
      rules: [
        { name: "fine", pattern: "\\bcurl\\b" },
        { name: "broken", pattern: long },
      ],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ErrorBody;
    expect(body.error.code).toBe("invalid_rule_pattern");
    expect(body.error.message).toContain("broken");
    expect(body.error.message).toContain("Unterminated group");
    expect(body.error.message).not.toContain(long);
    expect(body.error.details).toEqual({
      rule: "broken",
      index: "1",
      reason: "Unterminated group",
    });
    // Nothing was stored: the list is still the seeded one.
    const stored = (await (await owner.get(url)).json()) as CommandPolicyDto;
    expect(stored.rules.map((r) => r.name)).toContain("rm-recursive-force");
  });

  it("serves a stored rule this engine cannot compile with the engine's reason, and only that rule", async () => {
    // A file written where the engine accepted the pattern, read where it does not: placed by
    // hand here, since this server refuses to store it.
    const placed = await owner.put(url, {
      rules: [
        { name: "fine", pattern: "\\bcurl\\b" },
        { name: "stored-broken", pattern: "PLACEHOLDER" },
      ],
    });
    expect(placed.status).toBe(200);
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    const toml = await fs.readFile(file, "utf8");
    await fs.writeFile(file, toml.replace('"PLACEHOLDER"', '"(?<broken"'), "utf8");

    const dto = (await (await member.get(url)).json()) as CommandPolicyDto;
    const byName = new Map(dto.rules.map((r) => [r.name, r]));
    expect(byName.get("stored-broken")?.patternError).toEqual(expect.any(String));
    expect(byName.get("fine")?.patternError).toBeUndefined();
    expect(dto.defaultRules.every((r) => r.patternError === undefined)).toBe(true);
  });

  it("rejects malformed bodies (missing rules, bad entries, wrong types)", async () => {
    expect((await owner.put(url, {})).status).toBe(400); // rules is required
    for (const rules of [
      [{ pattern: "x" }],
      [{ name: "", pattern: "x" }],
      [{ name: "n" }],
      [{ name: "n", pattern: "" }],
      [{ name: "n", pattern: "x", enabled: "yes" }],
      [{ name: "n", pattern: "x", description: 42 }],
      [{ name: "n", pattern: "x", action: "maybe" }],
      ["not-an-object"],
      "not-an-array",
    ]) {
      const res = await owner.put(url, { rules });
      expect(res.status, JSON.stringify(rules)).toBe(400);
    }
    expect((await owner.put(url, { enabled: "yes", rules: [] })).status).toBe(400);
  });

  it("a policy write is a read-modify-write: the models table survives", async () => {
    const before = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    expect(before.models.length).toBeGreaterThan(0);
    expect((await owner.put(url, { enabled: false, rules: [] })).status).toBe(200);
    const after = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    expect(after.models.length).toBe(before.models.length);
  });
});
