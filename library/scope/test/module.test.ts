import { describe, expect, it } from "vitest";
import { ScopeModule } from "../src/module.js";
import type { Contributed, ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { ScopeProvider } from "../src/provider.js";
import type { ScopeLifecycleParticipant } from "../src/lifecycle.js";

const ctxOf = (slots: Record<string, Contributed[]>): ClassCtx =>
  ({ contributions: slots }) as unknown as ClassCtx;

const providerDouble = (kind: string): ScopeProvider => ({
  kind,
  parse: () => null,
  resolve: async () => null,
  authorize: async () => false,
});

const participantDouble = (): ScopeLifecycleParticipant => ({});

describe("ScopeModule.setup", () => {
  it("builds the registry from the providers slot and the lifecycle from the lifecycle slot", () => {
    const module = new ScopeModule();
    module.setup(
      ctxOf({
        providers: [
          {
            id: "project.scope-provider",
            from: "ProjectsModule",
            data: { kind: "project" },
            code: providerDouble("project"),
          },
          {
            id: "org.scope-provider",
            from: "CompanyModule",
            data: { kind: "org" },
            code: providerDouble("org"),
          },
        ],
        lifecycle: [
          {
            id: "project.sessions",
            from: "SessionModule",
            data: { label: "sessions" },
            code: participantDouble(),
          },
        ],
      }),
    );
    expect(module.registry.providers().map((entry) => entry.id)).toEqual([
      "project.scope-provider",
      "org.scope-provider",
    ]);
    expect(module.registry.providerOf("org")?.kind).toBe("org");
    expect(module.lifecycle.participants()).toEqual([
      { id: "project.sessions", label: "sessions" },
    ]);
  });

  it("boots with empty contributions", () => {
    const module = new ScopeModule();
    module.setup(ctxOf({}));
    expect(module.registry.providers()).toEqual([]);
    expect(module.lifecycle.participants()).toEqual([]);
  });

  it("refuses a contribution whose data kind and provider kind disagree", () => {
    const module = new ScopeModule();
    expect(() =>
      module.setup(
        ctxOf({
          providers: [
            {
              id: "project.scope-provider",
              from: "m",
              data: { kind: "project" },
              code: providerDouble("org"),
            },
          ],
        }),
      ),
    ).toThrow(/declares the kind 'project' but its provider carries 'org'/);
  });

  it("refuses a contribution without a string kind or label", () => {
    const module = new ScopeModule();
    expect(() =>
      module.setup(
        ctxOf({
          providers: [{ id: "x", from: "m", data: {}, code: providerDouble("project") }],
        }),
      ),
    ).toThrow(/must carry a string 'kind'/);
    expect(() =>
      module.setup(
        ctxOf({
          lifecycle: [{ id: "x", from: "m", data: {}, code: participantDouble() }],
        }),
      ),
    ).toThrow(/must carry a string 'label'/);
  });
});
