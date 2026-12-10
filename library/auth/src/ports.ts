/**
 * Narrow structural ports for what the moved auth routes and services reach across package
 * edges: shapes this package cannot import (their owners depend on this one, or they live in
 * the server), restated member-for-member the way `@prismshadow/penguin-library-http/host-ports`
 * restates the runtime's capabilities. The server keeps the compile-time proof that each
 * claimant satisfies its copy.
 */
import type { MiddlewareHandler } from "hono";
import type { DesktopService } from "@prismshadow/penguin-library-setting/desktop-service";

/**
 * The desktop shell's one-shot login-token redemption, as the auth claim route needs it: the
 * one member of the setting domain's `DesktopService` (and the server's `DesktopApi` pick of
 * it) that authentication touches. Null when this server is not the shell's child.
 */
export interface DesktopLoginRedeemer {
  redeemLoginToken(candidate: string): boolean;
}

/**
 * The guard that turns off user-management surfaces in the desktop app (single-user): the
 * setting domain's `rejectInDesktopMode`, declared here at the consumer because the auth
 * package cannot depend on the setting package (the setting package depends on this one).
 * The server's component passes the setting domain's own implementation in.
 */
export type RejectInDesktopMode = (deps: { desktop: DesktopService | null }) => MiddlewareHandler;
