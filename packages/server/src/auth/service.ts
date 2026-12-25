/**
 * The auth service moved to the auth domain library package
 * (@prismshadow/penguin-library-auth/service, services+routes restack S21) — it speaks the
 * library's vocabulary and structural ports. This file keeps the assembly: the Provider binds
 * the service's ports to the server's capabilities, and re-exports the moved shapes for the
 * server's own import paths.
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { AuthState, Clock, Config } from "../hmr/capabilities.js";
import type {
  Auth,
  AuthSessions,
  AuthVerifier,
  FirstAdminCreatedHook,
  Users,
} from "@prismshadow/penguin-library-auth";
import type { PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { AuthService } from "@prismshadow/penguin-library-auth/service";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";

export * from "@prismshadow/penguin-library-auth/service";

/** The auth assembly: binds the service's ports (the kernel does not inject @Use on a hand-built instance). */
@Module({ name: "AuthService" })
export class AuthServiceProvider {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  /** Process-scoped auth values; the RUNTIME holds it so a printed link survives a push. */
  @Use() private readonly state!: AuthState;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly hasher!: PasswordHasher;
  @Provide() service!: AuthService;
  @Provide() auth!: Auth;
  /** The service's verification face (library/auth), what the HTTP core gates with. */
  @Provide() verifier!: AuthVerifier;

  setup({ contributions }: ClassCtx) {
    this.service = Object.assign(new AuthService(), {
      users: this.users,
      authSessions: this.authSessions,
      state: this.state,
      config: this.config,
      clock: this.clock,
      hasher: this.hasher,
      // The first-admin steps contributed across the tree (AuthService.firstAdminHooks),
      // in contribution order; the Project domain's initial-project provisioning is one.
      firstAdminHooks: (contributions.firstAdminHooks ?? []).map(
        (c) => c.code as FirstAdminCreatedHook,
      ),
    });
    this.auth = this.service;
    this.verifier = this.service;
    // The service's own setup: clears the auth sessions expired while the server was down.
    this.service.setup();
  }
}
