/**
 * The auth service moved to the auth domain library package
 * (@prismshadow/penguin-library-auth/service, services+routes restack S21) — it speaks the
 * library's vocabulary and structural ports. This file keeps the assembly: the Providers bind
 * the library services' ports to the server's capabilities, and re-export the moved shapes for
 * the server's own import paths.
 */
import { Module, Provide, Use, wire } from "@prismshadow/penguin-core/kernel";
import type { AuthState, Clock, Config } from "../hmr/capabilities.js";
import type {
  Auth,
  AuthSessions,
  Authenticator,
  FirstAdminCreatedHook,
  Users,
} from "@prismshadow/penguin-library-auth";
import { AuthenticatorService } from "@prismshadow/penguin-library-auth/authenticator";
import { LocalApiTokenVerifier } from "@prismshadow/penguin-library-auth/factors/local-api-token";
import { PasswordFactor } from "@prismshadow/penguin-library-auth/factors/password";
import type { PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { AuthService } from "@prismshadow/penguin-library-auth/service";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";

export * from "@prismshadow/penguin-library-auth/service";

/**
 * The authentication orchestrator assembly (`Authenticator` module node): hosts the
 * `Authenticator.factors`, `Authenticator.tokenVerifiers`, and `Authenticator.policies` slots
 * and wires the built-in password and local API token mechanisms.
 */
@Module({ name: "Authenticator" })
export class AuthenticatorProvider {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly state!: AuthState;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly hasher!: PasswordHasher;
  @Provide() authenticator!: Authenticator;

  setup(ctx: ClassCtx) {
    const authenticator = wire(AuthenticatorService, {
      authSessions: this.authSessions,
      users: this.users,
      config: this.config,
      clock: this.clock,
    });
    authenticator.registerFactor(
      wire(PasswordFactor, {
        users: this.users,
        hasher: this.hasher,
        clock: this.clock,
      }),
    );
    authenticator.registerTokenVerifier(
      wire(LocalApiTokenVerifier, {
        state: this.state,
        users: this.users,
        clock: this.clock,
      }),
    );
    authenticator.setup(ctx);
    this.authenticator = authenticator;
  }
}

/** The legacy Auth service assembly: binds AuthService's ports and first-admin hooks. */
@Module({ name: "AuthService" })
export class AuthServiceProvider {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly authenticator!: Authenticator;
  /** Process-scoped auth values; the RUNTIME holds it so a printed link survives a push. */
  @Use() private readonly state!: AuthState;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly hasher!: PasswordHasher;
  @Provide() service!: AuthService;
  @Provide() auth!: Auth;

  setup({ contributions }: ClassCtx) {
    this.service = Object.assign(new AuthService(), {
      users: this.users,
      authSessions: this.authSessions,
      authenticator: this.authenticator,
      state: this.state,
      config: this.config,
      clock: this.clock,
      hasher: this.hasher,
      firstAdminHooks: (contributions.firstAdminHooks ?? []).map(
        (c) => c.code as FirstAdminCreatedHook,
      ),
    });
    this.auth = this.service;
    this.service.setup();
  }
}
