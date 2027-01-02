/**
 * `pek test` unit tests for the two-layer `@Module` Test Main and lift chain.
 *
 * - Given `@Module()` test modules with `@Bind("default")` and `@Bind("web")` enrichers,
 *   when `composeLiftChain` runs, then only enrichers matching the requested env are collected.
 * - Given domains with acyclic and cyclic dependency edges, when `sortDomainsTopologically` runs,
 *   then upstream dependencies precede downstream ones, SCC ties sort lexically, and host
 *   packages come last deterministically.
 * - Given edge replacements from multiple enrichers, when `collectEdgeReplacements` runs,
 *   then replacements merge in topological order so downstream/host overrides land last.
 * - Given a `lazyTempRoot`, when a test never calls `get()`, then no directory is created on
 *   disk; when `get()` is called, then `remove()` cleans it up.
 */
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import {
  collectEdgeReplacements,
  composeLiftChain,
  lazyTempRoot,
  sortDomainsTopologically,
  type TestEnricher,
} from "../src/index.js";

class FakeDbEdge {}
class FakeAuthEdge {}
class FakeServerEdge {}

@Module()
class DbTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/db",
    edgeReplacements: () => [[FakeDbEdge, { kind: "memory" }]],
  };
}

@Module()
class AuthTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/auth",
    deps: [DbTestModule],
    edgeReplacements: () => [[FakeAuthEdge, { cost: 2 }]],
  };
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/auth",
  };
}

@Module({ children: [DbTestModule, AuthTestModule] })
class HostTestMain {
  @Bind("default") readonly default: TestEnricher = {
    domain: "packages/server",
    deps: [AuthTestModule],
    edgeReplacements: () => [[FakeServerEdge, { offline: true }]],
  };
}

describe("lift chain composition", () => {
  it("collects enrichers for the requested env in deterministic topological order", async () => {
    const serverChain = await composeLiftChain([HostTestMain], "default", {
      repoRoot: process.cwd(),
    });
    expect(serverChain.enrichers.map((e) => e.domain)).toEqual([
      "library/db",
      "library/auth",
      "packages/server",
    ]);

    const webChain = await composeLiftChain([HostTestMain], "web", {
      repoRoot: process.cwd(),
    });
    expect(webChain.enrichers.map((e) => e.domain)).toEqual(["library/auth"]);
  });

  it("merges edge replacements bottom-up with host overrides last", async () => {
    const chain = await composeLiftChain([HostTestMain], "default", {
      repoRoot: process.cwd(),
    });
    const replacements = collectEdgeReplacements(chain, {});
    expect(replacements.map(([cls]) => cls)).toEqual([FakeDbEdge, FakeAuthEdge, FakeServerEdge]);

    // Later enricher replacing the same class must win and leave a single entry.
    const override = { kind: "override" };
    @Module({ children: [DbTestModule] })
    class OverrideHost {
      @Bind("default") readonly default: TestEnricher = {
        domain: "packages/server",
        deps: [DbTestModule],
        edgeReplacements: () => [[FakeDbEdge, override]],
      };
    }
    const overrideChain = await composeLiftChain([OverrideHost], "default", {
      repoRoot: process.cwd(),
    });
    expect(collectEdgeReplacements(overrideChain, {})).toEqual([[FakeDbEdge, override]]);
  });

  it("condenses dependency cycles deterministically and keeps host packages last", () => {
    const ordered = sortDomainsTopologically(
      ["packages/server", "library/session", "library/auth", "library/trace", "library/db"],
      {
        deps: new Map([
          ["library/db", new Set()],
          ["library/auth", new Set(["library/db", "library/session"])],
          ["library/session", new Set(["library/db", "library/auth"])],
          ["library/trace", new Set(["library/session"])],
          ["packages/server", new Set(["library/trace", "library/auth"])],
        ]),
      },
    );
    expect(ordered).toEqual([
      "library/db",
      "library/auth",
      "library/session",
      "library/trace",
      "packages/server",
    ]);
  });

  it("lazyTempRoot avoids filesystem allocation until requested and removes created dirs", async () => {
    const untouched = lazyTempRoot();
    expect(untouched.created).toBe(false);
    await untouched.remove();
    expect(untouched.created).toBe(false);

    const used = lazyTempRoot({ prefix: "penguin-testing-unit-" });
    const dir = await used.get();
    expect(used.created).toBe(true);
    expect(existsSync(dir)).toBe(true);
    await used.remove();
    expect(existsSync(dir)).toBe(false);
  });

  it("isolates deps per env and keeps multiple bindings on one module distinct", async () => {
    const seen: string[] = [];
    @Module()
    class DefaultOnlyDep {
      @Bind("default") readonly default: TestEnricher = { domain: "library/dep-default" };
      @Bind("web") readonly web: TestEnricher = { domain: "library/dep-default" };
    }
    @Module()
    class DualBinding {
      @Bind("default") readonly default: TestEnricher = {
        domain: "library/dual",
        deps: [DefaultOnlyDep],
      };
      @Bind("web") readonly web: TestEnricher = { domain: "library/dual" };
      @Bind("web") readonly webExtra: TestEnricher = {
        domain: "library/dual-extra",
        setup: () => {
          seen.push("extra");
        },
      };
    }
    const webChain = await composeLiftChain([DualBinding], "web", { repoRoot: process.cwd() });
    expect(webChain.enrichers.map((e) => e.domain)).toEqual(["library/dual", "library/dual-extra"]);
    expect(seen).toEqual([]);
  });
});
