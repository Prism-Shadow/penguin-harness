/**
 * Under the theme pictures: the way into the editor (own-theme-page.tsx), what can be done with
 * the theme of the reader's own that shows, and the way to bring one in from a file. Such a file
 * is values and names (web, lib/own-theme.ts): what is not one of them is left out and named.
 */
import { memo, useState } from "react";
import { useNavigate } from "react-router";
import { Button, FileUpload, FileUploadTrigger } from "@prismshadow/penguin-kit";
import { INITIAL_THEME_ID, toastError, toastSuccess } from "@prismshadow/penguin-ui";
import {
  OWN_THEMES_MAX,
  OWN_THEME_FILE_MAX,
  S,
  anchorSave,
  changesOf,
  checkColors,
  exportOwnTheme,
  importOwnTheme,
  settingsPath,
  themeName,
  unreadableIn,
  useLocale,
  withReadableText,
  type BaseLook,
  type OwnTheme,
  type ThemeEntry,
} from "@prismshadow/penguin-web/internal";
import { CopyIcon, DownloadIcon, Trash2Icon } from "lucide-react";
import { ImportIcon, PaletteIcon } from "kubai-icons-react/line";
import type { LookSetters } from "./lib/appearance-look";
import { copyNameFor, newThemeId, wearOwnTheme } from "./lib/own-theme-names";
import { ConfirmDialog, IconAction, SettingsRow } from "./settings-kit";

export const CUSTOMIZE_PAGE = "customize";
const NO_FILES: File[] = [];

/** The name as a file's, without the signs a file system refuses. */
const fileName = (name: string): string =>
  `${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "theme"}.json`;

export const OwnThemeRows = memo(function OwnThemeRows({
  themes,
  own,
  base,
  look,
  offered,
  set,
}: {
  themes: readonly OwnTheme[];
  /** The one that shows. */
  own: OwnTheme | null;
  /** The theme it starts from, or would start from. */
  base: ThemeEntry;
  /** What that one paints; null until it is known. */
  look: BaseLook | null;
  offered: readonly ThemeEntry[];
  set: LookSetters;
}) {
  const words = S.settings.customize;
  const navigate = useNavigate();
  const { locale } = useLocale();
  const [removing, setRemoving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const names = themes.map(({ name }) => name);
  const full = themes.length >= OWN_THEMES_MAX;

  // Such a theme comes from a file, or its base has changed since: it can't be saved here.
  const hidden = own === null || look === null ? [] : unreadableIn(own, look);

  function mend(theme: OwnTheme, base: BaseLook) {
    const mended = hidden.reduce((now, mode) => withReadableText(now, mode, base[mode]), theme);
    try {
      set.ownThemes(themes.map((known) => (known.id === mended.id ? mended : known)));
    } catch {
      toastError(words.saveFailed);
    }
  }

  /** Adds it and shows it; false when the browser has no room for it. */
  function add(theme: OwnTheme): boolean {
    return wearOwnTheme(
      set,
      { ownThemes: themes, ownTheme: own?.id ?? null },
      [...themes, theme],
      theme,
    );
  }

  function copy(theme: OwnTheme) {
    if (full) return toastError(words.full(OWN_THEMES_MAX));
    const name = copyNameFor(theme.name, names, words.copyName);
    if (!add({ ...theme, id: newThemeId(), name })) toastError(words.saveFailed);
  }

  function save(theme: OwnTheme) {
    const file = new Blob([exportOwnTheme(theme)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    anchorSave(url, fileName(theme.name));
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function bring(file: File) {
    setRefused(null);
    const read = importOwnTheme(await file.text().catch(() => ""));
    if (read === null) return setRefused(words.importFailed);
    const { theme } = read;
    // A theme that is not here can't be started from: the first one stands in, and it is said.
    const known = offered.some(({ id }) => id === theme.base);
    const ignored = known ? read.ignored : ["base", ...read.ignored];
    const name = names.includes(theme.name)
      ? copyNameFor(theme.name, names, words.copyName)
      : theme.name;
    const base = known ? theme.base : INITIAL_THEME_ID;
    if (!add({ ...theme, id: newThemeId(), name, base })) return setRefused(words.saveFailed);
    // The words come from the file: a few, and short.
    const some = ignored.slice(0, 5).map((key) => key.slice(0, 40));
    toastSuccess(
      some.length === 0
        ? words.imported(name)
        : words.importedPartly(
            name,
            ignored.length,
            some.join(", ") + (ignored.length > 5 ? "…" : ""),
          ),
    );
  }

  return (
    <>
      <SettingsRow
        icon={PaletteIcon}
        anchor="customize"
        label={own?.name ?? words.title}
        description={
          own === null ? words.startInfo : words.row(changesOf(own), themeName(base, locale))
        }
        error={
          own !== null &&
          look !== null &&
          hidden.length > 0 && (
            <>
              {hidden.map((mode) => {
                const { text, on } = checkColors(own, mode, look[mode]);
                return (
                  <span key={mode}>{words.notShown(mode, text, on, themeName(base, locale))} </span>
                );
              })}
              <Button
                variant="link"
                size="xs"
                className="h-auto p-0 align-baseline"
                onClick={() => mend(own, look)}
              >
                {words.adjust}
              </Button>
            </>
          )
        }
      >
        <div className="flex items-center gap-1">
          {own !== null && (
            <>
              <IconAction label={words.copy} onClick={() => copy(own)}>
                <CopyIcon />
              </IconAction>
              <IconAction label={words.exportTheme} onClick={() => save(own)}>
                <DownloadIcon />
              </IconAction>
              <IconAction label={words.remove} onClick={() => setRemoving(true)}>
                <Trash2Icon />
              </IconAction>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void navigate(settingsPath({ category: "appearance", sub: [CUSTOMIZE_PAGE] }))
            }
          >
            {own === null ? words.start : words.edit}
          </Button>
        </div>
      </SettingsRow>
      <SettingsRow
        icon={ImportIcon}
        label={words.importTheme}
        labelId="import-own-theme"
        description={full ? words.full(OWN_THEMES_MAX) : words.importInfo}
        error={refused ?? undefined}
      >
        <FileUpload
          accept=".json"
          maxSize={OWN_THEME_FILE_MAX}
          disabled={full}
          value={NO_FILES}
          onValueChange={(files) => {
            if (files[0] !== undefined) void bring(files[0]);
          }}
          onFileReject={() => setRefused(words.importFailed)}
        >
          <FileUploadTrigger
            render={<Button size="sm" variant="outline" aria-labelledby="import-own-theme" />}
          >
            {S.settings.themePacks.importPick}
          </FileUploadTrigger>
        </FileUpload>
      </SettingsRow>
      <ConfirmDialog
        open={removing}
        title={own === null ? "" : words.removeTitle(own.name)}
        onClose={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          set.ownTheme(null);
          set.ownThemes(themes.filter(({ id }) => id !== own?.id));
        }}
        confirmLabel={words.remove}
        cancelLabel={S.common.cancel}
      >
        {words.removeInfo(themeName(base, locale))}
      </ConfirmDialog>
    </>
  );
});
