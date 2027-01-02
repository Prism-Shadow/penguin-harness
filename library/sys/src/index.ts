/**
 * L1 system primitives package (`@prismshadow/penguin-library-sys`).
 *
 * Hosts the injectable wall-clock contract (`Clock`), its default system implementation
 * (`SystemClock`, `systemClock`), and the standalone module wrapper (`SysModule`).
 */
export { Clock, SystemClock, systemClock } from "./clock.js";
export { SysModule } from "./plugin.js";
export { default } from "./plugin.js";
