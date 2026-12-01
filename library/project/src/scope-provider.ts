/**
 * The Project dimension of scope addressing (PRFC-0029): the first ScopeProvider, registering
 * the `project` kind upward into the ScopeModule's providers slot. It bridges the mechanisms
 * this package already owns — `Projects` for existence, `Access` for the owner/member check —
 * so scopes that descend through a Project authorize exactly as the `/api/projects/:id/...`
 * routes have always authorized, and every existing route and test keeps working untouched.
 *
 * The provider class takes the two mechanisms as plain constructor arguments, so a test can
 * build it over in-memory doubles (library/scope's integration test does); the binding
 * component below is what hands it the tree's implementations.
 *
 * Finer grants (route-level capability trees, PRFC-0026) arrive with that RFC; until then the
 * provider grants a capability to any actor who can access the Project at all.
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type {
  ResolvedContainer,
  ScopeContainer,
  ScopeDimensionAuthorizeRequest,
  ScopeProvider,
  ScopeResolutionContext,
} from "@prismshadow/penguin-library-scope/provider";
import type { ScopeLayout } from "@prismshadow/penguin-library-scope/layout";
import type { Scope } from "@prismshadow/penguin-library-scope/scope";
import type { Access, Projects } from "./project.js";
import type { ProjectLayoutPort } from "./ports.js";

/** The dimension kind this provider owns. */
export const PROJECT_SCOPE_KIND = "project";

/**
 * The project id rule, as `library/agent`'s ids vocabulary states it: lowercase letters,
 * digits and underscores, with the hyphen reserved as the `<username>-<suffix>` join.
 */
const PROJECT_ID_PATTERN = /^[a-z0-9_]+(?:-[a-z0-9_]+)*$/;
/** Upper bound on a project id's total length (ids double as directory names). */
const PROJECT_ID_MAX_LENGTH = 64;

/**
 * The `project` dimension: parse by the id rule, resolve through `Projects`, authorize
 * through `Access`, lay out through the Project folder port (the server's data layout
 * satisfies it structurally).
 */
export class ProjectScopeProvider implements ScopeProvider {
  readonly kind = PROJECT_SCOPE_KIND;

  constructor(
    private readonly deps: {
      projects: Pick<Projects, "findById">;
      access: Pick<Access, "canAccess">;
      layout?: Pick<ProjectLayoutPort, "projectDir">;
    },
  ) {}

  parse(segment: string): ScopeContainer | null {
    if (segment.length > PROJECT_ID_MAX_LENGTH || !PROJECT_ID_PATTERN.test(segment)) return null;
    return { kind: PROJECT_SCOPE_KIND, id: segment };
  }

  async resolve(
    container: ScopeContainer,
    _ctx: ScopeResolutionContext,
  ): Promise<ResolvedContainer | null> {
    const row = this.deps.projects.findById(container.id);
    return row === null ? null : { kind: PROJECT_SCOPE_KIND, id: row.projectId };
  }

  async authorize(req: ScopeDimensionAuthorizeRequest): Promise<boolean> {
    if (req.actorId === undefined) return false;
    return this.deps.access.canAccess(req.actorId, req.container.id);
  }

  async resolveLayout(scope: Scope, _ctx: ScopeResolutionContext): Promise<ScopeLayout | null> {
    const container = scope.containers.find((entry) => entry.kind === PROJECT_SCOPE_KIND);
    if (container === undefined || this.deps.layout === undefined) return null;
    return { dir: this.deps.layout.projectDir(container.id) };
  }
}

/**
 * The registration: contributes the `project` dimension to the ScopeModule's providers slot
 * (data `{ kind: "project" }`, the provider bound as the code half). A child of the server's
 * projects group, so `Projects`, `Access` and the data layout are its visible siblings.
 */
@Component({
  contributes: {
    "ScopeModule.providers": [{ id: "project.scope-provider", kind: "project" }],
  },
})
export class ProjectScopeProviderBinding {
  @Use() private readonly projects!: Projects;
  @Use() private readonly access!: Access;
  @Use() private readonly layout!: ProjectLayoutPort;
  @Bind("project.scope-provider") provider!: ScopeProvider;

  setup() {
    this.provider = new ProjectScopeProvider({
      projects: this.projects,
      access: this.access,
      layout: this.layout,
    });
  }
}
