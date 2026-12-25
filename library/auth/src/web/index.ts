/**
 * The auth domain's web half (`./web`), which the Web App compiles in at build time: the admin
 * users section the settings dialog mounts on its "users" page. The app's own surfaces reach
 * this half only through the names exported here; the half consumes the app through the app's
 * internals face (`@prismshadow/penguin-web/internal`).
 */
export { AdminUsersSection } from "./admin-users-page";
