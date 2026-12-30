/**
 * The UI rules: what is wrong in any page, what is wrong in PenguinHarness's own screens and in
 * the pages of its workbenches, and how to write it instead.
 *
 * It depends on nothing and touches no file: the caller reads the files.
 */
export { readable } from "./read/source.js";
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
