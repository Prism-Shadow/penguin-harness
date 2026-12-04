/**
 * The admin user backend moved to the auth domain library
 * (@prismshadow/penguin-library-auth/admin-service, services+routes restack S14) — it speaks
 * the library's vocabulary, and the project-domain handles its `@Use` fields name resolve
 * through the server's own interface table as before. This file re-exports the moved shapes
 * for the server's own import paths; the platform tree imports the component from here.
 */
export { AdminService } from "@prismshadow/penguin-library-auth/admin-service";
