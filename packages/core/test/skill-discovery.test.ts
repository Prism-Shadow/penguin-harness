import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  assistantText,
  buildSkillsMessage,
  createAgent,
  discoverSkills,
  installSkill,
  loadAgentState,
  modelVisiblePath,
  skillsDir,
  tokenUsage,
  userText,
} from "../src/index.js";
import type {
  AmspRecord,
  LLMInterface,
  LLMOutcome,
  SessionConfig,
  TextPayload,
} from "../src/index.js";
import { stubProviderKeys } from "./provider-keys.js";
import { rmEventually } from "./rm-eventually.js";
import { seedProject } from "./seeded-project.js";

const SYMLINK_DIR_TYPE = process.platform === "win32" ? "junction" : "dir";

const skillMd = (fields: Record<string, string | boolean>): string =>
  `---\n${Object.entries(fields)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join("\n")}\n---\n\nFollow these steps.\n`;

async function writeSkill(
  baseDir: string,
  name: string,
  fields: Record<string, string | boolean>,
): Promise<string> {
  const dir = path.join(baseDir, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "SKILL.md"), skillMd({ name, ...fields }), "utf8");
  return fs.realpath(dir);
}

class ScriptedLLM implements LLMInterface {
  calls: AmspRecord[][] = [];
  private count = 0;
  async *streamGenerate({
    newMessages,
  }: {
    newMessages: AmspRecord[];
  }): AsyncGenerator<AmspRecord, LLMOutcome> {
    this.calls.push(newMessages);
    this.count += 1;
    yield assistantText(`ok ${this.count}`);
    yield tokenUsage(
      { cache_read: 0, cache_write: 0, output: 1, total: 20 * this.count },
      { cache_read: 0, cache_write: 0, output: 1, total: 20 },
    );
    return { status: "completed" };
  }
}

const promptOf = (session: { metaMessage: { payload: unknown } }): string =>
  (session.metaMessage.payload as { system_prompt: string }).system_prompt;

const textsOf = (records: AmspRecord[]): string[] =>
  records
    .filter((r) => r.type === "model_msg" && (r.payload as { type?: string }).type === "text")
    .map((r) => (r.payload as TextPayload).text);

describe("project + explicit user Skill discovery", () => {
  let tmp: string;
  let root: string;
  let restoreKeys: () => void;

  const install = (name: string, fields: Record<string, string | boolean>) =>
    installSkill(root, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
      name,
      content: skillMd({ name, ...fields }),
    });

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "penguin-skill-disc-")));
    root = path.join(tmp, "data");
    restoreKeys = stubProviderKeys();
    await seedProject(root);
    await loadAgentState({ init: {}, root });
  });

  afterEach(async () => {
    restoreKeys();
    await rmEventually(tmp);
  });

  it("enforces nearest .agents > .claude > ancestors > explicit userHomeDir > installed, dedups symlinks, and never copies", async () => {
    const [repo, userHome] = [path.join(tmp, "repo"), path.join(tmp, "user-home")];
    const app = path.join(repo, "packages", "app");
    await fs.mkdir(path.join(repo, ".git"), { recursive: true });
    const [appA, appC] = [path.join(app, ".agents", "skills"), path.join(app, ".claude", "skills")];
    const [repoA, repoC] = [
      path.join(repo, ".agents", "skills"),
      path.join(repo, ".claude", "skills"),
    ];
    const userA = path.join(userHome, ".agents", "skills");

    const t1Dir = await writeSkill(appA, "t1", { description: "t1" });
    const t2Dir = await writeSkill(appC, "t2", { description: "t2" });
    const t3Dir = await writeSkill(repoA, "t3", { description: "t3" });
    const t4Dir = await writeSkill(repoC, "t4", { description: "t4" });
    const t5Dir = await writeSkill(userA, "t5", { description: "t5" });
    for (const [dir, name] of [
      [appC, "t1"],
      [repoA, "t2"],
      [repoC, "t3"],
      [userA, "t4"],
    ] as const)
      await writeSkill(dir, name, { description: "lose" });
    for (const name of ["t4", "t5", "t6"]) await install(name, { description: name });
    const installedRoot = skillsDir(root, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const t6Dir = await fs.realpath(path.join(installedRoot, "t6"));
    const sharedDir = await writeSkill(path.join(repo, "shared"), "shared-tool", {
      description: "shared",
    });
    for (const dir of [appA, appC])
      await fs.symlink(sharedDir, path.join(dir, "shared-tool"), SYMLINK_DIR_TYPE);

    const discovered = await discoverSkills({ root, workspaceDir: app, userHomeDir: userHome });
    const resolved = await Promise.all(
      discovered.map(async (s) => ({ name: s.name, dir: await fs.realpath(s.dir) })),
    );
    expect(resolved).toEqual([
      { name: "shared-tool", dir: sharedDir },
      { name: "t1", dir: t1Dir },
      { name: "t2", dir: t2Dir },
      { name: "t3", dir: t3Dir },
      { name: "t4", dir: t4Dir },
      { name: "t5", dir: t5Dir },
      { name: "t6", dir: t6Dir },
    ]);
    const withoutHome = await discoverSkills({ root, workspaceDir: app });
    expect(await fs.realpath(withoutHome.find((s) => s.name === "t5")!.dir)).toBe(
      await fs.realpath(path.join(installedRoot, "t5")),
    );
    expect((await fs.readdir(installedRoot)).sort()).toEqual(["t4", "t5", "t6"]);
  });

  it("isolates two workspaces on one Agent, hides manual-only skills, and resolves [use_skills] with paths", async () => {
    const [wsA, wsB] = [path.join(tmp, "ws-a"), path.join(tmp, "ws-b")];
    await Promise.all([wsA, wsB].map((w) => fs.mkdir(path.join(w, ".git"), { recursive: true })));
    const alphaDir = await writeSkill(path.join(wsA, ".agents", "skills"), "alpha-skill", {
      description: "A visible",
    });
    const manualADir = await writeSkill(path.join(wsA, ".agents", "skills"), "manual-a", {
      description: "Manual A",
      "disable-model-invocation": true,
    });
    const betaDir = await writeSkill(path.join(wsB, ".claude", "skills"), "beta-skill", {
      description: "B visible",
    });
    await install("manual-installed", {
      description: "Manual installed",
      "disable-model-invocation": true,
    });
    const manualInstalledDir = await fs.realpath(
      path.join(skillsDir(root, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "manual-installed"),
    );
    expect(
      (await discoverSkills({ root, workspaceDir: wsA })).map((s) => [
        s.name,
        Boolean(s.disableModelInvocation),
      ]),
    ).toEqual([
      ["alpha-skill", false],
      ["manual-a", true],
      ["manual-installed", true],
    ]);

    const agent = await createAgent({ root });
    const sessionA = await agent.createSession({ workspaceDir: wsA });
    const sessionB = await agent.createSession({ workspaceDir: wsB });
    try {
      const [spA, spB] = [promptOf(sessionA), promptOf(sessionB)];
      expect(spA).toContain(modelVisiblePath(path.join(alphaDir, "SKILL.md")));
      for (const hidden of ["beta-skill", "manual-a", "manual-installed"])
        expect(spA).not.toContain(hidden);
      expect(spB).toContain(modelVisiblePath(path.join(betaDir, "SKILL.md")));
      for (const hidden of ["alpha-skill", "manual-a", "manual-installed"])
        expect(spB).not.toContain(hidden);

      const llm = new ScriptedLLM();
      (sessionA as unknown as { bootstrap: SessionConfig["bootstrap"] }).bootstrap = async () => ({
        llm,
      });
      const prompt = buildSkillsMessage(["manual-a", "manual-installed"], "run release checks");
      const gen = sessionA.run([userText(prompt)]);
      while (!(await gen.next()).done) {
        /* drain */
      }
      expect(llm.calls).toHaveLength(1);
      const sentTexts = textsOf(llm.calls[0]!);
      expect(sentTexts).toEqual([prompt, expect.any(String)]);
      for (const dir of [manualADir, manualInstalledDir]) {
        expect(sentTexts[1]).toContain(modelVisiblePath(path.join(dir, "SKILL.md")));
        expect(sentTexts[1]).toContain(modelVisiblePath(dir));
      }
    } finally {
      sessionA.dispose();
      sessionB.dispose();
    }
  });
});
