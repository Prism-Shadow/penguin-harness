/**
 * Semantic id rules live in `@prismshadow/penguin-library-http/ids` so both `library/auth`
 * and `library/agent` share one implementation without a circular dependency; re-exported
 * here to preserve existing `@prismshadow/penguin-library-agent/ids` imports.
 */
export {
  isNewSemanticId,
  NEW_ID_RULE,
  PROJECT_ID_MAX_LENGTH,
  PROJECT_SUFFIX_PATTERN,
  randomHex8,
  SEMANTIC_ID_PATTERN,
  SEMANTIC_ID_RULE,
  USERNAME_PATTERN,
} from "@prismshadow/penguin-library-http/ids";
