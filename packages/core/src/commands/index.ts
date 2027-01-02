/**
 * `@prismshadow/penguin-core/commands` — symmetric command registry and contracts shared across
 * browser, server, desktop host, and harness runtimes (PRFC-0017).
 */
export { CommandRegistry } from "./registry.js";
export {
  COMMAND_DECLINED,
  CommandError,
  isCommandOutcome,
  normalizeCommandOutcome,
  outcomeFromError,
} from "./types.js";
export type {
  CommandAuth,
  CommandBus,
  CommandCode,
  CommandContext,
  CommandData,
  CommandDeclined,
  CommandDescriptor,
  CommandHandler,
  CommandNotice,
  CommandOrigin,
  CommandOutcome,
  CommandRegistration,
  CommandSurface,
  RemoteCommandProvider,
} from "./types.js";
