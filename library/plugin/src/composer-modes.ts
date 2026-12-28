/**
 * What the library's conversation modes (`PluginCard.composerMode`) say of each other: which do not
 * go together, and where one keeps the state of its work. The server goes by it when a Session's
 * modes change, and the library listing carries it to the clients, so that all give one answer.
 */
import type { LibraryPlugin } from "@prismshadow/penguin-core/plugin-host";

export interface ComposerModeRule {
  title: string;
  /** The modes it does not go with, whichever of the two declares it. */
  excludes: ReadonlySet<string>;
  /** The card's `composerStateFile`. */
  stateFile?: string;
}

/** The rule of every mode in `plugins`, by plugin name. */
export function composerModeRules(
  plugins: readonly LibraryPlugin[],
): ReadonlyMap<string, ComposerModeRule> {
  const modes = plugins.filter((plugin) => plugin.composerMode === true);
  const names = (mode: LibraryPlugin, other: LibraryPlugin) =>
    mode.composerExcludes?.includes(other.name) === true;
  return new Map(
    modes.map((mode) => [
      mode.name,
      {
        title: mode.composerTitle ?? mode.title ?? mode.name,
        excludes: new Set(
          modes
            .filter((other) => other !== mode && (names(mode, other) || names(other, mode)))
            .map((other) => other.name),
        ),
        ...(mode.composerStateFile !== undefined ? { stateFile: mode.composerStateFile } : {}),
      },
    ]),
  );
}
