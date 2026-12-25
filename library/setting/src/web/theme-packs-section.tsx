/**
 * Settings → Appearance → More → Theme packs: every theme pack this server offers, the
 * built-in ones first, one kit Item each (its colours in the current mode, its name, its version
 * and what it builds on), with Export on every row and Remove on an imported pack's. An admin has
 * Import in a card of its own under them, and both cards take a dropped pack.
 *
 * An admin imports per server, and every account picks from what is installed. So importing and
 * removing are an admin's: a member sees the rows, exports any of them, and reads a line saying
 * who imports. A built-in pack exports like any other, which is how a new pack starts (export
 * Frost, rename it, change a few values, import it), but it is never removed. Remove asks first;
 * importing an id that is already installed asks whether to replace it. Every press commits at
 * once, so there is nothing to save.
 *
 * The rows come from this browser's copy of the server's list while the page reads it again
 * (lib/account-sync/theme-packs.ts), so they never blank out, reorder or flicker while it loads.
 */
import { useId, useLayoutEffect, useState, type ReactNode } from "react";
import type { ThemeInvalidDetails, ThemePackDto } from "@prismshadow/penguin-library-setting/types";
import {
  Badge,
  Button,
  FileUpload,
  FileUploadTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { DownloadIcon, Trash2Icon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  downloadArchive,
  acceptThemePacks,
  useThemePacks,
  S,
  toastApiError,
  useAuth,
  useLocale,
  useTheme,
  themeEntries,
  themeName,
  type ThemeEntry,
} from "@prismshadow/penguin-web/internal";
import { ConfirmDialog, IconAction, SettingsCard, SettingsRow } from "./settings-kit";
import { UploadIcon } from "kubai-icons-react/line";

/** The server's own cap on an uploaded pack (PRFC-0026): a bigger file is refused before it goes. */
const MAX_PACK_BYTES = 16 * 1024 * 1024;

/** A badge whose meaning is behind a hover hint: what the short word stands for. */
function HintBadge({
  hint,
  variant = "outline",
  children,
}: {
  hint: string;
  variant?: "outline" | "warning";
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Badge variant={variant} tabIndex={0} />}>{children}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

/** The installed list with `pack` in it: in place of the copy it replaces, else last. */
function withPack(list: readonly ThemePackDto[], pack: ThemePackDto): ThemePackDto[] {
  return list.some((p) => p.id === pack.id)
    ? list.map((p) => (p.id === pack.id ? pack : p))
    : [...list, pack];
}

/** Where a refusal points: the entry, and its line and column when the validator gave them. */
function refusalPlace(details: Partial<ThemeInvalidDetails>): string {
  return [details.file, details.line, details.line !== undefined ? details.column : undefined]
    .filter((part) => part !== undefined && part !== "")
    .join(":");
}

/**
 * A pack's colours in the mode on screen, as the row's tile: two lines of its ink and a mark of
 * its accent on its page. Decoration beside its name.
 */
function PackTile({ entry, inDark }: { entry: ThemeEntry; inDark: boolean }) {
  const { canvas, ink, accent } = inDark ? entry.swatches.dark : entry.swatches.light;
  return (
    // ui-allow hand-frame: the pack's own page colour, which may be that of the card
    <ItemMedia
      aria-hidden
      variant="icon"
      className="flex-col items-start gap-1 border px-1.5"
      style={{ backgroundColor: canvas }}
    >
      {/* ui-allow hand-box: a line in the pack's own ink */}
      <span className="h-0.5 w-full rounded-full" style={{ backgroundColor: ink }} />
      {/* ui-allow hand-box: a line in the pack's own ink */}
      <span className="h-0.5 w-3/5 rounded-full" style={{ backgroundColor: ink }} />
      {/* ui-allow hand-box: a mark in the pack's own accent */}
      <span className="h-1.5 w-1/2 rounded-full" style={{ backgroundColor: accent }} />
    </ItemMedia>
  );
}

/** What a pack builds on, as the row's label says it and its hint explains it. */
function baseOf(entry: ThemeEntry): keyof typeof S.settings.themePacks.base {
  if (entry.id === entry.base) return "root";
  return entry.base;
}

/** An import that found its id installed: the file, kept to send again with `replace`. */
interface PendingReplace {
  file: Blob;
  /** The installed pack's name, or its id when this browser's list does not have it yet. */
  name: string;
}

export function ThemePacksSection() {
  const { user } = useAuth();
  const admin = user?.isAdmin === true;
  const { locale } = useLocale();
  const { dark } = useTheme();
  const installed = useThemePacks().value ?? [];
  const [importing, setImporting] = useState(false);
  /**
   * Why the last file was refused: said in the import row, where the next one is chosen. An object
   * of its own each time, so a second file refused for the same reason moves the page again.
   */
  const [refused, setRefused] = useState<{ why: string } | null>(null);
  const importRow = useId();
  // The row is the page's last, and a file dropped on the packs above it may find it out of sight.
  // The reason opens from no height, so the page moves once, when it has its own.
  useLayoutEffect(() => {
    if (refused === null) return;
    const reason = document.getElementById(`${importRow}-error`);
    if (!reason) return;
    let left = false;
    const opening = reason.getAnimations?.() ?? [];
    void Promise.allSettled(opening.map((motion) => motion.finished)).then(() => {
      if (!left) reason.scrollIntoView({ block: "nearest" });
    });
    return () => {
      left = true;
    };
  }, [refused, importRow]);
  const [replacing, setReplacing] = useState<PendingReplace | null>(null);
  const [removing, setRemoving] = useState<ThemeEntry | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const nameOf = (pack: ThemeEntry | ThemePackDto): string =>
    "builtin" in pack ? themeName(pack, locale) : pack.names[locale] || pack.names.en;

  const exportPack = async (entry: ThemeEntry) => {
    try {
      await downloadArchive(api.themePackExportUrl(entry.id), `${entry.id}-${entry.version}`);
    } catch (err) {
      toastApiError(err);
    }
  };

  const upload = async (file: Blob, replace: boolean) => {
    setImporting(true);
    setRefused(null);
    try {
      const { theme } = await api.importThemePack(file, replace);
      acceptThemePacks(withPack(installed, theme));
      toast.success(
        (replace ? S.settings.themePacks.replaced : S.settings.themePacks.imported)(nameOf(theme)),
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === "theme_exists" && !replace) {
        const id = err.details?.themeId ?? "";
        const pack = installed.find((p) => p.id === id);
        setReplacing({ file, name: pack !== undefined ? nameOf(pack) : id });
        return;
      }
      if (err instanceof ApiError && err.code === "theme_invalid" && err.details !== undefined) {
        setRefused({
          why: S.settings.themePacks.invalid(
            refusalPlace(err.details),
            err.details.reason ?? err.message,
          ),
        });
        return;
      }
      toastApiError(err);
    } finally {
      setImporting(false);
    }
  };

  const onPick = (files: File[]) => {
    const file = files[0];
    if (file === undefined) return;
    void upload(file, false);
  };

  const confirmReplace = () => {
    if (replacing === null) return;
    const { file } = replacing;
    setReplacing(null);
    void upload(file, true);
  };

  const confirmRemove = async () => {
    if (removing === null) return;
    setRemoveBusy(true);
    try {
      await api.deleteThemePack(removing.id);
      acceptThemePacks(installed.filter((p) => p.id !== removing.id));
      toast.success(S.settings.themePacks.removed(nameOf(removing)));
    } catch (err) {
      toastApiError(err);
    } finally {
      setRemoveBusy(false);
      setRemoving(null);
    }
  };

  const T = S.settings.themePacks;
  const rows = themeEntries(installed).map((entry) => {
    const name = nameOf(entry);
    const base = baseOf(entry);
    return (
      <Item key={entry.id} size="sm">
        <PackTile entry={entry} inDark={dark} />
        <ItemContent>
          <ItemTitle className="flex-wrap font-normal">
            <span
              data-pack-id={entry.id}
              className={cn("min-w-0 wrap-anywhere", !entry.loadable && "text-muted-foreground")}
            >
              {name}
            </span>
            <Badge variant="secondary">{T.versionLabel(entry.version)}</Badge>
            <HintBadge hint={T.baseHint[base]}>{T.base[base]}</HintBadge>
            {!entry.loadable && (
              <HintBadge hint={T.newerApiHint} variant="warning">
                {T.newerApi}
              </HintBadge>
            )}
          </ItemTitle>
        </ItemContent>
        <ItemActions>
          <IconAction label={T.exportLabel(name)} onClick={() => void exportPack(entry)}>
            <DownloadIcon />
          </IconAction>
          {admin && !entry.builtin && (
            <IconAction label={T.removeLabel(name)} onClick={() => setRemoving(entry)}>
              <Trash2Icon />
            </IconAction>
          )}
        </ItemActions>
      </Item>
    );
  });
  // Every account picks from these; only an admin imports or removes one, for the whole server.
  const card = (
    <SettingsCard
      anchor="theme-packs"
      title={T.title}
      description={S.settingsPage.scopeServer}
      footnote={admin ? undefined : T.adminOnly}
    >
      {rows}
    </SettingsCard>
  );
  return (
    <>
      {admin ? (
        // Both cards are the drop target; the Import row browses. It has its own card: its icon is a
        // line drawing, and the packs above wear their pictures.
        <FileUpload
          value={[]}
          accept=".zip"
          maxSize={MAX_PACK_BYTES}
          disabled={importing}
          aria-label={T.importTitle}
          onValueChange={onPick}
          onFileReject={(_file, reason) =>
            setRefused({ why: reason === "size" ? T.tooLarge : T.importHint })
          }
          className="flex flex-col gap-3"
        >
          {card}
          <SettingsCard>
            <SettingsRow
              rowId={importRow}
              icon={UploadIcon}
              label={T.importTitle}
              description={T.importHint}
              error={refused?.why}
            >
              <FileUploadTrigger render={<Button size="sm" variant="outline" />}>
                {importing && <Spinner />}
                {importing ? T.importing : T.importPick}
              </FileUploadTrigger>
            </SettingsRow>
          </SettingsCard>
        </FileUpload>
      ) : (
        card
      )}
      <ConfirmDialog
        open={replacing !== null}
        title={replacing !== null ? T.replaceTitle(replacing.name) : ""}
        tone="default"
        onClose={() => setReplacing(null)}
        onConfirm={confirmReplace}
        confirmLabel={T.replace}
        cancelLabel={S.common.cancel}
      >
        {replacing !== null ? T.replaceBody(replacing.name) : ""}
      </ConfirmDialog>
      <ConfirmDialog
        open={removing !== null}
        title={removing !== null ? T.removeTitle(nameOf(removing)) : ""}
        busy={removeBusy}
        onClose={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
        confirmLabel={T.remove}
        cancelLabel={S.common.cancel}
      >
        {removing !== null ? T.removeBody(nameOf(removing)) : ""}
      </ConfirmDialog>
    </>
  );
}
