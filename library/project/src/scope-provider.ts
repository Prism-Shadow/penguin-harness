/** Registers the `project` scope dimension into ScopeModule.providers using ProjectPaths. */
import { projectDir, projectRunDir } from "@prismshadow/penguin-core";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type {
  ScopeContainer,
  ScopeLayout,
  ScopeProvider,
} from "@prismshadow/penguin-library-scope";
import type { ProjectPaths } from "./ports.js";

export const PROJECT_SCOPE_KIND = "project";

export class ProjectScopeProvider implements ScopeProvider {
  readonly kind = PROJECT_SCOPE_KIND;

  constructor(private readonly root: string) {}

  resolveLayout(container: ScopeContainer): ScopeLayout | null {
    if (container.kind !== PROJECT_SCOPE_KIND) return null;
    return {
      dir: projectDir(this.root, container.id),
      runDir: projectRunDir(this.root, container.id),
    };
  }
}

@Component({
  contributes: {
    "ScopeModule.providers": [{ id: "project.scope-provider", kind: "project" }],
  },
})
export class ProjectScopeProviderBinding {
  @Use() private readonly paths!: ProjectPaths;
  @Bind("project.scope-provider") provider!: ScopeProvider;

  setup() {
    this.provider = new ProjectScopeProvider(this.paths.root);
  }
}
