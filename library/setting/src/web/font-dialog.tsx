/**
 * Bringing a font of one's own for the Latin, the Chinese or the code text: a file added to the
 * account, or a font installed on this device, from the browser's list or by its name. One is
 * chosen in the list, seen in the line under it with what it would do to the text
 * (lib/font-check.ts), and then used. Nothing outside the dialog changes before that, but the
 * files: one added is kept, one deleted is gone.
 */
import {
  memo,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FileUpload,
  FileUploadTrigger,
  SearchInput,
  Spinner,
  cn,
} from "@prismshadow/penguin-kit";
import { ApiError, S, api, apiErrorText, formatBytes } from "@prismshadow/penguin-web/internal";
import type { StoredFont } from "@prismshadow/penguin-server/api";
import type { OwnFont, OwnFontKind, OwnFonts } from "@prismshadow/penguin-kit/boot";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { COMMON_HAN, checkFont, isInstalled, localSource, type FontCheck } from "./lib/font-check";
import {
  FONT_FILE_TYPES,
  canListInstalled,
  canUseInstalled,
  isFontName,
  keptFamilies,
  listInstalled,
  refusalOf,
  type FontSource,
} from "./lib/font-sources";
import { ConfirmDialog, IconAction, sentences } from "./settings-kit";

/** What a font of each kind is shown with in a row. */
export const FONT_SAMPLES: Readonly<Record<OwnFontKind, string>> = {
  latin: "Ag12",
  cjk: "永远",
  mono: "{ i1l }",
};

/** The device's fonts, once this page has read them. */
let onDevice: FontSource[] | null = null;

const keyOf = (font: Pick<OwnFont, "name" | "file">) => font.file ?? `name:${font.name}`;
const fileUrl = (id: string) => `/api/me/fonts/${id}`;
/** The family a kept file is drawn in, inside this dialog. */
const keptFace = (id: string) => `Penguin Kept ${id}`;

/** A font by its name, over the ones that draw what it lacks. */
const drawnIn = (...families: string[]) =>
  [...families.map((family) => `"${family}"`), "system-ui"].join(", ");

interface Row {
  key: string;
  font: FontSource;
  /** What it is drawn in. */
  family: string;
}

export function FontDialog({
  kind,
  themeFont,
  ownFonts,
  open,
  onOpenChangeComplete,
  onClose,
  onUse,
  onDeleted,
}: {
  kind: OwnFontKind;
  /** The family the theme writes this text in. */
  themeFont: string;
  ownFonts: OwnFonts;
  open: boolean;
  onOpenChangeComplete: (open: boolean) => void;
  onClose: () => void;
  onUse: (font: OwnFont) => void;
  /** Files of the account are gone: whatever used them goes back to the theme's font. */
  onDeleted: (files: readonly string[]) => void;
}) {
  const words = S.settings.ownFont;
  const id = useId();
  const chosen = ownFonts[kind];
  const byName = canUseInstalled();
  const [kept, setKept] = useState<readonly StoredFont[]>([]);
  const [installed, setInstalled] = useState(onDevice);
  const [listing, setListing] = useState<"denied" | "failed" | null>(null);
  const [query, setQuery] = useState("");
  const wanted = useDeferredValue(query).trim();
  const [choice, setPicked] = useState<FontSource | null>(
    chosen === undefined ? null : { ...chosen, label: chosen.name },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let gone = false;
    api.listUserFonts().then(
      ({ fonts }) => !gone && setKept(fonts),
      (reason: unknown) => !gone && setError(apiErrorText(reason)),
    );
    // Allowed before: the list is there without asking.
    if (onDevice === null && canListInstalled()) {
      navigator.permissions
        ?.query({ name: "local-fonts" as PermissionName })
        .then(({ state }) => (state === "granted" && !gone ? readInstalled() : undefined))
        .catch(() => undefined);
    }
    return () => {
      gone = true;
    };
  }, []);

  const families = useMemo(() => keptFamilies(kept), [kept]);
  useKeptFaces(families.map(({ source }) => source.file!));
  // A file in use that a newer one has replaced stands for its family.
  const picked =
    families.find(({ files }) => files.some(({ id }) => id === choice?.file))?.source ?? choice;

  const groups = useMemo(() => {
    const match = ({ label }: FontSource) => label.toLowerCase().includes(wanted.toLowerCase());
    const mine = families
      .map(({ source }) => source)
      .filter(match)
      .map((font): Row => ({ key: keyOf(font), font, family: keptFace(font.file!) }));
    // Before the list is read, the installed fonts already in use are known all the same.
    const used = Object.values(ownFonts)
      .filter((font) => font.file === undefined)
      .map((font): FontSource => ({ ...font, label: font.name }));
    const names = new Map((installed ?? used).map((font) => [keyOf(font), font]));
    const device = byName
      ? [...names.values()]
          .filter(match)
          .map((font): Row => ({ key: keyOf(font), font, family: font.label }))
      : [];
    const exact = [...mine, ...device].some(
      ({ font }) => font.label.toLowerCase() === wanted.toLowerCase(),
    );
    const typed: Row | null =
      byName && !exact && isFontName(wanted)
        ? { key: `name:${wanted}`, font: { label: wanted, name: wanted }, family: wanted }
        : null;
    return { mine, device, typed };
  }, [families, installed, ownFonts, wanted, byName]);
  const rows = useMemo(
    () => [...groups.mine, ...groups.device, ...(groups.typed ? [groups.typed] : [])],
    [groups],
  );
  const pickedKey = picked === null ? null : keyOf(picked);
  const at = rows.findIndex((row) => row.key === pickedKey);
  const typed = useRef({ text: "", at: 0 });

  const { check, slow, bold } = useCheck(kind, picked, themeFont);
  const size = families.find(({ source }) => source.file === picked?.file)?.size;

  async function readInstalled() {
    setListing(null);
    const fonts = await listInstalled();
    if (typeof fonts === "string") return setListing(fonts);
    onDevice = fonts;
    setInstalled(fonts);
  }

  async function add(files: readonly File[]) {
    setBusy(true);
    setError(null);
    const refused: string[] = [];
    let all = kept;
    let last: StoredFont | null = null;
    for (const file of files) {
      const refusal = await refusalOf(file).catch(() => "not-a-font" as const);
      if (refusal !== null) {
        refused.push(refusalText(refusal, file.name, byName));
        continue;
      }
      try {
        const { font } = await api.uploadUserFont(file, file.name);
        all = [...all.filter((known) => known.id !== font.id), font];
        last = font;
      } catch (reason) {
        refused.push(uploadFailure(reason, file.name, byName));
      }
    }
    setBusy(false);
    if (refused.length > 0) setError(sentences(...refused));
    if (last === null) return;
    const name = last.name;
    setKept(all);
    setQuery("");
    setPicked(keptFamilies(all).find(({ source }) => source.name === name)!.source);
    // On to what was added: Enter uses it.
    requestAnimationFrame(() => list.current?.focus({ preventScroll: true }));
  }

  async function remove() {
    const family = families.find(({ source }) => source.file === picked?.file);
    if (family === undefined) return;
    setBusy(true);
    setError(null);
    const gone: string[] = [];
    try {
      for (const { id: file } of family.files) {
        await api.deleteUserFont(file);
        gone.push(file);
      }
      setPicked(null);
    } catch (reason) {
      setError(apiErrorText(reason));
    } finally {
      setKept((before) => before.filter((font) => !gone.includes(font.id)));
      if (gone.length > 0) onDeleted(gone);
      setBusy(false);
      setDeleting(false);
    }
  }

  /** The next font whose name begins with what is being typed in the list. */
  function named(event: KeyboardEvent): Row | undefined {
    if (event.target instanceof HTMLInputElement) return undefined;
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return undefined;
    const last = typed.current;
    const text = event.timeStamp - last.at < 500 ? last.text + event.key : event.key;
    if (text.trim() === "") return undefined;
    typed.current = { text, at: event.timeStamp };
    // One letter goes on to the next name, more of them may still mean the chosen one.
    const from = Math.max(0, at + (text.length > 1 ? 0 : 1));
    return [...rows.slice(from), ...rows.slice(0, from)].find(({ font }) =>
      font.label.toLowerCase().startsWith(text.toLowerCase()),
    );
  }

  const usable = !busy && picked !== null && check !== null && check !== undefined;
  function use() {
    if (!usable) return;
    const { label: _label, ...font } = picked;
    onUse({ ...font, ...(bold !== undefined ? { bold } : {}), scale: check.scale });
  }

  /** How many rows a page of the list holds. */
  function pageSize() {
    const row = list.current?.querySelector<HTMLElement>("[role=option]");
    const inner = list.current?.parentElement;
    const outer = inner?.parentElement;
    if (!row || !inner || !outer) return 1;
    const view = Math.min(inner.clientHeight, outer.clientHeight);
    return Math.max(1, Math.floor(view / row.offsetHeight) - 1);
  }

  function move(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      // Only a font that is seen: a search may have hidden the chosen one.
      if (at >= 0) use();
      return;
    }
    const last = rows.length - 1;
    const page = event.key === "PageDown" || event.key === "PageUp" ? pageSize() : 0;
    const steps: Record<string, number> = {
      ArrowDown: Math.min(last, at + 1),
      ArrowUp: at < 0 ? last : Math.max(0, at - 1),
      Home: 0,
      End: last,
      PageDown: Math.min(last, Math.max(0, at) + page),
      PageUp: Math.max(0, at - page),
    };
    const fromSearch = event.target instanceof HTMLInputElement;
    if (fromSearch && (event.key === "Home" || event.key === "End")) return;
    const to = steps[event.key] === undefined ? named(event) : rows[steps[event.key]!];
    if (to === undefined) return;
    event.preventDefault();
    setPicked(to.font);
  }

  // The chosen row stays in sight when a file joins the list or a message takes room from it.
  useEffect(() => {
    if (pickedKey === null) return;
    list.current
      ?.querySelector(`[data-key="${CSS.escape(pickedKey)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [pickedKey, kept, error]);

  const placeOf = (key: string) => rows.findIndex((row) => row.key === key);
  const group = (label: string, of: readonly Row[], headingId: string) =>
    of.length > 0 && (
      <div role="group" aria-labelledby={headingId}>
        <GroupLabel id={headingId}>{label}</GroupLabel>
        {of.map((row) => (
          <FontRow
            key={row.key}
            id={`${id}-${placeOf(row.key)}`}
            place={placeOf(row.key) + 1}
            of={rows.length}
            row={row}
            sample={FONT_SAMPLES[kind]}
            wanted={wanted}
            selected={row.key === pickedKey}
            onPick={setPicked}
          />
        ))}
      </div>
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && !busy && onClose()}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      {/* One height, so a longer list or note moves nothing. */}
      <DialogContent className="h-[min(40rem,calc(100dvh-2rem))] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{words.title[kind]}</DialogTitle>
        </DialogHeader>
        {/* Where a window is too low for it, all between the title and the buttons moves together.
            Without room for a line of the sample under the list, the list has no scroller of its
            own and the sample stands over it: under hundreds of fonts nobody would find it. */}
        <DialogBody className="flex flex-1 flex-col gap-4 [container-type:size]">
          <FileUpload
            className="shrink-0"
            value={[]}
            accept={FONT_FILE_TYPES}
            multiple
            disabled={busy}
            aria-label={words.add}
            onValueChange={(files) => files.length > 0 && void add(files)}
            onFileReject={(file) => setError(words.notAFont(file.name))}
          >
            <div className="flex flex-wrap gap-2">
              <SearchInput
                className="min-w-0 flex-1 basis-60"
                value={query}
                onValueChange={(next) => {
                  setQuery(next);
                  setError(null);
                }}
                onKeyDown={move}
                placeholder={byName ? words.searchOrName : words.search}
                aria-label={byName ? words.searchOrName : words.search}
                aria-controls={`${id}-list`}
              />
              <FileUploadTrigger
                render={
                  <Button
                    variant="outline"
                    focusableWhenDisabled
                    aria-describedby={`${id}-rights`}
                  />
                }
              >
                {busy ? <Spinner /> : <PlusIcon />}
                {busy ? words.adding : words.add}
              </FileUploadTrigger>
            </div>
            <p id={`${id}-rights`} className="pt-2 text-xs text-pretty text-muted-foreground">
              {words.rights}
            </p>
            {error !== null && (
              <p role="alert" className="pt-2 text-sm text-pretty text-destructive">
                {error}
              </p>
            )}
          </FileUpload>
          <DialogBody
            aria-label={S.settings.fonts}
            className="min-h-20 flex-1 [@container_((max-height:11rem)_or_((max-width:24rem)_and_(max-height:17rem)))]:order-1 [@container_((max-height:11rem)_or_((max-width:24rem)_and_(max-height:17rem)))]:flex-none [@container_((max-height:11rem)_or_((max-width:24rem)_and_(max-height:17rem)))]:overflow-visible"
          >
            <div
              ref={list}
              id={`${id}-list`}
              // ui-allow raw-control: hundreds of fonts, of which only those in sight are drawn.
              role="listbox"
              aria-label={words.title[kind]}
              tabIndex={rows.length > 0 ? 0 : -1}
              hidden={rows.length === 0}
              {...(at >= 0 ? { "aria-activedescendant": `${id}-${at}` } : {})}
              onKeyDown={move}
              className="group/list outline-none"
            >
              {group(words.kept, groups.mine, `${id}-kept`)}
              {group(words.installed, groups.device, `${id}-device`)}
              {groups.typed !== null && (
                <FontRow
                  id={`${id}-${rows.length - 1}`}
                  place={rows.length}
                  of={rows.length}
                  row={groups.typed}
                  name={words.byName(groups.typed.font.label)}
                  sample={FONT_SAMPLES[kind]}
                  wanted=""
                  selected={groups.typed.key === pickedKey}
                  onPick={setPicked}
                />
              )}
            </div>
            <p role="status" className="px-2.5 text-sm text-muted-foreground empty:hidden">
              {wanted !== "" && rows.length === 0 ? words.noMatch : ""}
            </p>
            {installed === null && wanted === "" && (
              <>
                {groups.device.length === 0 && <GroupLabel>{words.installed}</GroupLabel>}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-2.5 py-1.5">
                  <p className="min-w-0 flex-1 basis-48 text-sm text-pretty text-muted-foreground">
                    {!byName
                      ? words.useNone
                      : !canListInstalled()
                        ? words.listNone
                        : listing !== null
                          ? words.listDenied
                          : words.listInfo}
                  </p>
                  {canListInstalled() && (
                    <Button variant="outline" size="sm" onClick={() => void readInstalled()}>
                      {words.list}
                    </Button>
                  )}
                </div>
              </>
            )}
          </DialogBody>
          <Outcome
            kind={kind}
            font={picked}
            themeFont={themeFont}
            check={check}
            slow={slow}
            size={size}
            bold={bold}
            busy={busy}
            onDelete={() => setDeleting(true)}
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>
            {S.common.cancel}
          </DialogClose>
          <Button disabled={!usable} onClick={use}>
            {words.use}
          </Button>
        </DialogFooter>
        <ConfirmDialog
          open={deleting}
          title={words.removeTitle(picked?.label ?? "")}
          confirmLabel={words.removeDo}
          cancelLabel={S.common.cancel}
          busy={busy}
          onClose={() => setDeleting(false)}
          onConfirm={() => void remove()}
        >
          {words.removeInfo}
        </ConfirmDialog>
      </DialogContent>
    </Dialog>
  );
}

function GroupLabel({ id, children }: { id?: string; children: string }) {
  return (
    <div
      {...(id !== undefined ? { id } : {})}
      className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground"
    >
      {children}
    </div>
  );
}

const FontRow = memo(function FontRow({
  id,
  place,
  of,
  row,
  name,
  sample,
  wanted,
  selected,
  onPick,
}: {
  id: string;
  place: number;
  of: number;
  row: Row;
  name?: string;
  sample: string;
  /** The searched text, marked in the name. */
  wanted: string;
  selected: boolean;
  onPick: (font: FontSource) => void;
}) {
  const { label } = row.font;
  const from = wanted === "" ? -1 : label.toLowerCase().indexOf(wanted.toLowerCase());
  return (
    <div
      id={id}
      // ui-allow raw-control: a line of the listbox above.
      role="option"
      data-key={row.key}
      aria-selected={selected}
      aria-posinset={place}
      aria-setsize={of}
      onClick={() => onPick(row.font)}
      className={cn(
        // A row out of sight is not drawn, so its font is not read either.
        "flex h-10 cursor-default items-center justify-between gap-3 rounded-md px-2.5 text-sm select-none scroll-my-6 [contain-intrinsic-size:auto_2.5rem] [content-visibility:auto] hover:bg-muted/50",
        selected &&
          "bg-highlight font-medium hover:bg-highlight group-focus-visible/list:outline-2 group-focus-visible/list:-outline-offset-2 group-focus-visible/list:outline-ring",
      )}
    >
      <span className="min-w-0 truncate">
        {name ??
          (from < 0 ? (
            label
          ) : (
            <>
              {label.slice(0, from)}
              <mark className="rounded-xs bg-ring/15 font-medium text-foreground">
                {label.slice(from, from + wanted.length)}
              </mark>
              {label.slice(from + wanted.length)}
            </>
          ))}
      </span>
      <span
        aria-hidden
        className="shrink-0 text-lg leading-none font-normal whitespace-nowrap"
        style={{ fontFamily: drawnIn(row.family) }}
      >
        {sample}
      </span>
    </div>
  );
});

/** The chosen font in a line of its text, and what it would do. */
function Outcome({
  kind,
  font,
  themeFont,
  check,
  slow,
  size,
  bold,
  busy,
  onDelete,
}: {
  kind: OwnFontKind;
  font: FontSource | null;
  themeFont: string;
  check: FontCheck | null | undefined;
  slow: boolean;
  size: number | undefined;
  /** The bold cut found beside a font known by its name. */
  bold: string | undefined;
  busy: boolean;
  onDelete: () => void;
}) {
  const words = S.settings.ownFont;
  const family = font === null ? themeFont : SAMPLE_FACE;
  return (
    // One height, whatever it has to say.
    <DialogBody
      aria-label={font?.label ?? themeFont}
      className="flex h-36 shrink-0 flex-col gap-2 [@container_((max-height:11rem)_or_((max-width:24rem)_and_(max-height:17rem)))]:h-auto"
    >
      <div className="flex min-h-7 shrink-0 items-start justify-between gap-2">
        <p
          aria-hidden
          className="min-w-0 text-xl leading-snug break-words"
          style={{
            fontFamily: drawnIn(family, themeFont),
            zoom: check ? check.scale / 100 : 1,
          }}
        >
          {words.sample[kind]}
        </p>
        {/* A font of one's own is deleted here, beside what it looks like. */}
        {font?.file !== undefined && size !== undefined && (
          <IconAction label={words.remove(font.label)} disabled={busy} onClick={onDelete}>
            <Trash2Icon />
          </IconAction>
        )}
      </div>
      <div
        role="status"
        className="flex shrink-0 flex-col gap-1 text-xs text-pretty text-muted-foreground"
      >
        {font === null ? (
          <p>{words.pick}</p>
        ) : check === undefined ? (
          slow && <p>{words.checking}</p>
        ) : check === null ? (
          <p className="text-destructive">
            {font.file === undefined ? words.notInstalled(font.label) : words.notAFont(font.label)}
          </p>
        ) : (
          fontNotes(kind, bold === undefined ? font : { ...font, bold }, check, size).map(
            (note) => (
              <p key={note.text} className={cn(note.warn && "text-foreground")}>
                {note.text}
              </p>
            ),
          )
        )}
      </div>
    </DialogBody>
  );
}

/** What is worth knowing before a font is used, the weightiest first; `warn`: it costs something. */
export function fontNotes(
  kind: OwnFontKind,
  font: Pick<FontSource, "file" | "bold" | "variable">,
  check: FontCheck,
  size: number | undefined,
): Array<{ text: string; warn?: true }> {
  const { notes } = S.settings.ownFont;
  const all = [...COMMON_HAN].length;
  const wider = Math.round(check.wider * 100);
  const lines: Array<{ text: string; warn?: true } | false> = [
    kind === "mono" && !check.monospaced && { text: notes.notMono, warn: true },
    kind !== "cjk" && check.latinMissing && { text: notes.latinMissing, warn: true },
    kind === "cjk" && check.hanMissing === all && { text: notes.hanNone, warn: true },
    kind === "cjk" &&
      check.hanMissing > 0 &&
      check.hanMissing < all && { text: notes.hanSome(all, check.hanMissing), warn: true },
    kind === "latin" && wider > 12 && { text: notes.wider(wider), warn: true },
    kind === "latin" && wider >= 6 && wider <= 12 && { text: notes.wider(wider) },
    check.scale !== 100 && { text: notes.scale(check.scale) },
    font.bold === undefined && font.variable !== true && { text: notes.oneWeight },
    size !== undefined && { text: notes.size(formatBytes(size)) },
    font.file === undefined && { text: notes.nameOnly },
  ];
  return lines.filter((line) => line !== false);
}

const SAMPLE_FACE = "Penguin Sample";

/**
 * Measures the chosen font and holds it for the sample line; `undefined` until it is known. A font
 * known by its name only is asked for its bold cut too.
 */
function useCheck(kind: OwnFontKind, font: FontSource | null, themeFont: string) {
  const key = font === null ? null : keyOf(font);
  const named = font?.file === undefined && font?.bold === undefined ? font?.name : undefined;
  const source =
    font === null
      ? null
      : font.file === undefined
        ? localSource(font.name)
        : `url("${fileUrl(font.file)}")`;
  const [state, setState] = useState<{
    key: string | null;
    check?: FontCheck | null;
    bold?: string;
    slow?: true;
  }>({ key });
  useEffect(() => {
    if (source === null) return;
    let gone = false;
    const face = new FontFace(SAMPLE_FACE, source);
    document.fonts.add(face);
    const wait = setTimeout(() => setState({ key, slow: true }), 300);
    void Promise.all([
      checkFont(kind, source, themeFont),
      named !== undefined && isInstalled(`${named} Bold`),
    ]).then(([check, bold]) => {
      clearTimeout(wait);
      if (!gone) setState({ key, check, ...(bold ? { bold: `${named} Bold` } : {}) });
    });
    return () => {
      gone = true;
      clearTimeout(wait);
      document.fonts.delete(face);
    };
  }, [kind, key, source, named, themeFont]);
  const current = state.key === key ? state : undefined;
  return { check: current?.check, slow: current?.slow === true, bold: current?.bold };
}

/** Declares the kept files for the rows; each is fetched when its row is first drawn. */
function useKeptFaces(files: readonly string[]) {
  const all = files.join(" ");
  useEffect(() => {
    const faces = all
      .split(" ")
      .filter(Boolean)
      .map((id) => new FontFace(keptFace(id), `url("${fileUrl(id)}")`));
    for (const face of faces) document.fonts.add(face);
    return () => {
      for (const face of faces) document.fonts.delete(face);
    };
  }, [all]);
}

/** Why a file was not taken, and what to do instead where that can be done. */
function refusalText(
  why: "large" | "not-a-font" | "restricted",
  name: string,
  byName: boolean,
): string {
  const words = S.settings.ownFont;
  if (why === "large") return words.tooLarge(name);
  if (why === "not-a-font") return words.notAFont(name);
  return sentences(words.restricted(name), byName && words.restrictedInstead);
}

function uploadFailure(reason: unknown, name: string, byName: boolean): string {
  if (!(reason instanceof ApiError)) return apiErrorText(reason);
  if (reason.code === "font_restricted") return refusalText("restricted", name, byName);
  if (reason.status === 400) return refusalText("not-a-font", name, byName);
  // The file's own size was looked at before it was sent.
  if (reason.status === 413) return S.settings.ownFont.noRoom;
  return apiErrorText(reason);
}
