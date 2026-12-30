import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { ConsoleLog, Log } from "./log.js";

/** Process log module providing line-oriented logging behind `Log`. */
@Module({
  children: [ConsoleLog],
  exports: [Log],
})
export class LogModule {}

export default { modules: [LogModule] } satisfies Plugin;
