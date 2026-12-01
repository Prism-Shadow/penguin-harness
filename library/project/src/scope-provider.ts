/**
 * The Project dimension of scope addressing (PRFC-0029): the first ScopeProvider, registering
 * the `project` kind upward into the ScopeModule's providers slot. It bridges the mechanisms
 * this package already owns — `Projects` for existence, `Access` for the owner/member check —
 * so scopes that descend through a Project address and authorize exactly as the
 * `/api/projects/:id/...` routes have always authorized, and every existing route and test
 * keeps working untouched.
 *
 * Membership and capability are two separate answers (PRFC-0029's coarse-vs-fine split):
 * `hasMembership` is the owner-or-member `canAccess` check — is this actor inside the
 * Project at all — while `authorize` grants only the capabilities this dimension actually
 * declares (the `project.*` vocabulary below), and denies everything else, including any
 * capability string some other domain invented. A Project member is not thereby granted
 * arbitrary capabilities on the scope.
 *
 * The provider class takes the two mechanisms as plain constructor arguments, so a test can
 * build it over in-memory doubles (library/scope's integration test does); the binding
 * component below is what hands it the tree's implementations.
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type {
  ResolvedContainer,
  ScopeDimensionAuthorizeRequest,
  ScopeParentPrefix,
  ScopeProvider,
  ScopeResolutionContext,
} from "@prismshadow/penguin-library-scope/provider";
import type { ScopeLayout } from "@prismshadow/penguin-library-scope/layout";
import type { ScopeContainer } from "@prismshadow/penguin-library-scope/scope";
import type { Access, Projects } from "./project.js";
import type { ProjectLayoutPort } from "./ports.js";

/** The dimension kind this provider owns. */
export const PROJECT_SCOPE_KIND = "project";

/**
 * The capabilities this dimension declares, in the route-level vocabulary (PRFC-0026)
 * scoped to the project dimension itself: read the Project, write into it, administer it.
 * `authorize` grants these to an actor who can access the Project and denies every other
 * capability name — one Project is one capability namespace.
 */
export const PROJECT_SCOPE_CAPABILITIES = [
  "project.read",
  "project.write",
  "project.admin",
] as const;

/** The id rule, as `library/agent`'s ids vocabulary states it: lowercase letters, digits and underscores, with the hyphen reserved as the `<username>-<suffix>` join. */
const PROJECT_ID_PATTERN = /^[a-z0-9_]+(?:-[a-z0-9_]+)*$/;
/** Upper bound on a project id's total length (ids double as directory names). */
const PROJECT_ID_MAX_LENGTH = 64;

/**
 * The `project` dimension: parse by the id rule, resolve through `Projects`, answer
 * membership through `Access`, authorize declared `project.*` capabilities through the same
 * owner/member check, and lay out through the Project folder port (the server's data layout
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
    _parentPrefix: ScopeParentPrefix,
    _ctx: ScopeResolutionContext,
  ): Promise<ResolvedContainer | null> {
    const row = this.deps.projects.findById(container.id);
    return row === null ? null : { kind: PROJECT_SCOPE_KIND, id: row.projectId };
  }

  /**
   * Whether the actor belongs inside the Project at all — the owner-or-member `canAccess`
   * check, the same rule the Project routes' access guard applies. No actor, no membership.
   */
  async hasMembership(container: ScopeContainer, ctx: ScopeResolutionContext): Promise<boolean> {
    if (ctx.actorId === undefined) return false;
    return this.deps.access.canAccess(ctx.actorId, container.id);
  }

  async authorize(req: ScopeDimensionAuthorizeRequest): Promise<boolean> {
    if (req.actorId === undefined) return false;
    // membership is coarse; a capability must be one this dimension declares to be granted at all
    if (!PROJECT_SCOPE_CAPABILITIES.includes(req.capability as never)) return false;
    if (req.capability === "project.admin") {
      const row = this.deps.projects.findById(req.container.id);
      return row !== null && row.ownerUserId === req.actorId;
    }
    return this.deps.access.canAccess(req.actorId, req.container.id);
  }

  async resolveLayout(
    container: ScopeContainer,
    _parentPrefix: ScopeParentPrefix,
    _ctx: ScopeResolutionContext,
  ): Promise<ScopeLayout | null> {
    if (container.kind !== PROJECT_SCOPE_KIND || this.deps.layout === undefined) return null;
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
