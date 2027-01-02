/**
 * Shared real `:memory:` SQLite `ProjectsRepo` builder for observability tests.
 * `library/observability` already depends on `@prismshadow/penguin-library-project` and
 * `@prismshadow/penguin-library-db`; `auth`, `principal`, and `scope` are transitive L1
 * foundation dependencies below `project` (zero cycle) reached by relative path so
 * `package.json` and `pnpm-lock.yaml` stay untouched.
 */
import type { DatabaseSync } from "node:sqlite";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { DbSchema } from "@prismshadow/penguin-library-db";
import { PROJECTS_SCHEMA } from "@prismshadow/penguin-library-project";
import { ProjectsRepo } from "@prismshadow/penguin-library-project/repos/projects";
import { AUTH_SCHEMA } from "../../../auth/src/schema.js";
import { UsersRepo } from "../../../principal/src/index.js";
import { makeTestUserRow } from "../../../principal/test/testing.js";
import { SCOPE_SCHEMA } from "../../../scope/src/schema.js";
import { ScopeNodesRepo } from "../../../scope/src/scope-nodes-repo.js";

const DEFAULT_OWNER = "owner";
const DEFAULT_CREATED_AT = "2026-01-01T00:00:00Z";

export const PROJECTS_TEST_SCHEMAS: DbSchema[] = [AUTH_SCHEMA, PROJECTS_SCHEMA, SCOPE_SCHEMA];

/**
 * Wires a real `ProjectsRepo` (with `ScopeNodesRepo` and a seeded owner user) over `db`
 * with foreign keys intact, and inserts each requested `projectId`.
 */
export function createTestProjectsRepo(
  db: DatabaseSync,
  projectIds: readonly string[],
  ownerUserId = DEFAULT_OWNER,
): ProjectsRepo {
  const scopeNodes = wire(ScopeNodesRepo, { db });
  scopeNodes.setup();
  wire(UsersRepo, { db }).insert(
    makeTestUserRow(ownerUserId, { passwordHash: "x", createdAt: DEFAULT_CREATED_AT }),
  );
  const projects = wire(ProjectsRepo, { db, scopeNodes });
  for (const projectId of projectIds) {
    projects.insert({ projectId, ownerUserId, createdAt: DEFAULT_CREATED_AT });
  }
  return projects;
}
