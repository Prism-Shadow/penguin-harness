/**
 * On-disk behavior of an Agent's installed Skills: installSkill /
 * removeSkill / listInstalledSkills, and metadata injection via skillMetadataSection /
 * assembleSystemPrompt.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENTS_MD_PLACEHOLDER,
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  SKILL_METADATA_PLACEHOLDER,
  agentStateDir,
  assembleSystemPrompt,
  installSkill,
  listInstalledSkills,
  removeSkill,
  skillMetadataSection,
  skillsDir,
} from "../src/state/index.js";
import type { IconImage } from "../src/index.js";

let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-skills-"));
});

afterEach(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

/** An SVG icon as an install is handed one. */
const svgIcon = (text: string): IconImage => ({
  format: "svg",
  bytes: new TextEncoder().encode(text),
  tint: false,
});

const install = (name: string, content: string, icon?: IconImage) =>
  installSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
    name,
    content,
    ...(icon !== undefined ? { icon } : {}),
  });
const list = () => listInstalledSkills(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
const skillFile = (name: string, file: string) =>
  path.join(skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), name, file);
const skillMd = (name: string) => skillFile(name, "SKILL.md");
const skillIcon = (name: string) => skillFile(name, "icon.svg");

/** A library Skill as the loader stamps it: full frontmatter, then the body. */
const stampedSkill = (name: string) => ({
  name,
  content: `---\nname: ${name}\ndescription: Configure ${name}.\nshort_description: ${name}\nversion: 2026.09.01.1\n---\n\n# ${name}\n\n## Before you start\n\nAsk first.\n`,
});

describe("installSkill / removeSkill", () => {
  it("writes skills/<name>/SKILL.md verbatim with a trailing newline", async () => {
    const skill = stampedSkill("penguin-config");
    await install(skill.name, skill.content);
    expect(await fs.readFile(skillMd("penguin-config"), "utf8")).toBe(skill.content);

    // Content without a trailing newline gets one appended; reinstalling overwrites.
    await install(
      "penguin-config",
      "---\nname: penguin-config\nversion: 2026.08.01.2\n---\n\nNew body",
    );
    expect(await fs.readFile(skillMd("penguin-config"), "utf8")).toBe(
      "---\nname: penguin-config\nversion: 2026.08.01.2\n---\n\nNew body\n",
    );
    expect((await list()).map((s) => s.version)).toEqual(["2026.08.01.2"]);
  });

  it("writes an install's icon.svg alongside SKILL.md, and reinstalling without one removes it", async () => {
    // Library skills carry no icon (the plugin owns it), but installSkill still accepts one —
    // for user-authored skills and zip imports. An install with an icon writes it to disk.
    const icon = "<svg><rect /></svg>";
    await install("penguin-sdk", stampedSkill("penguin-sdk").content, svgIcon(icon));
    expect(await fs.readFile(skillIcon("penguin-sdk"), "utf8")).toBe(icon);

    // Overwrite semantics: this install has no icon -> the old icon.svg is removed, and the
    // directory matches this install's content exactly.
    await install("penguin-sdk", "---\nname: penguin-sdk\nversion: 2\n---\n\nNew body\n");
    await expect(fs.access(skillIcon("penguin-sdk"))).rejects.toThrow();
    expect(await fs.readFile(skillMd("penguin-sdk"), "utf8")).toContain("New body");
  });

  it("rejects invalid skill names (path traversal safety)", async () => {
    await expect(install("../evil", "x")).rejects.toThrow(/skill_name/);
    await expect(install("a/b", "x")).rejects.toThrow(/skill_name/);
    await expect(removeSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, "..")).rejects.toThrow(
      /skill_name/,
    );
  });

  it("writes auxiliary files a SKILL.md references (subdirs preserved), and a reinstall drops ones the new version omits", async () => {
    await installSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
      name: "multi",
      content: "---\nname: multi\n---\nBody\n",
      files: { "reference/API.md": "# API\n", "reference/nested/notes.txt": "notes\n" },
    });
    expect(await fs.readFile(skillFile("multi", "reference/API.md"), "utf8")).toBe("# API\n");
    expect(await fs.readFile(skillFile("multi", "reference/nested/notes.txt"), "utf8")).toBe(
      "notes\n",
    );

    // Reinstall with a smaller file set: the whole directory is replaced, so the dropped file is gone.
    await installSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
      name: "multi",
      content: "---\nname: multi\n---\nBody\n",
      files: { "reference/API.md": "# API v2\n" },
    });
    expect(await fs.readFile(skillFile("multi", "reference/API.md"), "utf8")).toBe("# API v2\n");
    await expect(fs.access(skillFile("multi", "reference/nested/notes.txt"))).rejects.toThrow();
  });

  it("rejects auxiliary file paths that escape the skill directory, writing nothing", async () => {
    for (const bad of ["../evil.md", "/abs.md", "a\\b.md", "ref/../../x.md", ""]) {
      await expect(
        installSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
          name: "guarded",
          content: "---\nname: guarded\n---\nBody\n",
          files: { [bad]: "x" },
        }),
      ).rejects.toThrow(/skill file path/);
      // The guard runs before any write: the skill directory is never created.
      await expect(fs.access(skillMd("guarded"))).rejects.toThrow();
    }
  });

  it("stages the install and leaves no staging directory behind", async () => {
    const skill = stampedSkill("penguin-sdk");
    await install(skill.name, skill.content);
    const entries = await fs.readdir(skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID));
    expect(entries).toEqual(["penguin-sdk"]);
  });

  it("removeSkill deletes the whole skill directory and is idempotent", async () => {
    const skill = stampedSkill("penguin-sdk");
    await install(skill.name, skill.content);
    await removeSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, "penguin-sdk");
    await expect(fs.access(skillMd("penguin-sdk"))).rejects.toThrow();
    // Idempotent when it no longer exists: does not throw.
    await removeSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, "penguin-sdk");
    expect(await list()).toEqual([]);
  });
});

describe("listInstalledSkills", () => {
  it("returns [] when the skills directory does not exist", async () => {
    expect(await list()).toEqual([]);
  });

  it("parses frontmatter and sorts by name", async () => {
    await install(
      "zeta",
      "---\nname: zeta\ndescription: Z skill.\nversion: 2026.07.16.3\n---\n\nBody\n",
    );
    await install(
      "alpha",
      "---\nname: alpha\ndescription: A skill.\nversion: 2026.07.16.1\n---\n\nBody\n",
    );
    expect(await list()).toEqual([
      { name: "alpha", description: "A skill.", version: "2026.07.16.1" },
      { name: "zeta", description: "Z skill.", version: "2026.07.16.3" },
    ]);
  });

  it("returns the icon in the directory and passes short description fields through", async () => {
    const icon = svgIcon('<svg viewBox="0 0 24 24"><path d="M4 4h16" /></svg>\n');
    await install(
      "with-extras",
      "---\nname: with-extras\ndescription: Long description here.\nshort_description: Short one.\nshort_description_zh: 短描述。\nversion: 2026.07.17.1\n---\n\nBody\n",
      icon,
    );
    await install(
      "plain",
      "---\nname: plain\ndescription: Plain skill.\nversion: 2026.07.17.1\n---\n\nBody\n",
    );
    const skills = await list();
    expect(skills).toEqual([
      { name: "plain", description: "Plain skill.", version: "2026.07.17.1" },
      {
        name: "with-extras",
        description: "Long description here.",
        shortDescription: "Short one.",
        shortDescriptionZh: "短描述。",
        version: "2026.07.17.1",
        icon,
      },
    ]);
    // Entries missing icon / short description omit the corresponding field (undefined does
    // not produce a key; the interface layer's conditional spread relies on this convention).
    expect("icon" in skills[0]!).toBe(false);
    expect("shortDescription" in skills[0]!).toBe(false);
  });

  it("uses the directory name as the skill identity even when frontmatter name disagrees", async () => {
    // A hand-written or network-sourced skill may have a frontmatter name that differs from
    // its directory name: the directory name is the addressing key used for install, uninstall,
    // and Prompt lookup, so the listing must follow it (frontmatter fields are display-only).
    await install(
      "local-name",
      "---\nname: upstream-name\ndescription: Fetched skill.\nversion: 2026.07.01.2\n---\n\nBody\n",
    );
    expect(await list()).toEqual([
      { name: "local-name", description: "Fetched skill.", version: "2026.07.01.2" },
    ]);
  });

  it("falls back to directory-name metadata for broken frontmatter and skips non-skill entries", async () => {
    // A SKILL.md without frontmatter: falls back to directory name + empty description + version 1.
    await install("broken", "# No frontmatter here\n");
    // Directories without a SKILL.md, and stray files, do not count as Skills.
    const dir = skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.mkdir(path.join(dir, "empty-dir"), { recursive: true });
    await fs.writeFile(path.join(dir, "stray.md"), "stray", "utf8");
    // A staging directory an interrupted install left behind is complete enough to look like a
    // Skill; the dot prefix (never a valid Skill name) is what keeps it out.
    await fs.mkdir(path.join(dir, ".half-installed.incoming"), { recursive: true });
    await fs.writeFile(
      path.join(dir, ".half-installed.incoming", "SKILL.md"),
      "---\nname: half-installed\n---\nBody\n",
      "utf8",
    );
    expect(await list()).toEqual([{ name: "broken", description: "", version: "" }]);
  });

  it("replaces the same skill directory concurrently without ENOENT or leftover staging dirs", async () => {
    const parallel = 8;
    const results = await Promise.allSettled(
      Array.from({ length: parallel }, (_, i) =>
        installSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
          name: "race-skill",
          content: `---\nname: race-skill\nversion: 2026.12.01.${i + 1}\n---\n\nBody ${i}\n`,
          files: {
            "reference/doc.md": `doc-${i}\n`,
            "reference/nested/note.txt": `note-${i}\n`,
          },
        }),
      ),
    );
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);

    // Final directory holds one coherent version with no leftover .incoming.* staging dirs.
    const installed = await list();
    expect(installed).toHaveLength(1);
    expect(installed[0]?.name).toBe("race-skill");
    const skillText = await fs.readFile(skillMd("race-skill"), "utf8");
    const match = skillText.match(/Body (\d+)/);
    expect(match).not.toBeNull();
    const winner = match![1];
    expect(installed[0]?.version).toBe(`2026.12.01.${Number(winner) + 1}`);
    expect(await fs.readFile(skillFile("race-skill", "reference/doc.md"), "utf8")).toBe(
      `doc-${winner}\n`,
    );
    expect(await fs.readFile(skillFile("race-skill", "reference/nested/note.txt"), "utf8")).toBe(
      `note-${winner}\n`,
    );
    const entries = await fs.readdir(skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID));
    expect(entries).toEqual(["race-skill"]);
  });

  it("cleans up staging when an install fails without disrupting a concurrent install", async () => {
    const dir = skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const target = path.join(dir, "recover-skill");
    // Passing a path that collides with an existing file inside staging forces a write failure.
    const failing = installSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
      name: "recover-skill",
      content: "---\nname: recover-skill\nversion: 1\n---\nBody\n",
      files: { "SKILL.md/nested": "boom" },
    });
    const succeeding = install("recover-skill", "---\nname: recover-skill\nversion: 2\n---\nOK\n");
    await expect(failing).rejects.toThrow();
    await expect(succeeding).resolves.toBeUndefined();
    expect(await fs.readFile(path.join(target, "SKILL.md"), "utf8")).toContain("OK");
    expect(await fs.readdir(dir)).toEqual(["recover-skill"]);
  });

  it("restores the previous good install if publish rename exhausts contention retries", async () => {
    const dir = skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const target = path.join(dir, "preserve-skill");
    await install("preserve-skill", "---\nname: preserve-skill\nversion: 1\n---\nGOOD\n");

    const realRename = fs.rename.bind(fs);
    const spy = vi.spyOn(fs, "rename").mockImplementation(async (from, to) => {
      if (String(from).includes(".incoming.") && String(to) === target) {
        const err = Object.assign(new Error("EBUSY"), { code: "EBUSY" });
        throw err;
      }
      return realRename(from, to);
    });
    try {
      await expect(
        install("preserve-skill", "---\nname: preserve-skill\nversion: 2\n---\nNEW\n"),
      ).rejects.toThrow("EBUSY");
    } finally {
      spy.mockRestore();
    }

    expect(await fs.readFile(path.join(target, "SKILL.md"), "utf8")).toContain("GOOD");
    expect(await fs.readdir(dir)).toEqual(["preserve-skill"]);
  });
});

describe("skillMetadataSection / assembleSystemPrompt injection", () => {
  it("renders one `- \\`name\\` — description` line per skill; empty input renders empty", () => {
    expect(skillMetadataSection([])).toBe("");
    expect(
      skillMetadataSection([
        { name: "a", description: "Does A.", version: "2026.07.16.1" },
        { name: "b", description: "", version: "" },
      ]),
    ).toBe("- `a` — Does A.\n- `b`");
  });

  it("replaces {{SKILL_METADATA}} with metadata lines, or an empty string when absent", () => {
    const state = {
      root: tmpRoot,
      projectId: DEFAULT_PROJECT_ID,
      agentId: DEFAULT_AGENT_ID,
      stateDir: agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      systemConfig: {
        system_prompt: ["before", AGENTS_MD_PLACEHOLDER, SKILL_METADATA_PLACEHOLDER, "after"].join(
          "\n",
        ),
      },
      agentsMd: "# Agent Rules",
    };
    const prompt = assembleSystemPrompt(state, undefined, undefined, [
      { name: "demo", description: "Demo skill.", version: "2026.07.16.1" },
    ]);
    expect(prompt).toBe(["before", "# Agent Rules", "- `demo` — Demo skill.", "after"].join("\n"));
    // Not provided / empty list: the placeholder is replaced with an empty string, no residue left.
    const empty = assembleSystemPrompt(state);
    expect(empty).toBe(["before", "# Agent Rules", "", "after"].join("\n"));
    expect(empty).not.toContain(SKILL_METADATA_PLACEHOLDER);
  });
});
