import { Component, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Auth, AuthSessions, Users } from "@prismshadow/penguin-library-auth";
import type { PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { AuthService } from "@prismshadow/penguin-library-auth/service";
import type { AuthState, Clock, Config } from "../hmr/capabilities.js";
import type { HttpPolicy } from "../http/policy.js";

/** Standalone L1 auth assembly: full AuthService without requiring the Projects domain. */
@Module({ name: "L1AuthService" })
export class L1AuthServiceProvider {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly state!: AuthState;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly hasher!: PasswordHasher;
  @Provide() service!: AuthService;
  @Provide() auth!: Auth;

  setup() {
    this.service = Object.assign(new AuthService(), {
      users: this.users,
      authSessions: this.authSessions,
      state: this.state,
      config: this.config,
      clock: this.clock,
      hasher: this.hasher,
    });
    this.auth = this.service;
    this.service.setup();
  }
}

@Component()
export class StandaloneHttpPolicy implements HttpPolicy {
  record(err: Error): void {
    console.error(err);
  }
  uploadLimit(): number | null {
    return null;
  }
}
