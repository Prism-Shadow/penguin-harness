/**
 * The module trees behind the CLI's command tables. The CLI reads its commands straight off
 * their classes and boots no tree at run time (core's `contributedCommands`), so what a tree
 * checks — each class against its manifest in the generated table, each entry against the slot's
 * data type, each code half bound — is checked here, on the classes this build ships.
 *
 * - Given the generated tables, booting `CliCommandsModule`, `CompanyCommandsModule` and
 *   `ShippedCommandsModule` (once per shipped module) succeeds, and each tree collects the
 *   commands the CLI reads: the same ids, keys and summaries, in the same order.
 */
import { describe, expect, it } from "vitest";
import { bootModules, moduleDefOf } from "@prismshadow/penguin-core/kernel";
import type {
  IfaceTable,
  ManifestTable,
  ModuleClass,
  Resources,
} from "@prismshadow/penguin-core/kernel";
import { contributedCommands, type ContributedCommand } from "@prismshadow/penguin-core/cli";
import { bootCompanyCommands, companyCommands } from "@prismshadow/penguin-server/cli";
import { builtinCommands, CliCommandsModule } from "../src/cli-commands.js";
import type { CliCommands } from "../src/cli-commands.js";
import { cliCommandComponents } from "../src/cli-commands.gen.js";
import { shippedCliModules, ShippedCommandsModule } from "../src/cli-modules.js";
import type { ShippedCommands } from "../src/cli-modules.js";
import table from "../src/ifaces.json" with { type: "json" };

type Table = IfaceTable & { modules: ManifestTable };
const host = table as unknown as Table;

const noResources: Resources = { register: () => () => {}, claim: () => undefined };

/** Boots `classes` as the contributors of the slot `owner` holds and returns what `alias` lists. */
async function booted(
  owner: ModuleClass,
  alias: string,
  classes: readonly ModuleClass[],
  own: Partial<Table> = host,
): Promise<readonly ContributedCommand[]> {
  const root = moduleDefOf(owner, {
    manifests: host.modules,
    extra: classes.map((cls) => moduleDefOf(cls, { manifests: own.modules ?? {} })),
  });
  const ifaces: IfaceTable = {
    ifaces: { ...own.ifaces, ...host.ifaces },
    types: { ...own.types, ...host.types },
  };
  const tree = await bootModules(root, { ifaces, resources: noResources });
  try {
    return tree.api<CliCommands | ShippedCommands>(owner.name, alias).list() as never;
  } finally {
    tree.dispose();
  }
}

/** The data half of each command, which is all two readings of one class can disagree on. */
const data = (commands: readonly Omit<ContributedCommand, "code">[]) =>
  commands.map(({ id, key, summary }) => ({ id, key, summary }));

describe("the commands the CLI reads off the classes are the ones their module trees collect", () => {
  it("the CLI's own", async () => {
    const tree = await booted(CliCommandsModule, "cliCommands", cliCommandComponents);
    expect(tree.length).toBeGreaterThan(0);
    expect(data(await builtinCommands())).toEqual(data(tree));
  });

  it("the company module's", async () => {
    const tree = await bootCompanyCommands();
    expect(tree.length).toBeGreaterThan(0);
    expect(data(await companyCommands())).toEqual(data(tree));
  });

  it.each(shippedCliModules().map((entry) => [entry.package, entry] as const))(
    "%s",
    async (_name, entry) => {
      const module = await entry.load();
      const own = module.ifaces as Partial<Table>;
      const tree = await booted(ShippedCommandsModule, "shippedCommands", module.modules, own);
      expect(tree.length).toBeGreaterThan(0);
      const read = await contributedCommands(module.modules, "ShippedCommandsModule.commands");
      expect(data(read)).toEqual(data(tree));
    },
  );
});
