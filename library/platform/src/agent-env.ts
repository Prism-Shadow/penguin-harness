/**
 * Pure agent subprocess environment policy helpers shared by SessionManager and the server's
 * proxy / CLI-shim modules. The single definition lives in `@prismshadow/penguin-library-http/proxy-env`
 * so host networking does not import `library/platform`; re-exported here unchanged for platform callers.
 */
export {
  LOOPBACK_NO_PROXY,
  LOCAL_NETWORKS,
  mergedNoProxy,
  agentNoProxy,
  cliShimDir,
} from "@prismshadow/penguin-library-http/proxy-env";
