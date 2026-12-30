/**
 * Assembly for the auth domain library (@prismshadow/penguin-library-auth): binds the library's
 * structural ports to server capabilities and hosts the `Authenticator.factors` slot.
 */
import { Bind, Module, Provide, Use, wire } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { AuthState, Clock, Config } from "../hmr/capabilities.js";
import type { Auth, AuthSessions, Authenticator } from "@prismshadow/penguin-library-auth";
import { AuthenticatorService } from "@prismshadow/penguin-library-auth/authenticator";
import type { AuthFactor, AuthFactorHost } from "@prismshadow/penguin-library-auth/authenticator";
import { PasswordFactor } from "@prismshadow/penguin-library-auth/factors/password";
import type { Users } from "@prismshadow/penguin-library-principal";
import type { PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import {
  AuthService,
  InitialProjectProvisioner,
  PasswordThrottle,
} from "@prismshadow/penguin-library-auth/service";

export * from "@prismshadow/penguin-library-auth/service";

/**
 * Contributes the built-in `"password"` factor through the normal `Authenticator.factors` slot
 * so the kernel statically detects any plugin colliding with `"password"` before boot.
 */
@Module({
  contributes: {
    "Authenticator.factors": [{ id: "password" }],
  },
})
export class PasswordFactorProvider {
  @Use() private readonly users!: Users;
  @Use() private readonly hasher!: PasswordHasher;
  @Use() private readonly clock!: Clock;
  @Provide() throttle!: PasswordThrottle;
  @Bind("password") factor!: AuthFactor;

  setup() {
    const built = wire(PasswordFactor, {
      users: this.users,
      hasher: this.hasher,
      clock: this.clock,
    });
    this.throttle = built;
    this.factor = built;
  }
}

@Module({ name: "Authenticator" })
export class AuthServiceProvider {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  /** Process-scoped auth values; the RUNTIME holds it so a printed link survives a push. */
  @Use() private readonly state!: AuthState;
  @Use() private readonly provisioner!: InitialProjectProvisioner;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly hasher!: PasswordHasher;
  @Use() private readonly passwordThrottle!: PasswordThrottle;
  @Provide() authenticator!: Authenticator;
  @Provide() factorHost!: AuthFactorHost;
  @Provide() service!: Auth;

  setup(ctx: ClassCtx) {
    const authenticator = wire(AuthenticatorService, {
      authSessions: this.authSessions,
      users: this.users,
      state: this.state,
      config: this.config,
      clock: this.clock,
    });
    authenticator.setup(ctx);
    this.authenticator = authenticator;
    this.factorHost = {};

    const service = wire(AuthService, {
      authenticator,
      passwordThrottle: this.passwordThrottle,
      users: this.users,
      authSessions: this.authSessions,
      state: this.state,
      provisioner: this.provisioner,
      config: this.config,
      clock: this.clock,
      hasher: this.hasher,
    });
    service.setup();
    this.service = service;
  }
}
