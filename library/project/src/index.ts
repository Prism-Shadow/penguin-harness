/**
 * The projects domain as a library package: the Projects, Members, AgentIndex, Access,
 * ProjectLifecycle, ProjectConfigStore and ProjectEvents mechanisms with their DTOs, and
 * the repos that store the tables. One package, no server dependencies - the repos take
 * the Db capability from @prismshadow/penguin-library-db, the principal vocabulary from
 * @prismshadow/penguin-library-principal, and the model plumbing vocabulary from
 * @prismshadow/penguin-library-model.
 *
 * Subpaths:
 * - `.` - the mechanism contracts and the DTOs they name.
 * - `./project` - the contracts module on its own.
 * - `./repos` (and per-file) - the storing components.
 * - `./ports` - the ports the Project service takes: paths, preinstall plugins, app seeds.
 * - `./access` - the Access mechanism component.
 * - `./config-fault` - the refusal that names a config file which is not TOML.
 * - `./events` - the ProjectEvents component, publishing over a ProjectChannels port.
 * - `./project-service` - the Project service and the ProjectRuns vocabulary.
 * - `./model-requests` - the project model request vocabulary and its component.
 * - `./default-model-client` - loads the default model's client once the server answers.
 * - `./project-config-service` - the ProjectConfigStore component (read, write, test, TOML seed).
 * - `./project-config-migrations` / `./project-config-seed` - config migrations and seeding.
 * - `./connect-default-offer`, `./protocol-detect`, `./vision-detect` - the connect/protocol/vision helpers.
 */
export * from "./project.js";
export { PROJECTS_SCHEMA, ProjectsSchema } from "./schema.js";
export { default } from "./plugin.js";
