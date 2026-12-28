/**
 * Thin wiring shim for `penguin-kit` (alias: `pek`): passes core's plugin-table and
 * feature-expr validators into `@prismshadow/penguin-library-toolchain/penguin-kit`.
 */
import { runPenguinKit } from "@prismshadow/penguin-library-toolchain/penguin-kit";
import { LIBRARY_SLOTS } from "../plugin/contributions.js";
import {
  collectFeatureExprRefs,
  FeatureExprError,
  formatFeatureExpr,
  parseFeatureExpr,
} from "../plugin/feature-expr.js";
import { isValidFeatureIdent } from "../plugin/feature-ident.js";
import {
  BUILTIN_PARTITION_VALIDATORS,
  isValidDepPackageName,
  isValidDepVersionConstraint,
  parsePluginTable,
} from "../plugin/table.js";

process.exitCode = runPenguinKit(process.argv.slice(2), {
  parsePluginTable,
  librarySlots: { features: LIBRARY_SLOTS.features, deps: LIBRARY_SLOTS.deps },
  parseFeatureExpr,
  collectFeatureExprRefs,
  formatFeatureExpr,
  isFeatureExprError: (err): err is Error => err instanceof FeatureExprError,
  builtinPartitionValidators: BUILTIN_PARTITION_VALIDATORS,
  isValidDepPackageName,
  isValidDepVersionConstraint,
  isValidFeatureIdent,
});
