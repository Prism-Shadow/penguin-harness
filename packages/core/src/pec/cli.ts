/**
 * Thin wiring shim for `pec` (`pec build` / `pec docs`): passes core's plugin-table and
 * feature-expr validators into `@prismshadow/penguin-library-toolchain/pec`.
 */
import { runPec } from "@prismshadow/penguin-library-toolchain/pec";
import { LIBRARY_SLOTS } from "../plugin/contributions.js";
import {
  collectFeatureExprRefs,
  FeatureExprError,
  formatFeatureExpr,
  parseFeatureExpr,
} from "../plugin/feature-expr.js";
import {
  BUILTIN_PARTITION_VALIDATORS,
  isValidDepPackageSpecifier,
  isValidFeatureIdent,
  parsePluginTable,
} from "../plugin/table.js";

runPec(process.argv.slice(2), {
  parsePluginTable,
  librarySlots: { features: LIBRARY_SLOTS.features, deps: LIBRARY_SLOTS.deps },
  parseFeatureExpr,
  collectFeatureExprRefs,
  formatFeatureExpr,
  isFeatureExprError: (err): err is Error => err instanceof FeatureExprError,
  builtinPartitionValidators: BUILTIN_PARTITION_VALIDATORS,
  isValidDepPackageSpecifier,
  isValidFeatureIdent,
});
