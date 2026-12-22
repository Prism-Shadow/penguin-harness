/**
 * The scanner as a command, one file with nothing to install: it travels with a skill and runs in
 * plain Node on any page.
 *
 *   ui-rules <file or folder>… [--surface standalone|app-plain|app-tsx|product] [--fix] [--all] [--json]
 *   ui-rules --rules [--surface …]
 *
 * Exits 1 when a problem is left, 2 when it could not scan.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  applyFixes,
  describeRules,
  formatFindings,
  formatPlace,
  scan,
  SURFACES,
  type Surface,
} from "./index.js";
import { readFiles } from "./files.js";

const USAGE = `Usage: ui-rules <file or folder>… [--surface ${SURFACES.join("|")}] [--fix] [--all] [--json]
       ui-rules --rules [--surface …]`;

export function main(args: readonly string[], print: (line: string) => void = console.log): number {
  const paths: string[] = [];
  let surface: Surface = "standalone";
  const flags = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--surface") {
      const given = args[++i];
      if (!SURFACES.includes(given as Surface))
        throw new Error(`Unknown surface: ${given}\n${USAGE}`);
      surface = given as Surface;
    } else if (/^--(fix|all|json|rules)$/.test(arg)) flags.add(arg.slice(2));
    else if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}\n${USAGE}`);
    else paths.push(arg);
  }
  if (flags.has("rules")) {
    print(describeRules(surface));
    return 0;
  }
  if (paths.length === 0) throw new Error(USAGE);

  let files = paths.flatMap((path) => readFiles(path));
  let result = scan(files, { surface });
  if (flags.has("fix")) {
    const fixed = applyFixes(files, result.findings);
    for (const file of fixed) {
      writeFileSync(resolve(file.path), file.text);
      print(`Fixed ${file.fixed} in ${file.path}`);
    }
    const next = new Map(fixed.map((file) => [file.path, file]));
    files = files.map((file) => next.get(file.path) ?? file);
    result = scan(files, { surface });
  }
  if (flags.has("json")) print(JSON.stringify(result, null, 2));
  else {
    const command = `ui-rules ${paths.join(" ")} --surface ${surface}`;
    const fix = flags.has("fix") ? {} : { fix: `${command} --fix` };
    if (flags.has("all")) for (const finding of result.findings) print(formatPlace(finding));
    else
      for (const line of formatFindings(result, { ...fix, all: `${command} --all` })) print(line);
    for (const e of result.excused) print(`Allowed: ${e.path}:${e.line} ${e.rule}: ${e.reason}`);
    for (const e of result.unused) print(`Not needed: ${e.path}:${e.line} ui-allow ${e.rule}`);
    for (const { path, why } of result.skipped)
      print(`Not read, ${why === "library" ? "a library" : "a page to be photographed"}: ${path}`);
    const problems = result.findings.filter((f) => f.level === "problem").length;
    print(
      `${result.files.length} file${result.files.length === 1 ? "" : "s"} read, ${problems} problem${problems === 1 ? "" : "s"}.`,
    );
  }
  return result.findings.some((f) => f.level === "problem") ? 1 : 0;
}
