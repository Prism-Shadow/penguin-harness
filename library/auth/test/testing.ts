/**
 * Test enricher for `@prismshadow/penguin-library-auth`.
 *
 * Contributes the auth schema and account data modules, and replaces `ScryptHasher`
 * with a low-cost scrypt derivation when `opts.passwordHashCost` is requested.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { PrincipalTestModule } from "../../principal/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { hashPassword, ScryptHasher } from "../src/password.js";
import { AccountDataModule } from "../src/plugin.js";
import { AuthSchema } from "../src/schema.js";

/**
 * scrypt work factor for test apps: the lowest legal one. Nearly every case seeds an admin,
 * provisions users and logs them in, and at production strength those derivations cost more
 * than everything else the suite does combined. The stored format, the recorded parameters
 * and the verification path are unchanged -- only the derivation is cheap -- and the
 * production strength itself is asserted in password.test.ts, which uses the default.
 */
export const TEST_PASSWORD_HASH_COST = 2;

export interface AuthTestOptions {
  /** Test double: the password work factor (scrypt at full strength is seconds per hash). */
  passwordHashCost?: number | boolean;
}

@Module()
export class AuthTestModule {
  @Bind("default") readonly default: TestEnricher<AuthTestOptions> = {
    domain: "library/auth",
    modules: [AuthSchema, AccountDataModule],
    deps: [DbTestModule, SysTestModule, CliTestModule, PrincipalTestModule],
    edgeReplacements: (opts) => {
      if (opts.passwordHashCost === undefined || opts.passwordHashCost === false) return [];
      const cost = opts.passwordHashCost === true ? TEST_PASSWORD_HASH_COST : opts.passwordHashCost;
      return [[ScryptHasher, { hash: (password: string) => hashPassword(password, cost) }]];
    },
  };
}
