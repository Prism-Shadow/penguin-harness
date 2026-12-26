/**
 * Assembly for the auth domain library (@prismshadow/penguin-library-auth): binds the library's
 * structural ports to server capabilities and hosts the `Authenticator.factors` slot.
 */
import { Module, Provide, Use, wire } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { AuthState, Clock, Config } from "../hmr/capabilities.js";
import type {
  Auth,
  AuthFactorHost,
  AuthSessions,
  Authenticator,
  Users,
} from "@prismshadow/penguin-library-auth";
import { AuthenticatorService } from "@prismshadow/penguin-library-auth/authenticator";
import { PasswordFactor } from "@prismshadow/penguin-library-auth/factors/password";
import type { PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { AuthService, InitialProjectProvisioner } from "@prismshadow/penguin-library-auth/service";

export * from "@prismshadow/penguin-library-auth/service";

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
  @Provide() authenticator!: Authenticator;
  @Provide() factorHost!: AuthFactorHost;
  @Provide() service!: Auth;

  setup(ctx: ClassCtx) {
    const passwordFactor = wire(PasswordFactor, {
      users: this.users,
      hasher: this.hasher,
      clock: this.clock,
    });
    const authenticator = wire(AuthenticatorService, {
      authSessions: this.authSessions,
      users: this.users,
      state: this.state,
      config: this.config,
      clock: this.clock,
    });
    authenticator.registerFactor(passwordFactor);
    authenticator.setup(ctx);
    this.authenticator = authenticator;
    this.factorHost = {};

    this.service = Object.assign(new AuthService(), {
      authenticator,
      passwordThrottle: passwordFactor,
      users: this.users,
      authSessions: this.authSessions,
      state: this.state,
      provisioner: this.provisioner,
      config: this.config,
      clock: this.clock,
      hasher: this.hasher,
    });
    (this.service as AuthService).setup();
  }
}
