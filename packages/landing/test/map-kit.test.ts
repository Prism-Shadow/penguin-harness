/** The kit that makes a Harness Map of a reader's project, on small projects of its own. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { check } from "../map-kit/src/check";
import { htmlOf } from "../map-kit/src/html";
import { firstInput } from "../map-kit/src/init";
import { parseJson } from "../map-kit/src/input";
import type { MapInput } from "../map-kit/src/input";
import { measure } from "../map-kit/src/measure";
import { pageOf } from "../map-kit/src/page";

const folders: string[] = [];
const temporary = () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "map-kit-"));
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

/** A repository with these files. */
function project(files: Record<string, string>): string {
  const root = temporary();
  execFileSync("git", ["init", "-q", root]);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

const CLI = `const [, , ...args] = process.argv;
const words = args.filter((one) => one !== "--help").join(" ");
console.log(words === "check" ? "Checks one site, page by page" : "check  Checks a site\\nlist   Lists the sites");
`;

const FILES = {
  "README.md": "# Tool\n\n## Usage\n\nRun it.\n",
  "AGENTS.md": "# Rules\n\nKeep it small.\n",
  "src/engine.ts": "one\n\ntwo\n",
  "src/check.ts": "one\ntwo\nthree\n",
  "cli.mjs": CLI,
  "skills/tool/SKILL.md": "---\nname: tool\ndescription: Checks a site\n---\n\nRun check.\n",
};

const metric = (name: string) => ({ name, unit: "%", better: "higher" as const });

function input(changes: Partial<MapInput> = {}): MapInput {
  return {
    languages: ["en"],
    project: { name: "tool", lead: "Checks a site", url: "https://example.com/tool" },
    core: { title: "Engine", code: ["src/engine.ts"] },
    layers: [
      {
        place: "top",
        title: "Work",
        link: "feeds",
        modules: [
          {
            id: "check",
            title: "Check",
            line: "Reads every page",
            code: ["src/check.ts"],
            commands: ["check"],
            documents: { person: "README.md#usage", developer: null, agent: null },
          },
        ],
      },
    ],
    cli: [{ name: "tool", run: ["node", "cli.mjs"], commands: ["check", "list"] }],
    skills: ["skills/tool/SKILL.md"],
    always: ["AGENTS.md"],
    scenarios: [
      {
        id: "one-site",
        title: "Check a site",
        line: "Every broken link is found",
        steps: [{ do: "Run it", see: "A list" }],
        metrics: { quality: metric("found"), cost: metric("memory"), speed: metric("time") },
      },
    ],
    ...changes,
  };
}

const checked = (root: string, map: MapInput) => check(root, map, measure(root, map));

describe("measuring a project", () => {
  it("counts lines with something on them, of code that people here wrote", () => {
    const root = project({
      "src/a.ts": "one\n\n  \ntwo\n",
      "src/a.test.ts": "test\n",
      "src/made.ts": "// @generated\nmade\n",
      "demo/show.ts": "demo\n",
      "dist/a.js": "built\n",
      "pnpm-lock.yaml": "lock\n",
      "README.md": "text\n",
    });

    const { lines, leftOut } = measure(root, { leaveOut: ["demo/"] });

    expect(Object.fromEntries(lines)).toEqual({ "src/a.ts": 2 });
    expect(Object.fromEntries(leftOut)).toEqual({
      tests: ["src/a.test.ts"],
      generated: ["src/made.ts"],
      "named in leaveOut": ["demo/show.ts"],
      built: ["dist/a.js"],
      lockfiles: ["pnpm-lock.yaml"],
      "no code": ["README.md"],
    });
  });

  it("leaves out what git ignores", () => {
    const root = project({ ".gitignore": "secret.ts\n", "secret.ts": "x\n", "a.ts": "x\n" });

    expect([...measure(root, {}).lines.keys()]).toEqual(["a.ts"]);
  });

  it("counts a command that repeats the help above it as nothing", () => {
    const { commands, withoutHelp, problems } = measure(project(FILES), input());

    expect(commands.get("tool")).toBeGreaterThan(0);
    expect(commands.get("tool check")).toBeGreaterThan(0);
    expect(commands.get("tool list")).toBe(0);
    expect(withoutHelp).toEqual(["tool list"]);
    expect(problems).toEqual([]);
  });

  it("gives the words of a command to the program as they are, without a shell", () => {
    const root = project({
      "cli.mjs": "console.log(JSON.stringify(process.argv.slice(2)))\n",
    });
    const touched = path.join(root, "touched");

    const { commands } = measure(root, {
      cli: [{ name: "tool", run: ["node", "cli.mjs", `; touch ${touched}`], commands: [] }],
    });

    expect(commands.get("tool")).toBeGreaterThan(0);
    expect(fs.existsSync(touched)).toBe(false);
  });

  it("says which command failed, and counts nothing for it", () => {
    const root = project({ "cli.mjs": "throw new Error('packages are missing')\n" });

    const { commands, problems } = measure(root, {
      cli: [{ name: "tool", run: ["node", "cli.mjs"], commands: [] }],
    });

    expect(commands.size).toBe(0);
    expect(problems.join()).toContain("packages are missing");
  });

  it("shows no ids of the data folder, and adds up what stands under one", () => {
    const data = temporary();
    for (const id of [
      "3f2a9c4e-1111-4222-8333-444455556666",
      "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
    ]) {
      fs.mkdirSync(path.join(data, "runs", id), { recursive: true });
      fs.writeFileSync(path.join(data, "runs", id, "log.txt"), "12345");
    }

    const { data: measured } = measure(project(FILES), { data: { folder: data, when: "new" } });

    expect(Object.fromEntries(measured!.bytes)).toEqual({ "runs/<id>/log.txt": 10 });
  });
});

describe("checking what was written of a project", () => {
  it("has nothing to correct in a map that fits its project, and lists what the project lacks", () => {
    const { problems, gaps } = checked(project(FILES), input());

    expect(problems).toEqual([]);
    expect(gaps.join("\n")).toMatch(/for an Agent that uses it: check/);
    expect(gaps.join("\n")).toMatch(/measurement of quality: one-site/);
  });

  it.each<[string, (map: MapInput) => void, RegExp]>([
    [
      "a path that is not there",
      (map) => (map.layers[0]!.modules[0]!.code = ["src/gone.ts"]),
      /src\/gone\.ts/,
    ],
    [
      "a section that a document does not have",
      (map) => (map.layers[0]!.modules[0]!.documents.person = "README.md#gone"),
      /README\.md#gone|gone/,
    ],
    [
      "code in two modules",
      (map) => map.layers[0]!.modules.push({ ...map.layers[0]!.modules[0]!, id: "again" }),
      /src\/check\.ts/,
    ],
    [
      "a name that has no room",
      (map) => {
        map.layers[0]!.place = "left";
        map.layers[0]!.modules[0]!.title = "A name that is far too long for its card";
      },
      /shorter/,
    ],
    [
      "an icon that does not exist",
      (map) => (map.layers[0]!.modules[0]!.icon = "gone"),
      /no icon "gone"/,
    ],
    ["a language without its text", (map) => (map.languages = ["zh", "en"]), /project\.lead/],
  ])("names %s", (_, spoil, said) => {
    const map = input();
    spoil(map);

    expect(checked(project(FILES), map).problems.join("\n")).toMatch(said);
  });
});

describe("the page", () => {
  it("gives each module its code and commands, and the core its own", () => {
    const root = project(FILES);
    const map = input();

    const { canvas } = pageOf(map, measure(root, map));

    const { files, cli } = canvas.reach["capabilities/check"]!;
    expect(files.size).toBe(3);
    expect(cli.size).toBeGreaterThan(0);
    expect(canvas.reach["engine/core"]!.files.size).toBe(2);
  });

  it("has no tree for what a project does not have", () => {
    const root = project(FILES);
    const map = input({ cli: [], skills: [], always: [], data: null });
    map.layers[0]!.modules[0]!.commands = [];

    const { canvas } = pageOf(map, measure(root, map));

    expect(canvas.legends.map(({ id }) => id)).toEqual(["files"]);
  });

  it("stays one page if a text holds the end of a script", () => {
    const root = project(FILES);
    const map = input();
    map.project.lead = "</script><script>alert(1)</script>";

    const html = htmlOf(pageOf(map, measure(root, map)), { script: "", style: "" });

    expect(html).not.toContain("<script>alert(1)");
  });
});

describe("the first map.json", () => {
  it("can be read as it is, and names what the repository says by itself", () => {
    const root = project({
      ...FILES,
      "package.json": JSON.stringify({
        name: "tool",
        description: "Checks a site",
        bin: { tool: "cli.mjs", "add-tool": "./cli.mjs" },
      }),
    });

    const first = parseJson(firstInput(root)) as MapInput;

    expect(first.project.name).toBe("tool");
    expect(first.cli).toHaveLength(1);
    expect(first.skills).toEqual(["skills/tool/SKILL.md"]);
    expect(first.always).toEqual(["AGENTS.md"]);
  });
});
