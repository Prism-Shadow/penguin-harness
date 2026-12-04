import { runGenDocs } from "./gen-docs/index.js";
import { runGenIfaces, type GenIfacesHost } from "./gen-ifaces/index.js";

export type { GenIfacesHost } from "./gen-ifaces/index.js";

const USAGE = `Usage: penguin-kit <command> [options]  (alias: pek)

Commands:
  build   Project interfaces and module manifests into ifaces.json (defaults: --project tsconfig.json --out ifaces.json)
  docs    Generate plugin Markdown reference docs (defaults: --project tsconfig.json --out docs)`;

export function runPenguinKit(argv: readonly string[], host: GenIfacesHost): void {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(USAGE);
    process.exit(cmd ? 0 : 2);
  }
  if (cmd === "build") {
    runGenIfaces(rest, host);
    return;
  }
  if (cmd === "docs") {
    runGenDocs(rest);
    return;
  }
  console.error(`penguin-kit: unknown command '${cmd}'\n\n${USAGE}`);
  process.exit(2);
}
