/**
 * Minimal Node-only runtime environment defaults shared by the CLI and server pre-bind
 * entries (`DEFAULT_SERVER_PORT`, `DEFAULT_DEV_SERVER_PORT`, `SERVER_RESTART_EXIT_CODE`,
 * `NODE_FLOOR`, `meetsNodeFloor`, `nodeFloorRefusal`, and `resolveRoot`).
 *
 * Kept free of SDK, AMSP, MMSP, model, and upper-layer imports so host startup can
 * validate the Node floor and resolve listen defaults without pulling the full
 * `@prismshadow/penguin-core` barrel.
 */
export { DEFAULT_DEV_SERVER_PORT, DEFAULT_SERVER_PORT } from "./internal/ports.js";
export {
  SERVER_RESTART_EXIT_CODE,
  superviseServer,
  supervisorDecision,
} from "./internal/server-lifecycle.js";
export { NODE_FLOOR, meetsNodeFloor, nodeFloorRefusal } from "./node-floor.js";
export { resolveRoot } from "./state/paths.js";
