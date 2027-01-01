/** `node map-kit.mjs <command>`: makes a Harness Map of the project it is run in. */
import fs from "node:fs";
import path from "node:path";
import viewer from "virtual:map-kit/viewer";
import { ICONS } from "../../../ui/src/components/icons/icons";
import { check } from "./check";
import type { Findings } from "./check";
import { htmlOf } from "./html";
import { firstInput } from "./init";
import { FOLDER, INPUT, modulesOf, readInput } from "./input";
import { measure, MEASUREMENTS, reportOf, writeMeasurements } from "./measure";
import { pageOf } from "./page";

const PAGE = `${FOLDER}/index.html`;

const HELP = `map-kit makes a Harness Map of the project in the current folder.

  init      write ${INPUT}, with what the repository says by itself
  measure   count lines, disk space and tokens into ${MEASUREMENTS}
  check     say what is wrong in ${INPUT}, and what the project lacks
  build     measure, check, and write ${PAGE}
  icons     list the names of the icons

Options:
  --root <folder>   the project, if it is not the current folder

It sends nothing anywhere. Of the project it runs only the commands named under "cli" in
${INPUT}, with what prints their help. Read guide.md, beside this script, first.`;

function rootOf(args: string[]): string {
  const at = args.indexOf("--root");
  return path.resolve(at < 0 ? "." : (args[at + 1] ?? "."));
}

const listed = (title: string, lines: readonly string[]) =>
  lines.length === 0 ? "" : `${title}\n${lines.map((line) => `  - ${line}`).join("\n")}\n`;

function tell({ problems, gaps }: Findings): void {
  process.stdout.write(listed("Gaps, shown as missing on the map:", gaps));
  process.stdout.write(listed(`To correct in ${INPUT}:`, problems));
}

function run([command, ...args]: string[]): number {
  const root = rootOf(args);
  const say = (text: string) => process.stdout.write(`${text}\n`);
  switch (command) {
    case "init": {
      const file = path.join(root, INPUT);
      if (fs.existsSync(file)) throw new Error(`${INPUT} is there already. Nothing was changed.`);
      const first = firstInput(root);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, first);
      say(`${INPUT} is written. Next: \`measure\`, to see where the code is.`);
      return 0;
    }
    case "measure": {
      const measured = measure(root, readInput(root));
      writeMeasurements(root, measured);
      say(reportOf(measured));
      process.stdout.write(listed("To correct:", measured.problems));
      return measured.problems.length > 0 ? 1 : 0;
    }
    case "check":
    case "build": {
      const input = readInput(root);
      const measured = measure(root, input);
      if (command === "build") writeMeasurements(root, measured);
      const findings = check(root, input, measured);
      tell(findings);
      if (findings.problems.length > 0) {
        if (command === "build") say(`${PAGE} was not written.`);
        return 1;
      }
      if (command === "check") {
        say("Nothing to correct.");
        return 0;
      }
      const page = pageOf(input, measured);
      fs.writeFileSync(path.join(root, PAGE), htmlOf(page, viewer));
      say(
        `${PAGE} is written: ${modulesOf(input).length} modules, ${input.scenarios.length} scenarios.`,
      );
      return 0;
    }
    case "icons":
      say(Object.keys(ICONS).join(" "));
      return 0;
    default:
      say(HELP);
      return command === undefined || ["help", "--help", "-h"].includes(command) ? 0 : 1;
  }
}

try {
  process.exitCode = run(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
}
