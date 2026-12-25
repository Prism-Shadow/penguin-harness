/**
 * Hand-rolled request validation helpers. The general vocabulary lives in the http
 * package (`@prismshadow/penguin-library-http/validate`, services+http+cli restack T0)
 * and is re-exported here unchanged. The Session domain's own paging checks live in the
 * session package (`@prismshadow/penguin-library-session/paging`) and are re-exported
 * here alongside them, so every server-side import site stays.
 */
export {
  badRequest,
  pathParam,
  requireValidId,
  parseNonNegativeInt,
  positiveIntParam,
  paginationQuery,
  optionalPagingQuery,
  readJson,
  requireString,
  optionalString,
  optionalStringArray,
  requireProjectDir,
  requireEnum,
  optionalEnum,
  optionalNumber,
  optionalBoolean,
  optionalDateParam,
} from "@prismshadow/penguin-library-http/validate";
export type { StringRule, NumberRule } from "@prismshadow/penguin-library-http/validate";

export {
  parseActivityCursor,
  optionalSessionListPagingQuery,
} from "@prismshadow/penguin-library-session/paging";

export { listingViewOfRequest } from "@prismshadow/penguin-library-session/runtime/listing-view";
