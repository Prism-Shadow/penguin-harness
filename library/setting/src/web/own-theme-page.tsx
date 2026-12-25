/**
 * Settings → Appearance → Customize: a theme of the reader's own. It starts from the theme the
 * page wears and changes a few values of it: four colours in light and in dark, the fonts, the
 * corners and the spacing. The picture at the top follows the hand; the window takes a value on
 * when the hand lets go, in the mode being edited, since dressing all of it takes longer than a
 * frame. It goes back to what it wore when the reader leaves without saving. Every row that differs from the
 * base has its own way back.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  ColorPicker,
  ColorPickerContent,
  ColorPickerTrigger,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
  Segmented,
  SegmentedItem,
  Slider,
  cn,
} from "@prismshadow/penguin-kit";
import {
  confirmDiscard,
  toastError,
  toastSuccess,
  useUnsavedChanges,
} from "@prismshadow/penguin-ui";
import {
  OWN_FONT_KINDS,
  type OwnFont,
  type OwnFontKind,
  type OwnFonts,
} from "@prismshadow/penguin-kit/boot";
import {
  CONTRAST_WANTED,
  OWN_RADIUS_MAX,
  OWN_THEMES_MAX,
  OWN_THEME_COLORS,
  S,
  changesOf,
  checkColors,
  effectiveAccent,
  isOwnThemeName,
  onCommand,
  readBaseLook,
  readable,
  settingsPath,
  ownThemeValues,
  shownColors,
  themeName,
  themesWithoutFonts,
  unreadableIn,
  useLocale,
  useTheme,
  withReadableText,
  type ModeName,
  type OwnTheme,
  type OwnThemeColor,
  type OwnThemeSpacing,
} from "@prismshadow/penguin-web/internal";
import {
  BracesIcon,
  ContrastIcon,
  DropletIcon,
  SidebarIcon,
  RulerIcon,
  SquareIcon,
  TypeIcon,
  TypeSquareIcon,
} from "kubai-icons-react/line";
import { Undo2Icon } from "lucide-react";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { AppearancePreview } from "./appearance-preview";
import { FontDialog } from "./font-dialog";
import { useLetGo } from "./lib/let-go";
import { newThemeId, wearOwnTheme } from "./lib/own-theme-names";
import { IconAction, SettingsCard, SettingsRow, type RowIcon } from "./settings-kit";
import { SettingsActions } from "./settings-trail";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";

const NO_STAGE = { current: null };

const COLOR_ICONS: Readonly<Record<OwnThemeColor, RowIcon>> = {
  accent: DropletIcon,
  main: ContrastIcon,
  sidebar: SidebarIcon,
  text: TypeIcon,
};
const FONT_ICONS: Readonly<Record<OwnFontKind, RowIcon>> = {
  latin: TypeIcon,
  cjk: TypeSquareIcon,
  mono: BracesIcon,
};

/** Longer than the pause between two repeats of a held key. */
const REST_MS = 120;

/**
 * `value` as the window wears it: a single change at once; while a pointer is down or a key
 * repeats, once that is over.
 */
function useAtRest<T>(value: T): T {
  const [rested, setRested] = useState(value);
  const latest = useRef(value);
  const pressed = useRef(false);
  const changedAt = useRef(Number.NEGATIVE_INFINITY);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (latest.current === value) return;
    latest.current = value;
    const now = performance.now();
    const repeats = now - changedAt.current < REST_MS;
    changedAt.current = now;
    clearTimeout(timer.current);
    if (pressed.current) return;
    if (!repeats) return setRested(value);
    timer.current = setTimeout(() => setRested(latest.current), REST_MS);
  }, [value]);
  useEffect(() => {
    const down = () => void (pressed.current = true);
    const up = () => {
      pressed.current = false;
      clearTimeout(timer.current);
      // After the change that the same event may still bring.
      timer.current = setTimeout(() => setRested(latest.current));
    };
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    window.addEventListener("pointerdown", down, options);
    // Where another window takes the pointer, no `pointerup` comes. `blur` is not captured: an
    // element that loses the focus under a held pointer lets nothing go.
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
      window.addEventListener(name, up, options);
    window.addEventListener("blur", up, { signal: events.signal });
    return () => {
      events.abort();
      clearTimeout(timer.current);
    };
  }, []);
  return rested;
}

/** `theme` without one of its keys. */
function without<Key extends "radius" | "spacing" | "fonts">(theme: OwnTheme, key: Key): OwnTheme {
  const { [key]: _gone, ...rest } = theme;
  return rest as OwnTheme;
}

/** That a choice made for every theme shows in place of this one's, and the way back from it. */
function Covered({ text, onUncover }: { text: string; onUncover: () => void }) {
  return (
    <>
      {text}{" "}
      <Button variant="link" size="xs" className="h-auto p-0 align-baseline" onClick={onUncover}>
        {S.settings.customize.uncover}
      </Button>
    </>
  );
}

function Reset({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <IconAction label={S.settings.customize.reset(name)} onClick={onClick}>
      <Undo2Icon />
    </IconAction>
  );
}

/**
 * The corners' size. While the slider is held only this row and the preview follow it; letting go,
 * or an arrow key, sets it, and Esc lets go of it with nothing changed. The slider is never shorter
 * than is good to aim with: where the group is short, it takes a line of its own.
 */
function RadiusRow({
  value,
  themes,
  onHold,
  onDrop,
  onChange,
  onReset,
}: {
  value: number | undefined;
  /** The base theme's own size. */
  themes: number;
  onHold: (radius: number) => void;
  /** It was let go of with nothing changed. */
  onDrop: () => void;
  onChange: (radius: number) => void;
  onReset: () => void;
}) {
  const words = S.settings.customize;
  const [held, setHeld] = useState<number | null>(null);
  const group = useRef<HTMLDivElement>(null);
  const { dropped, holding } = useLetGo(() => {
    setHeld(null);
    onDrop();
  });
  const own = held ?? value;
  const radius = own ?? themes;
  const sizeOf = (next: number | readonly number[]) =>
    typeof next === "number" ? next : (next[0] ?? radius);
  return (
    <SettingsRow icon={SquareIcon} label={words.radius} labelId="customize-radius">
      <div
        ref={group}
        className="@container/corners flex w-80 max-w-full min-w-0 flex-wrap items-center gap-3 @max-md:w-full"
        {...holding}
      >
        {/* Its room is kept, so the slider stays as long when the first change brings it. */}
        <span className={cn("flex", value === undefined && "invisible")}>
          <Reset
            name={words.radius}
            onClick={() => {
              onReset();
              // The button goes with the change: the keyboard's place stays in the row.
              group.current?.querySelector<HTMLElement>("input[type=range]")?.focus();
            }}
          />
        </span>
        <Slider
          className="min-w-0 flex-1 @max-2xs/corners:order-first @max-2xs/corners:basis-full"
          min={0}
          max={OWN_RADIUS_MAX}
          step={1}
          value={[radius]}
          aria-label={words.radius}
          onValueChange={(next) => {
            if (dropped.current) return;
            setHeld(sizeOf(next));
            onHold(sizeOf(next));
          }}
          onValueCommitted={(next) => {
            if (dropped.current) return;
            setHeld(null);
            onChange(sizeOf(next));
          }}
        />
        {/* The corner itself, as round as the app draws it: the preview is out of view by here. */}
        {/* ui-allow hand-size: shows a radius in px, so its box is in px */}
        <span
          aria-hidden
          data-slot="corner-sample"
          className="ms-auto size-[28px] shrink-0 border-s-2 border-t-2 border-foreground/60 bg-foreground/5"
          style={{ borderStartStartRadius: `${radius / 16}rem` }}
        />
        <span className="w-12 shrink-0 text-end text-sm text-muted-foreground tabular-nums">
          {own === undefined ? words.asTheme : `${own} px`}
        </span>
      </div>
    </SettingsRow>
  );
}

export function OwnThemePage() {
  const theme = useTheme();
  const { appliedTheme, dark, ownTheme, ownThemes, editTheme } = theme;
  /**
   * "asked": the default look was called back over the theme being edited, and the page leaves
   * once nothing is lost by it. "back": it is to go on, as soon as the window has the base again.
   */
  const [ending, setEnding] = useState<"asked" | "back" | null>(null);
  const worn = useMemo(() => readBaseLook(document, appliedTheme.id), [appliedTheme]);
  // The page keeps to the base it started from, whatever the window wears meanwhile.
  const kept = useRef({ look: worn, theme: theme.theme, id: appliedTheme.id });
  if (ending === null) kept.current = { look: worn, theme: theme.theme, id: appliedTheme.id };
  const { look: baseLook, theme: baseTheme } = kept.current;
  const words = S.settings.customize;
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [start] = useState<OwnTheme>(
    () => ownTheme ?? { id: newThemeId(), name: "", base: theme.themeId, light: {}, dark: {} },
  );
  const [draft, setDraft] = useState(start);
  const [mode, setMode] = useState<ModeName>(dark ? "dark" : "light");
  const [naming, setNaming] = useState<true | null>(null);
  const [bringing, setBringing] = useState<OwnFontKind | null>(null);
  const [before, setBefore] = useState<OwnTheme | null>(null);

  const rested = useAtRest(draft);
  useEffect(() => {
    if (ending === null) editTheme(rested, mode, baseLook);
  }, [editTheme, rested, mode, baseLook, ending]);
  useEffect(() => () => editTheme(null), [editTheme]);
  const [saved, setSaved] = useState(false);
  const dirty = !saved && JSON.stringify(draft) !== JSON.stringify(start);
  useUnsavedChanges(dirty, { scope: SETTINGS_SCOPE });
  // A commit after the save: nothing is unsaved by then, so nothing asks.
  useEffect(() => {
    if (saved) void navigate(settingsPath({ category: "appearance" }));
  }, [saved, navigate]);

  useEffect(
    () =>
      onCommand("appearance.reset", () => {
        setNaming(null);
        setBringing(null);
        setEnding("asked");
        // The window's own answer to the command follows.
        return false;
      }),
    [],
  );
  const leave = useRef({ dirty, resume: () => {} });
  leave.current = {
    dirty,
    resume: () => {
      theme.setThemeId(start.base);
      if (ownThemes.some(({ id }) => id === start.id)) theme.setOwnTheme(start.id);
      setEnding("back");
    },
  };
  useEffect(() => {
    if (ending !== "asked") return;
    if (!leave.current.dirty) return setSaved(true);
    let gone = false;
    void confirmDiscard().then((discard) => {
      if (gone) return;
      if (discard) setSaved(true);
      else leave.current.resume();
    });
    return () => void (gone = true);
  }, [ending]);
  useEffect(() => {
    if (ending === "back" && appliedTheme.id === kept.current.id) setEnding(null);
  }, [ending, appliedTheme]);

  const base = baseLook?.[mode];
  const shown = useMemo(
    () => (base === undefined ? null : shownColors(draft, mode, base)),
    [draft, mode, base],
  );
  const values = useMemo(
    () => (baseLook === null ? undefined : ownThemeValues(draft, mode, baseLook)),
    [draft, mode, baseLook],
  );
  const checks = base === undefined ? null : checkColors(draft, mode, base);
  const change = (next: OwnTheme) => {
    setBefore(null);
    setDraft(next);
  };
  const paint = (key: OwnThemeColor, color: string | undefined) => {
    const { [key]: _was, ...rest } = draft[mode];
    change({ ...draft, [mode]: color === undefined ? rest : { ...rest, [key]: color } });
  };
  /**
   * What Adjust came to for the text, in each mode: until that mode's colours change, or how the
   * text reads on them, another press would change nothing. What the other mode does leaves it be.
   */
  const [best, setBest] = useState<
    Partial<Record<ModeName, { colors: OwnTheme[ModeName]; ratio: number }>>
  >({});
  const pickers = useRef<Partial<Record<OwnThemeColor, HTMLButtonElement | null>>>({});
  const adjust = (key: OwnThemeColor) => {
    if (shown === null || base === undefined) return;
    if (key === "text") {
      const mended = withReadableText(draft, mode, base);
      const { text: ratio } = checkColors(mended, mode, base);
      setBest((now) => ({ ...now, [mode]: { colors: mended[mode], ratio } }));
      change(mended);
    } else paint(key, readable(shown[key], [shown.main], CONTRAST_WANTED));
    // The button goes with what it mended: the keyboard's place moves to the colour beside it.
    pickers.current[key]?.focus({ preventScroll: true });
  };
  const nameField = useRef<HTMLInputElement>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const adjustText = useRef<HTMLButtonElement>(null);
  const [sent, setSent] = useState(0);
  useEffect(() => {
    if (sent === 0) return;
    adjustText.current?.scrollIntoView({ block: "center" });
    adjustText.current?.focus({ preventScroll: true });
  }, [sent]);
  /** Text nobody could read is not saved: the way to mend it is shown instead. */
  function saveOrMend() {
    const hidden = baseLook === null ? [] : unreadableIn(draft, baseLook);
    if (baseLook !== null && hidden.length > 0) {
      const there = hidden.includes(mode) ? mode : hidden[0]!;
      const { text, on } = checkColors(draft, there, baseLook[there]);
      setMode(there);
      toastError(words.notReadable(there, text, on));
      return setSent((n) => n + 1);
    }
    if (start.name === "") return setNaming(true);
    const name = draft.name.trim();
    const wrong = !isOwnThemeName(name)
      ? words.nameNeeded
      : ownThemes.some((known) => known.id !== start.id && known.name === name)
        ? words.nameTaken
        : null;
    setNameError(wrong);
    if (wrong !== null) return nameField.current?.focus();
    if (!save(name)) toastError(words.saveFailed);
  }
  /** Under the two that have to be read, what is wrong with them and the way to mend it. */
  const warning = (key: OwnThemeColor) => {
    if (checks === null || (key !== "text" && key !== "accent")) return undefined;
    const ratio = checks[key];
    if (ratio >= CONTRAST_WANTED) return undefined;
    const done = key === "text" && best[mode]?.colors === draft[mode] && best[mode].ratio === ratio;
    return (
      <>
        {key === "text" ? words.textFaint(ratio, checks.on) : words.accentFaint(ratio)}{" "}
        {!done && (
          <Button
            ref={key === "text" ? adjustText : undefined}
            variant="link"
            size="xs"
            className="h-auto p-0 align-baseline"
            onClick={() => adjust(key)}
          >
            {words.adjust}
          </Button>
        )}
      </>
    );
  };

  function save(name: string) {
    const next = { ...draft, name };
    const known = ownThemes.some(({ id }) => id === next.id);
    const kept = known ? ownThemes.map((t) => (t.id === next.id ? next : t)) : [...ownThemes, next];
    const set = {
      ownThemes: theme.setOwnThemes,
      themeId: theme.setThemeId,
      ownTheme: theme.setOwnTheme,
    };
    if (!wearOwnTheme(set, { ownThemes, ownTheme: ownTheme?.id ?? null }, kept, next)) return false;
    setNaming(null);
    toastSuccess(words.saved(name));
    setSaved(true);
    return true;
  }

  const setFonts = (fonts: OwnFonts) =>
    change(Object.keys(fonts).length === 0 ? without(draft, "fonts") : { ...draft, fonts });
  const useFont = (kind: OwnFontKind, font: OwnFont | undefined) => {
    const { [kind]: _was, ...rest } = draft.fonts ?? {};
    setFonts(font === undefined ? rest : { ...rest, [kind]: font });
  };
  const faces = baseTheme.fonts;
  const themeFont = (kind: OwnFontKind) => faces[kind === "latin" ? "sans" : kind];
  /** A font chosen for every theme covers this one's. */
  const covered: Readonly<Record<OwnFontKind, (() => void) | null>> = {
    latin: theme.fontLatin === "theme" ? null : () => theme.setFontLatin("theme"),
    cjk: theme.fontCjk === "theme" ? null : () => theme.setFontCjk("theme"),
    mono: theme.fontMono === "theme" ? null : () => theme.setFontMono("theme"),
  };
  const fontName = {
    latin: S.settings.fontLatin,
    cjk: S.settings.fontCjk,
    mono: S.settings.fontMono,
  };
  /** Corners still held go straight to the preview: nothing else on the page is drawn for them. */
  const card = useRef<HTMLDivElement>(null);
  /** What the held corners have written on the preview. */
  const heldKeys = useRef(new Set<string>());
  const showRadius = (radius: number) => {
    if (baseLook === null || card.current === null) return;
    const { id, name, base } = draft;
    const held = ownThemeValues({ id, name, base, light: {}, dark: {}, radius }, mode, baseLook);
    // Only some of the sizes say anything about these two.
    for (const key of ["--ui-radius-control", "--ui-radius-pill"])
      if (held[key] === undefined) card.current.style.removeProperty(key);
    for (const [key, value] of Object.entries(held)) {
      heldKeys.current.add(key);
      card.current.style.setProperty(key, value);
    }
  };
  /** The preview as it was before. */
  const dropRadius = () => {
    for (const key of [...heldKeys.current, "--ui-radius-control", "--ui-radius-pill"])
      card.current?.style.setProperty(key, values?.[key] ?? "");
    heldKeys.current.clear();
  };
  const baseName = themeName(baseTheme, locale);
  const full = start.name === "" && ownThemes.length >= OWN_THEMES_MAX;

  return (
    <>
      <SettingsActions>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label={before === null ? words.resetAll : words.bringBack}
            disabled={before === null && changesOf(draft) === 0}
            focusableWhenDisabled
            onClick={() => {
              if (before !== null) {
                setDraft(before);
                return setBefore(null);
              }
              setBefore(draft);
              setDraft({ id: draft.id, name: draft.name, base: draft.base, light: {}, dark: {} });
            }}
          >
            <Undo2Icon />
            {/* In a narrow bar the way back up needs the room. */}
            <span className="@max-md/bar:hidden">
              {before === null ? words.resetAll : words.bringBack}
            </span>
          </Button>
          <Button size="sm" disabled={!dirty || full} onClick={saveOrMend}>
            {S.common.save}
          </Button>
        </div>
      </SettingsActions>
      {/* Colours nobody could read show here alone; the window keeps the base's. */}
      <AppearancePreview
        label={words.preview(baseName)}
        stage={NO_STAGE}
        card={card}
        values={values}
      />
      {full && (
        <p role="status" className="text-sm text-muted-foreground">
          {words.full(OWN_THEMES_MAX)}
        </p>
      )}
      {start.name !== "" && (
        <SettingsCard>
          <SettingsRow label={words.name} labelFor="own-theme-name" error={nameError ?? undefined}>
            {(describedBy) => (
              <Input
                ref={nameField}
                id="own-theme-name"
                className="w-56 max-w-full"
                value={draft.name}
                maxLength={40}
                autoComplete="off"
                aria-invalid={nameError !== null || undefined}
                aria-describedby={describedBy}
                onChange={(event) => {
                  setNameError(null);
                  change({ ...draft, name: event.target.value });
                }}
              />
            )}
          </SettingsRow>
        </SettingsCard>
      )}
      <SettingsCard
        title={words.colors}
        description={words.basedOn(baseName)}
        footnote={shown?.matched === true ? words.matched : undefined}
      >
        <SettingsRow label={words.editing} labelId="customize-mode">
          <Segmented
            aria-labelledby="customize-mode"
            value={mode}
            onValueChange={(next) => setMode(next === "dark" ? "dark" : "light")}
          >
            <SegmentedItem value="light">{S.settings.themeLight}</SegmentedItem>
            <SegmentedItem value="dark">{S.settings.themeDark}</SegmentedItem>
          </Segmented>
        </SettingsRow>
        {OWN_THEME_COLORS.map((key) => (
          <SettingsRow
            key={key}
            icon={COLOR_ICONS[key]}
            label={words.color[key]}
            description={words.colorInfo[key]}
            error={warning(key)}
            status={
              key === "accent" && effectiveAccent(baseTheme, theme.accent) !== "neutral" ? (
                <Covered text={words.accentCovered} onUncover={() => theme.setAccent("neutral")} />
              ) : undefined
            }
          >
            {(describedBy) => (
              <div className="flex items-center gap-1">
                {draft[mode][key] !== undefined && (
                  <Reset name={words.color[key]} onClick={() => paint(key, undefined)} />
                )}
                <ColorPicker
                  value={shown?.[key] ?? "#000000"}
                  disabled={shown === null}
                  onValueChange={(hex) => paint(key, hex)}
                >
                  <ColorPickerTrigger
                    ref={(el: HTMLButtonElement | null) => {
                      pickers.current[key] = el;
                    }}
                    aria-label={words.color[key]}
                    {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
                  />
                  <ColorPickerContent align="end" />
                </ColorPicker>
              </div>
            )}
          </SettingsRow>
        ))}
      </SettingsCard>
      <SettingsCard title={S.settings.fonts}>
        {OWN_FONT_KINDS.map((kind) => {
          const own = draft.fonts?.[kind];
          const uncover = covered[kind];
          return (
            <SettingsRow
              key={kind}
              icon={FONT_ICONS[kind]}
              label={fontName[kind]}
              description={own?.name ?? words.themeFont(themeFont(kind))}
              status={
                uncover === null ? undefined : <Covered text={words.covered} onUncover={uncover} />
              }
            >
              <div className="flex items-center gap-1">
                {own !== undefined && (
                  <Reset name={fontName[kind]} onClick={() => useFont(kind, undefined)} />
                )}
                <Button
                  variant="outline"
                  size="sm"
                  aria-haspopup="dialog"
                  aria-label={words.changeFont(fontName[kind])}
                  onClick={() => setBringing(kind)}
                >
                  {words.change}
                </Button>
              </div>
            </SettingsRow>
          );
        })}
      </SettingsCard>
      <SettingsCard title={words.shape}>
        <RadiusRow
          value={draft.radius}
          themes={Math.min(OWN_RADIUS_MAX, Math.round(baseLook?.radius ?? 0))}
          onHold={showRadius}
          onDrop={dropRadius}
          onChange={(radius) => change({ ...draft, radius })}
          onReset={() => change(without(draft, "radius"))}
        />
        <SettingsRow
          icon={RulerIcon}
          label={words.spacing}
          labelId="customize-spacing"
          description={words.spacingInfo}
        >
          {(describedBy) => (
            <Segmented
              aria-labelledby="customize-spacing"
              {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
              value={draft.spacing ?? "standard"}
              onValueChange={(next) =>
                change(
                  next === "standard"
                    ? without(draft, "spacing")
                    : { ...draft, spacing: next as OwnThemeSpacing },
                )
              }
            >
              <SegmentedItem value="compact">{words.compact}</SegmentedItem>
              <SegmentedItem value="standard">{words.standard}</SegmentedItem>
              <SegmentedItem value="roomy">{words.roomy}</SegmentedItem>
            </Segmented>
          )}
        </SettingsRow>
      </SettingsCard>
      <DialogPresence when={naming}>
        {(_, presence) => (
          <NameDialog
            {...presence}
            taken={ownThemes.map(({ name }) => name)}
            onClose={() => setNaming(null)}
            onSave={save}
          />
        )}
      </DialogPresence>
      <DialogPresence when={bringing}>
        {(kind, presence) => (
          <FontDialog
            {...presence}
            kind={kind}
            themeFont={themeFont(kind)}
            ownFonts={draft.fonts ?? {}}
            onClose={() => setBringing(null)}
            onUse={(font) => {
              setBringing(null);
              useFont(kind, font);
            }}
            onDeleted={(files) => {
              setDraft((now) => themesWithoutFonts([now], files)[0]!);
              theme.setOwnThemes(themesWithoutFonts(ownThemes, files));
            }}
          />
        )}
      </DialogPresence>
    </>
  );
}

function NameDialog({
  taken,
  open,
  onOpenChangeComplete,
  onClose,
  onSave,
}: {
  taken: readonly string[];
  open: boolean;
  onOpenChangeComplete: (open: boolean) => void;
  onClose: () => void;
  /** False: the browser could not keep it. */
  onSave: (name: string) => boolean;
}) {
  const id = useId();
  const words = S.settings.customize;
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent className="sm:max-w-sm">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            const wanted = name.trim();
            if (!isOwnThemeName(wanted)) return setError(words.nameNeeded);
            if (taken.includes(wanted)) return setError(words.nameTaken);
            if (!onSave(wanted)) setError(words.saveFailed);
          }}
        >
          <DialogHeader>
            <DialogTitle>{words.nameTitle}</DialogTitle>
          </DialogHeader>
          <Field data-invalid={error !== null || undefined}>
            <FieldLabel htmlFor={id}>{words.name}</FieldLabel>
            <Input
              id={id}
              autoFocus
              value={name}
              maxLength={40}
              aria-invalid={error !== null || undefined}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
            {error !== null && <FieldError>{error}</FieldError>}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{S.common.cancel}</DialogClose>
            <Button type="submit">{S.common.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
