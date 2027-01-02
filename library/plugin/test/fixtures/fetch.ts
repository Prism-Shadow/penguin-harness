/**
 * Compatibility re-export of the shared outbound HTTP fetch fake from `@prismshadow/penguin-testing`.
 * All exports match the historical local fixture so existing tests remain unmodified.
 */
export {
  fakeFetch,
  fetchFailed,
  jsonResponse,
  stubFetch,
  type FetchCall,
  type FetchFake,
  type FetchScript,
} from "@prismshadow/penguin-testing/edges";
