/**
 * Hono env: variables injected by the auth middleware. A contract type — the middleware
 * that fills these lives in the server (the request's credential check is assembly, not
 * vocabulary), but every route and middleware on both sides speaks this shape, so it
 * belongs beside the HTTP pieces they share.
 */
import type { SessionClaims } from "@prismshadow/penguin-library-auth/session-token";
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";

export type AppEnv = {
  Variables: {
    user: UserRow;
    /** How the current session was established — see {@link SessionVia}. */
    sessionVia: SessionVia;
    /**
     * Set when the cookie is a session `penguin auth token` minted from the data root — the
     * one a hub presents on every request it forwards to this machine. Absent on every other
     * path, the API socket included.
     */
    cliSession?: boolean;
    /**
     * Set when the request carries a session credential (session-token.ts): the Session it
     * speaks for. The HTTP layer narrows the request to the route table (session-scope.ts).
     */
    sessionScope?: SessionClaims;
    /** A verified sign-in carried as Bearer, never a boot or scoped Session token. */
    bearerSignIn?: boolean;
  };
};
