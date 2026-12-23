/**
 * Where the public Agent API is mounted; the wire version is in the path. It lives with the HTTP
 * vocabulary because the auth middleware, which knows nothing of Agents, lets this path through.
 */
export const AMSP_PREFIX = "/api/amsp/v1";
