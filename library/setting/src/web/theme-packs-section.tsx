/**
 * Settings → Appearance, the theme-pack group: every theme pack this server offers, the built-in
 * ones first, one kit Item each — its colours in the current mode, its name, its id, its version
 * and what it builds on — with Export on every row and Remove on an imported pack's. The section's
 * title row carries Import (an admin's), and the whole list takes a dropped pack.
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
import { useState, type ReactNode } from "react";
import type { ThemeInvalidDetails, ThemePackDto } from "@prismshadow/penguin-library-setting/types";
import {
  Badge,
  Button,
  FileUpload,
  FileUploadTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Section,
  SectionAction,
  SectionDescription,
  SectionHeader,
  SectionTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { DownloadIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { toastError, toastSuccess } from "@prismshadow/penguin-ui";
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
import { ConfirmDialog, IconAction } from "./settings-kit";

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

/** A pack's three colours in the mode on screen: page, ink and accent. Decoration beside its name. */
function PackSwatches({ entry, inDark }: { entry: ThemeEntry; inDark: boolean }) {
  const swatch = inDark ? entry.swatches.dark : entry.swatches.light;
  return (
    <span aria-hidden className="flex shrink-0 items-center gap-1">
      {[swatch.canvas, swatch.ink, swatch.accent].map((color, i) => (
        <span key={i} className="size-3.5 rounded-full border" style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

/** What a pack builds on, as the row's label says it and its hint explains it. */
function baseOf(entry: ThemeEntry): keyof typeof S.settings.themePacks.base {
  if (entry.builtin && entry.base === "modern") return "root";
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
    try {
      const { theme } = await api.importThemePack(file, replace);
      acceptThemePacks(withPack(installed, theme));
      toastSuccess(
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
        toastError(
          S.settings.themePacks.invalid(
            refusalPlace(err.details),
            err.details.reason ?? err.message,
          ),
        );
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
      toastSuccess(S.settings.themePacks.removed(nameOf(removing)));
    } catch (err) {
      toastApiError(err);
    } finally {
      setRemoveBusy(false);
      setRemoving(null);
    }
  };

  const T = S.settings.themePacks;
  const header = (
    <SectionHeader>
      <SectionTitle render={<h3 />}>{T.title}</SectionTitle>
      <SectionDescription>{admin ? T.importHint : T.adminOnly}</SectionDescription>
      {admin && (
        <SectionAction>
          <FileUploadTrigger render={<Button size="sm" variant="outline" />}>
            {importing ? <Spinner /> : <UploadIcon />}
            {importing ? T.importing : T.importPick}
          </FileUploadTrigger>
        </SectionAction>
      )}
    </SectionHeader>
  );
  const rows = (
    <ItemGroup className="@container/pack-list mt-3">
      {themeEntries(installed).map((entry) => {
        const name = nameOf(entry);
        const base = baseOf(entry);
        return (
          <Item
            key={entry.id}
            size="sm"
            className="px-0 @max-xs/pack-list:grid @max-xs/pack-list:grid-cols-[minmax(0,1fr)_auto]"
          >
            <ItemMedia className="@max-xs/pack-list:justify-self-start">
              <PackSwatches entry={entry} inDark={dark} />
            </ItemMedia>
            <ItemContent className="@max-xs/pack-list:col-span-full @max-xs/pack-list:row-start-2">
              <ItemTitle className="flex-wrap font-normal">
                <span
                  data-pack-id={entry.id}
                  className={cn(
                    "min-w-0 wrap-anywhere",
                    !entry.loadable && "text-muted-foreground",
                  )}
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
              <ItemDescription className="break-all font-mono text-xs">{entry.id}</ItemDescription>
            </ItemContent>
            <ItemActions className="@max-xs/pack-list:col-start-2 @max-xs/pack-list:row-start-1">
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
      })}
    </ItemGroup>
  );
  return (
    <>
      <Section>
        {admin ? (
          // The whole group is the drop target; the title row's Import browses.
          <FileUpload
            value={[]}
            accept=".zip"
            maxSize={MAX_PACK_BYTES}
            disabled={importing}
            aria-label={T.importPick}
            onValueChange={onPick}
            onFileReject={(_file, reason) =>
              toastError(reason === "size" ? T.tooLarge : T.importHint)
            }
          >
            {header}
            {rows}
          </FileUpload>
        ) : (
          <>
            {header}
            {rows}
          </>
        )}
      </Section>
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
