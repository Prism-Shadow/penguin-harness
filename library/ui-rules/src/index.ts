/**
 * The UI rules: what is wrong in any page, what is wrong in PenguinHarness's own screens and in
 * the pages of its workbenches, and how to write it instead.
 *
 * `scan(files, { surface })` finds. It reads the records in ./rules, depends on nothing and touches
 * no file: the caller reads the files.
 */
export { readable } from "./read/source.js";
export { RULES, ruleOf, rulesFor } from "./rules/index.js";
export { scan, type ScanOptions } from "./scan.js";
export type {
  Edit,
  Example,
  Excused,
  Finding,
  Level,
  Rule,
  ScanFile,
  ScanResult,
  Surface,
} from "./types.js";
