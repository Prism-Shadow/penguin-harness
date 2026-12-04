/**
 * Language persistence moved to the settings domain package
 * (@prismshadow/penguin-library-setting/cli/lang-config): the shell startup-file writer is
 * domain vocabulary the server's CLI drives. This file re-exports the moved shapes so the
 * CLI's own import paths (the star export here, the config command) keep working; the
 * `Language` type stays the CLI i18n's own, so the star exports keep a single meaning for it.
 */
export {
  applyLanguageToRc,
  restartShell,
  resolveShellRc,
  upsertBlock,
} from "@prismshadow/penguin-library-setting/cli/lang-config";
export type { ShellKind, ShellRc } from "@prismshadow/penguin-library-setting/cli/lang-config";
