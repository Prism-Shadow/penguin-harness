/** Project membership and agent index tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import { AddColumn, CreateTable, type DbSchema } from "@prismshadow/penguin-library-db";

export const PROJECTS_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS projects (
  project_id    TEXT PRIMARY KEY,            -- directory name doubles as id; display name lives in project_config.toml
  owner_user_id TEXT NOT NULL REFERENCES users(user_id),
  created_at    TEXT NOT NULL
);`),
  new AddColumn("ALTER TABLE projects ADD COLUMN initial_name TEXT;"),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS agents (
  project_id TEXT NOT NULL,
  agent_id   TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, agent_id)
);`),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "project.schema" }],
  },
})
export class ProjectsSchema {
  @Bind("project.schema") readonly schema: DbSchema = PROJECTS_SCHEMA;
}
