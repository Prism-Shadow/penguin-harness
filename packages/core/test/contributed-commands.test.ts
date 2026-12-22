/**
 * Reading a list of command classes without a module tree (src/cli/contributed.ts).
 *
 * - Given command classes, their commands come back in the order of the list and of each class's
 *   entries, each with the code half its `@Bind` field holds; entries of other slots are left out,
 *   and a `setup()` that is a promise is waited for.
 * - A class that is no command class is refused by name: undecorated, requiring something from a
 *   tree, or leaving an entry without a code half.
 */
import { describe, expect, it } from "vitest";
import { contributedCommands, type CliCommandCode } from "../src/cli/index.js";
import { Bind, Component, Use } from "../src/plugin/index.js";

const SLOT = "HostModule.commands";
const code = (): CliCommandCode => ({ register: () => {} });
const summary = (text: string) => ({ en: text, zh: text });

@Component({
  contributes: {
    [SLOT]: [
      { id: "t.one", key: "one", summary: summary("One") },
      { id: "t.two", key: "one.two", summary: summary("Two") },
    ],
    "OtherModule.things": [{ id: "t.thing" }],
  },
})
class Pair {
  static readonly one = code();
  static readonly two = code();
  @Bind("t.two") second!: CliCommandCode;
  @Bind("t.one") first!: CliCommandCode;
  @Bind("t.thing") thing!: string;
  setup() {
    this.first = Pair.one;
    this.second = Pair.two;
    this.thing = "not a command";
  }
}

@Component({
  contributes: { [SLOT]: [{ id: "t.late", key: "late", summary: summary("Late") }] },
})
class Late {
  static readonly late = code();
  @Bind("t.late") command!: CliCommandCode;
  async setup() {
    await Promise.resolve();
    this.command = Late.late;
  }
}

@Component({
  contributes: { [SLOT]: [{ id: "t.open", key: "open", summary: summary("Open") }] },
})
class Unassigned {
  @Bind("t.open") command!: CliCommandCode;
}

@Component()
class Requiring {
  @Use() service!: object;
}

class Undecorated {}

describe("contributedCommands", () => {
  it("reads every command of the slot with its code half, in the order of the classes", async () => {
    expect(await contributedCommands([Late, Pair], SLOT)).toEqual([
      { id: "t.late", key: "late", summary: summary("Late"), code: Late.late },
      { id: "t.one", key: "one", summary: summary("One"), code: Pair.one },
      { id: "t.two", key: "one.two", summary: summary("Two"), code: Pair.two },
    ]);
  });

  it.each([
    ["undecorated", Undecorated, /Undecorated/],
    ["with a requirement", Requiring, /Requiring.*'service'/],
    ["with an entry it binds no code to", Unassigned, /Unassigned.*'t\.open'/],
  ])("refuses a class that is no command class: %s", async (_case, cls, message) => {
    await expect(contributedCommands([Pair, cls], SLOT)).rejects.toThrow(message);
  });
});
