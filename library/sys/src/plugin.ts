import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { Clock, SystemClock } from "./clock.js";

/** System primitives module providing wall-clock time behind `Clock`. */
@Module({
  children: [SystemClock],
  exports: [Clock],
})
export class SysModule {}

export default { modules: [SysModule] } satisfies Plugin;
