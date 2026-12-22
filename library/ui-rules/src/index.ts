/**
 * The UI rules: what is wrong in any page, what is wrong in PenguinHarness's own screens and in
 * the pages of its workbenches, and how to write it instead.
 *
 * `scan(files, { surface })` finds, `formatFindings(result)` says it in a few lines, `applyFixes`
 * settles what needs no judgement, `describeRules(surface)` writes the rules out. All of it reads
 * the same records (./rules), depends on nothing and touches no file: the caller reads the files.
 * `hints(apps)` is what an Agent is told about the pages it just wrote, without asking.
 */
export { applyFixes, type FixedFile } from "./fix.js";
export { formatFindings, formatPlace, type FormatOptions } from "./format.js";
export { describeRule, describeRules } from "./rule-text.js";
export { readable } from "./read/source.js";
export { RULES, ruleOf, rulesFor, rulesTold, SWITCHES, type Switch } from "./rules/index.js";
export { hints, hintsAside } from "./hints.js";
export { NothingScanned, pageSurface, scan, scanAside, type ScanOptions } from "./scan.js";
export { SURFACES } from "./types.js";
export type {
  Edit,
  Example,
  Excused,
  Skipped,
  Finding,
  Level,
  Rule,
  ScanFile,
  ScanResult,
  Surface,
} from "./types.js";
