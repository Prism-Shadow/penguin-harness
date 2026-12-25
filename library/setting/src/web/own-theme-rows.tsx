/**
 * Themes of the reader's own on the Appearance page: the last picture of the theme's choices, which
 * leads to the editor (own-theme-page.tsx) or brings one in from a file, and the row with what can
 * be done with the one that shows. Such a file is values and names (web, lib/own-theme.ts): what is
 * not one of them is left out and named.
 */
import { memo, useState } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FileUpload,
  PictureChoiceAdd,
  PictureChoiceMedia,
  useFileUpload,
} from "@prismshadow/penguin-kit";
import { toastError, toastSuccess } from "@prismshadow/penguin-ui";
import { INITIAL_THEME_ID } from "@prismshadow/penguin-kit/themes";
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
import { PaletteIcon, UploadIcon } from "kubai-icons-react/line";
import type { LookSetters } from "./lib/appearance-look";
import { copyNameFor, newThemeId, wearOwnTheme } from "./lib/own-theme-names";
import { ConfirmDialog, IconAction, SettingsRow } from "./settings-kit";

export const CUSTOMIZE_PAGE = "customize";
const NO_FILES: File[] = [];

/** The name as a file's, without the signs a file system refuses. */
const fileName = (name: string): string =>
  `${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "theme"}.json`;

/**
 * The last picture of the theme's choices: the ways to a theme of one's own. A theme file can also
 * be dropped on it.
 */
export const OwnThemeTile = memo(function OwnThemeTile({
  themes,
  own,
  offered,
  set,
  onRefused,
  className,
}: {
  themes: readonly OwnTheme[];
  /** The one that shows. */
  own: OwnTheme | null;
  offered: readonly ThemeEntry[];
  set: LookSetters;
  /** Why the last file was not taken, for the line under the pictures; null once one is tried. */
  onRefused: (why: string | null) => void;
  /** The picture's size. */
  className: string;
}) {
  const words = S.settings.customize;
  const navigate = useNavigate();

  async function bring(file: File) {
    onRefused(null);
    if (themes.length >= OWN_THEMES_MAX) return onRefused(words.full(OWN_THEMES_MAX));
    const read = importOwnTheme(await file.text().catch(() => ""));
    if (read === null) return onRefused(words.importFailed);
    const { theme } = read;
    // A theme that is not here can't be started from: the first one stands in, and it is said.
    const known = offered.some(({ id }) => id === theme.base);
    const ignored = known ? read.ignored : ["base", ...read.ignored];
    const names = themes.map(({ name }) => name);
    const name = names.includes(theme.name)
      ? copyNameFor(theme.name, names, words.copyName)
      : theme.name;
    const base = known ? theme.base : INITIAL_THEME_ID;
    if (!wearToo(set, themes, own, { ...theme, id: newThemeId(), name, base })) {
      return onRefused(words.saveFailed);
    }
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
    <FileUpload
      accept=".json"
      maxSize={OWN_THEME_FILE_MAX}
      value={NO_FILES}
      onValueChange={(files) => {
        if (files[0] !== undefined) void bring(files[0]);
      }}
      onFileReject={() => onRefused(words.importFailed)}
      data-settings-anchor="customize"
      className="scroll-mt-6"
    >
      <DropdownMenu>
        <DropdownMenuTrigger render={<PictureChoiceAdd />}>
          <PictureChoiceMedia className={className} />
          {words.tile}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-auto">
          <DropdownMenuItem
            onClick={() =>
              void navigate(settingsPath({ category: "appearance", sub: [CUSTOMIZE_PAGE] }))
            }
          >
            <PaletteIcon />
            {words.start}
          </DropdownMenuItem>
          <ImportItem />
        </DropdownMenuContent>
      </DropdownMenu>
    </FileUpload>
  );
});

function ImportItem() {
  const { open } = useFileUpload();
  return (
    <DropdownMenuItem onClick={open}>
      <UploadIcon />
      {S.settings.customize.importTheme}
    </DropdownMenuItem>
  );
}

/** Adds a theme and shows it; false when the browser has no room for it. */
const wearToo = (
  set: LookSetters,
  themes: readonly OwnTheme[],
  own: OwnTheme | null,
  theme: OwnTheme,
): boolean =>
  wearOwnTheme(set, { ownThemes: themes, ownTheme: own?.id ?? null }, [...themes, theme], theme);

/** What can be done with the theme of the reader's own that shows; no row while none does. */
export const OwnThemeRow = memo(function OwnThemeRow({
  themes,
  own,
  base,
  look,
  set,
}: {
  themes: readonly OwnTheme[];
  /** The one that shows. */
  own: OwnTheme | null;
  /** The theme it starts from, or would start from. */
  base: ThemeEntry;
  /** What that one paints; null until it is known. */
  look: BaseLook | null;
  set: LookSetters;
}) {
  const words = S.settings.customize;
  const navigate = useNavigate();
  const { locale } = useLocale();
  const [removing, setRemoving] = useState(false);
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

  function copy(theme: OwnTheme) {
    if (full) return toastError(words.full(OWN_THEMES_MAX));
    const name = copyNameFor(theme.name, names, words.copyName);
    if (!wearToo(set, themes, own, { ...theme, id: newThemeId(), name }))
      toastError(words.saveFailed);
  }

  function save(theme: OwnTheme) {
    const file = new Blob([exportOwnTheme(theme)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    anchorSave(url, fileName(theme.name));
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <>
      {own !== null && (
        <SettingsRow
          icon={PaletteIcon}
          label={own.name}
          description={words.row(changesOf(own), themeName(base, locale))}
          error={
            look !== null &&
            hidden.length > 0 && (
              <>
                {hidden.map((mode) => {
                  const { text, on } = checkColors(own, mode, look[mode]);
                  return (
                    <span key={mode}>
                      {words.notShown(mode, text, on, themeName(base, locale))}{" "}
                    </span>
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
            <IconAction label={words.copy} onClick={() => copy(own)}>
              <CopyIcon />
            </IconAction>
            <IconAction label={words.exportTheme} onClick={() => save(own)}>
              <DownloadIcon />
            </IconAction>
            <IconAction label={words.remove} onClick={() => setRemoving(true)}>
              <Trash2Icon />
            </IconAction>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void navigate(settingsPath({ category: "appearance", sub: [CUSTOMIZE_PAGE] }))
              }
            >
              {words.edit}
            </Button>
          </div>
        </SettingsRow>
      )}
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
