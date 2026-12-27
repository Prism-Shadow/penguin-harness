import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { extractAll } from "../../references/src/extract/index";
import { readSlots } from "../src/extract/slots";

describe("who fills the slots of the module tree", () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  const module = (name: string, contributes: string, decorator = "Module") =>
    `import { ${decorator} } from "@prismshadow/penguin-core/kernel";
@${decorator}({ contributes: ${contributes} })
export class ${name} {}
`;
  const slots = () => {
    const { modules, components } = extractAll(repo);
    return readSlots([...modules, ...components]);
  };

  it("counts what each half of a plugin contributes, under the plugin", () => {
    write(
      "plugins/notes/src/index.ts",
      module("Notes", `{ "PluginLibraryModule.skills": [{ id: "a" }, { id: "b" }] }`, "Component"),
    );
    write(
      "plugins/notes/src/server/module.ts",
      module("NotesRoutes", `{ "HttpModule.routes": [{ id: "notes.routes" }] }`),
    );
    write(
      "plugins/notes/src/cli/index.ts",
      module("NotesCommand", `{ "ShippedCommandsModule.commands": [{ id: "notes.cli" }] }`),
    );
    write(
      "plugins/notes/src/web/module.ts",
      module("NotesWeb", `{ "WebAppModule.pages": [{ id: "notes.page" }] }`),
    );
    expect(slots()).toEqual([
      { slot: "HttpModule.routes", own: 0, plugins: { notes: 1 } },
      { slot: "PluginLibraryModule.skills", own: 0, plugins: { notes: 2 } },
      { slot: "ShippedCommandsModule.commands", own: 0, plugins: { notes: 1 } },
      { slot: "WebAppModule.pages", own: 0, plugins: { notes: 1 } },
    ]);
  });

  it("puts the product's own modules in the same slots, apart from the plugins", () => {
    write(
      "library/chat/src/routes.ts",
      module("ChatRoutes", `{ "HttpModule.routes": [{ id: "a" }, { id: "b" }] }`),
    );
    write(
      "packages/server/src/routes.ts",
      module("ServerRoutes", `{ "HttpModule.routes": [{ id: "c" }] }`),
    );
    write(
      "plugins/goal/src/index.ts",
      module("Goal", `{ "HttpModule.routes": [{ id: "goal" }], "Empty.slot": [] }`),
    );
    expect(slots()).toEqual([{ slot: "HttpModule.routes", own: 3, plugins: { goal: 1 } }]);
  });

  it("leaves out what a plugin only says of itself", () => {
    write(
      "plugins/goal/src/index.ts",
      module(
        "Goal",
        `{ "PluginLibraryModule.cards": [{ id: "goal" }], "PluginLibraryModule.hooks": [{ id: "stop" }] }`,
      ),
    );
    expect(slots()).toEqual([{ slot: "PluginLibraryModule.hooks", own: 0, plugins: { goal: 1 } }]);
  });

  it("follows a list that is a constant of its own", () => {
    write(
      "plugins/goal/src/index.ts",
      `const hooks = [{ id: "stop" }, { id: "start" }] as const;
${module("Goal", `{ "PluginLibraryModule.hooks": [...hooks] }`)}`,
    );
    expect(slots()).toEqual([{ slot: "PluginLibraryModule.hooks", own: 0, plugins: { goal: 2 } }]);
  });
});
