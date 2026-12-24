/**
 * What a process needs before it needs the SDK: the listen defaults and the restart code
 * (`DEFAULT_SERVER_PORT`, `DEFAULT_DEV_SERVER_PORT`, `SERVER_RESTART_EXIT_CODE`), the Node floor
 * (`NODE_FLOOR`, `meetsNodeFloor`, `nodeFloorRefusal`), the data root and its reserved ids
 * (`resolveRoot`, `DEFAULT_PROJECT_ID`, `DEFAULT_AGENT_ID`) and the running build's identity
 * (`buildInfo`).
 *
 * Kept free of SDK, AMSP, MMSP, model, and upper-layer imports, so the server binds and every
 * `penguin` command starts without the full `@prismshadow/penguin-core` barrel, which costs a
 * process some hundred milliseconds and over 100 MB.
 */
export { buildInfo } from "./internal/build-info.js";
export { DEFAULT_DEV_SERVER_PORT, DEFAULT_SERVER_PORT } from "./internal/ports.js";
export { SERVER_RESTART_EXIT_CODE } from "./internal/server-lifecycle.js";
export { NODE_FLOOR, meetsNodeFloor, nodeFloorRefusal } from "./node-floor.js";
export { DEFAULT_AGENT_ID, DEFAULT_PROJECT_ID, resolveRoot } from "./state/paths.js";
