/**
 * `penguin org` — the plugin's CLI half (`./cli`), the CLI module the CLI's build compiles in
 * (rfcs/PRFC-0024-cli-modules.md, "Shipped plugins' CLI modules"). One `@Component` contributes the
 * command to the CLI's `ShippedCommandsModule.commands`: the entry is its data half (its key and
 * one-line summary), the `@Bind(entry.id)` field its code half. The default export hands the CLI
 * the class, the table it is checked against (`cli-ifaces.json`, generated over src/cli alone) and
 * the command's own message group.
 *
 * Being compiled in, the command is in every CLI, whatever plugins an Agent or a server has:
 * company mode's routes and scheduler are the server's own. The code reaches the host only through
 * the core contract and the CLI face (`@prismshadow/penguin-library-cli`); the API's shapes come
 * from the organization library as types.
 */
import { Bind, Component } from "@prismshadow/penguin-core/plugin";
import type {
  CliCommandCode,
  CliCommandProgram,
  CliCommandSummary,
  CliModule,
} from "@prismshadow/penguin-core/cli";
import type { Command } from "commander";
import table from "../../cli-ifaces.json" with { type: "json" };
import { registerOrgCommand } from "./org.js";
import { orgEn } from "./org-en.messages.js";
import type { OrgMessages } from "./org.messages.js";
import { orgZh } from "./org-zh.messages.js";

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;

/** `penguin org`. */
@Component({
  contributes: {
    "ShippedCommandsModule.commands": [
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

/** The company CLI module: the command class, the table it is checked against, its messages. */
const companyCliModule = {
  modules: [OrgCommand],
  ifaces: table,
  messages: { en: orgEn, zh: orgZh },
} satisfies CliModule;

export default companyCliModule;

// What a caller checks the command's output against.
export { orgEn, orgZh };
export type { OrgMessages };
