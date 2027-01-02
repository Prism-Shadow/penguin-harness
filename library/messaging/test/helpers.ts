/**
 * Re-exports the shared outbound HTTP fetch fake and `waitFor` from `@prismshadow/penguin-testing`,
 * keeping existing messaging test imports unchanged.
 */
export {
  fakeFetch,
  jsonResponse,
  stubFetch,
  waitFor,
  type FetchCall,
  type FetchFake,
  type FetchScript,
} from "@prismshadow/penguin-testing/edges";
