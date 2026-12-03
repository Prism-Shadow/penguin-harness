/**
 * The Project dimension of scope addressing (PRFC-0029): the first ScopeProvider, registering
 * the `project` kind upward into the ScopeModule's providers slot. It bridges the mechanism
 * this package already owns — `Projects` for existence — so scopes that descend through a
 * Project resolve exactly as the `/api/projects/:id/...` routes have always resolved, and
 * every existing route and test keeps working untouched.
 *
 * Authorization is deliberately not part of this provider: granting capabilities belongs to
 * the PRFC-0026 layer, and PRFC-0029's L1a scope contract carries addressing alone.
 *
 * The provider class takes its mechanisms as plain constructor arguments, so a test can
 * build it over an in-memory double (library/scope's integration test does); the binding
 * component below is what hands it the tree's implementation. The layout answers from the
 * repo's own path rule (core's `projectDir` over the data root this assembly holds) — the
 * scope address decides the folder, with no port back into the server's data layout.
 */
import { isValidId } from "@prismshadow/penguin-core/plugin";
import { projectDir, projectRunDir } from "@prismshadow/penguin-core";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type {
  ResolvedContainer,
  ScopeParentPrefix,
  ScopeProvider,
} from "@prismshadow/penguin-library-scope/provider";
import type { ScopeLayout } from "@prismshadow/penguin-library-scope/layout";
import type { ScopeContainer } from "@prismshadow/penguin-library-scope/scope";
import type { Projects } from "./project.js";
import type { ProjectPaths } from "./ports.js";

/** The dimension kind this provider owns. */
export const PROJECT_SCOPE_KIND = "project";

/**
 * The `project` dimension: parse by the repo's id rule (`isValidId`), resolve through
 * `Projects`, and lay out through the Project folder port (the server's data layout
 * satisfies it structurally).
 */
export class ProjectScopeProvider implements ScopeProvider {
  readonly kind = PROJECT_SCOPE_KIND;

  constructor(
    private readonly deps: {
      projects: Pick<Projects, "findById">;
      /** The data root, from the assembly that binds this provider. */
      root: string;
    },
  ) {}

  parse(segment: string): ScopeContainer | null {
    return isValidId(segment) ? { kind: PROJECT_SCOPE_KIND, id: segment } : null;
  }

  async resolve(
    container: ScopeContainer,
    _parentPrefix: ScopeParentPrefix,
  ): Promise<ResolvedContainer | null> {
    const row = this.deps.projects.findById(container.id);
    return row === null ? null : { kind: PROJECT_SCOPE_KIND, id: row.projectId };
  }

  async resolveLayout(
    container: ScopeContainer,
    _parentPrefix: ScopeParentPrefix,
  ): Promise<ScopeLayout | null> {
    if (container.kind !== PROJECT_SCOPE_KIND) return null;
    return {
      dir: projectDir(this.deps.root, container.id),
      runDir: projectRunDir(this.deps.root, container.id),
    };
  }
}

/**
 * The registration: contributes the `project` dimension to the ScopeModule's providers slot
 * (data `{ kind: "project" }`, the provider bound as the code half). A child of the server's
 * projects group, so `Projects` and the data root are its visible siblings.
 */
@Component({
  contributes: {
    "ScopeModule.providers": [{ id: "project.scope-provider", kind: "project" }],
  },
})
export class ProjectScopeProviderBinding {
  @Use() private readonly projects!: Projects;
  @Use() private readonly paths!: ProjectPaths;
  @Bind("project.scope-provider") provider!: ScopeProvider;

  setup() {
    this.provider = new ProjectScopeProvider({
      projects: this.projects,
      root: this.paths.root,
    });
  }
}
