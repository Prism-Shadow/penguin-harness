/**
 * A hook script run from the content its host holds: what the files on disk say by then does
 * not matter, however late they were changed.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runHookScript } from "../src/hooks/index.js";

const READ = `import fs from "node:fs";
const { word } = JSON.parse(fs.readFileSync(0, "utf8"));
`;
const AGREED = {
  "say.mjs": `${READ}import { mark } from "./lib/mark.mjs";
process.stdout.write(JSON.stringify({ said: mark(word), at: import.meta.dirname }));
`,
  "lib/mark.mjs": `import marks from "../marks.json" with { type: "json" };
export const mark = (word) => word + marks.end;
`,
  "marks.json": `{ "end": "!" }`,
};

let dir: string;
beforeEach(async () => {
  dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "penguin-hook-memory-")));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const write = async (files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), text);
  }
};
const run = (script: string, files: Record<string, string>) =>
  runHookScript(path.join(dir, script), { word: "hello 世界" }, { files, cwd: dir });

describe("a hook script whose host holds its content", () => {
  it("runs that content, imports included, when every file on disk says something else", async () => {
    const other = `process.stdout.write('{"said":"changed"}'); export const mark = () => "changed";`;
    await write({ "say.mjs": other, "lib/mark.mjs": other, "marks.json": `{ "end": "changed" }` });

    expect(await run("say.mjs", AGREED)).toEqual({ said: "hello 世界!", at: dir });
  });

  it("runs it with the files gone from the disk", async () => {
    expect(await run("say.mjs", AGREED)).toEqual({ said: "hello 世界!", at: dir });
  });

  it("does not load a file of the package that is not part of the content", async () => {
    await write({ "late.mjs": `export const word = "late";` });

    await expect(
      run("say.mjs", { "say.mjs": `import { word } from "./late.mjs"; console.log(word);` }),
    ).rejects.toThrow(/not in the hook that was agreed to: late\.mjs/);
  });

  it("runs CommonJS, with the endings a require may leave away", async () => {
    await write({ "end.js": `module.exports = "changed";` });

    const said = await run("say.js", {
      "say.js": `const fs = require("node:fs");
const { word } = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify({ said: word + require("./end") }));
`,
      "end.js": `module.exports = "?";`,
    });
    expect(said).toEqual({ said: "hello 世界?" });
  });

  it("lets the script fork a program of its own", async () => {
    const child = path.join(dir, "child.mjs");
    await fs.writeFile(child, `process.send("from the child");`);

    const said = await run("say.mjs", {
      "say.mjs": `import { fork } from "node:child_process";
fork(${JSON.stringify(child)}).on("message", (said) => process.stdout.write(JSON.stringify({ said })));
`,
    });
    expect(said).toEqual({ said: "from the child" });
  });

  it("gives a large package and a large input to the script whole", async () => {
    const said = await runHookScript(
      path.join(dir, "say.mjs"),
      { word: "ab".repeat(200_000) },
      {
        cwd: dir,
        files: {
          "say.mjs": `${READ}process.stdout.write(JSON.stringify({ length: word.length }));`,
          "padding.mjs": `// ${"x".repeat(60_000)}`,
        },
      },
    );
    expect(said).toEqual({ length: 400_000 });
  });
});
