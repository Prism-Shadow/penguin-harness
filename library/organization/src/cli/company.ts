/**
 * The organization package's CLI commands, as contributions: one `@Component` per command,
 * whose `contributes["CompanyCommandsModule.commands"]` entry is the command's data half (its
 * key and one-line summary) and whose `@Bind(entry.id)` field is its code half.
 * `CompanyCommandsModule` owns the slot and collects them — other packages can contribute
 * their own commands to the same slot the same way.
 *
 * The host takes the commands from {@link companyCommands}, turns each key into its command node,
 * writes the summary as the node's description, then calls the bound register with that node. A
 * register never names its own path. {@link bootCompanyCommands} collects the same commands in a
 * module tree, which checks the classes against the host's generated table.
 */
import { Bind, Component, Interface, Module, Provide } from "@prismshadow/penguin-core/plugin";
import type {
  ClassCtx,
  IfaceTable,
  ManifestTable,
  Resources,
  Slot,
} from "@prismshadow/penguin-core/kernel";
import { contributedCommands } from "@prismshadow/penguin-core/cli";
import type {
  CliCommandCode,
  CliCommandData,
  CliCommandProgram,
  CliCommandSummary,
} from "@prismshadow/penguin-core/cli";
import type { Command } from "commander";
import type { OrgMessages } from "./org.messages.js";
import { registerOrgCommand } from "./org.js";

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;

/** `penguin org`. */
@Component({
  contributes: {
    "CompanyCommandsModule.commands": [
      {
        id: "company.org",
        key: "org",
        summary: {
          en: "Company mode: manage an organization (employees, desks, calendar, tickets, channels, finance)",
          zh: "公司模式：管理组织（员工、工位、日程、工单、频道、财务）",
        } satisfies CliCommandSummary,
      },
    ],
  },
})
export class OrgCommand {
  @Bind("company.org") command!: CliCommandCode<OrgMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerOrgCommand(node(command), ctx.messages);
      },
    };
  }
}

/** One collected command: its data half and the code half its class bound. */
export interface CompanyCommand {
  readonly id: string;
  readonly key: string;
  readonly summary: CliCommandSummary;
  readonly code: CliCommandCode<OrgMessages>;
}

/** The collector's face: the contributed commands, in contribution order (the order help lists them in). */
@Interface()
export abstract class CompanyCommands {
  abstract list(): readonly CompanyCommand[];
}

/** The slot `CompanyCommandsModule` owns: a command's key and summary, and the code half it binds. */
export interface CompanyCommandsSlots {
  commands: Slot<CliCommandData, CliCommandCode<OrgMessages>>;
}

/** Owns the `commands` slot; its children are the package's contributed commands. */
@Module({
  children: [OrgCommand],
})
export class CompanyCommandsModule {
  @Provide() companyCommands!: CompanyCommands;
  setup({ contributions }: ClassCtx) {
    // The kernel checked each entry against the slot's data type at boot, and resolved
    // every code half by its id.
    const commands: CompanyCommand[] = (contributions.commands ?? []).map((c) => ({
      id: c.id,
      key: c.data.key as string,
      summary: c.data.summary as unknown as CliCommandSummary,
      code: c.code as CliCommandCode<OrgMessages>,
    }));
    this.companyCommands = { list: () => commands };
  }
}

/** The package's commands, read off their classes in the order help lists them in. */
export function companyCommands(): Promise<readonly CompanyCommand[]> {
  return contributedCommands<OrgMessages>([OrgCommand], "CompanyCommandsModule.commands");
}

/** The commands hold no live resources, so the registry holds nothing. */
const noResources: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

/**
 * Boots `CompanyCommandsModule` against the host's generated interface table and returns what it
 * collected. `table` is the host's `gen:ifaces` JSON (the manifest table it was generated with
 * carries this module's children); the kernel, loaded for this alone, checks the entries against
 * the slot's data type at boot.
 */
export async function bootCompanyCommands(
  ifaces: IfaceTable & { modules: ManifestTable },
): Promise<readonly CompanyCommand[]> {
  const { bootModules, moduleDefOf } = await import("@prismshadow/penguin-core/kernel");
  const root = moduleDefOf(CompanyCommandsModule, { manifests: ifaces.modules });
  const tree = await bootModules(root, { ifaces, resources: noResources });
  try {
    return tree.api<CompanyCommands>("CompanyCommandsModule", "companyCommands").list();
  } finally {
    tree.dispose();
  }
}
