/**
 * The user event stream's old address: the route and its EventsRoutes module moved to
 * library/platform/src/routes/events.ts (with the platform assembly), and this file only
 * re-exports them at the path app.ts, the runtime services and the tests have always
 * found.
 */
export * from "../../../../../library/platform/src/routes/events.js";
