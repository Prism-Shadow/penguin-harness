/**
 * The legacy evaluation skills reads moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `legacy-evaluation-skills`); this path
 * re-exports them unchanged so the server's own import paths keep one site.
 */
export {
  editedSkillCopies,
  skillFingerprint,
} from "@prismshadow/penguin-library-workbench/legacy-evaluation-skills";
