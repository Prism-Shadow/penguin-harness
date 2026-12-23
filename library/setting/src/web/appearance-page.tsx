/**
 * Settings › Appearance: how the app looks, and nothing else. A small window of the app stands at
 * the top and wears every choice as it is made (appearance-preview.tsx); under it come the theme,
 * light or dark and the accent, the text's size and faces, the background, the terminal's colours,
 * and the way to the theme packs this server offers. What is best told by looking is chosen by its
 * picture. Everything applies on the spot and follows the account, so there is no Save; the way
 * back is one button in the page's top row, which puts everything as it was when the page was
 * opened. (How chats show their work and the launcher moved to General; the tray icon to This
 * device.)
 *
 * The theme's pictures are the built-in packs and then the packs an admin imported on this server.
 * The terminal keeps its own row because plenty of people pin a dark terminal inside a light app;
 * it follows the app unless pinned.
 */
import { memo, useId, useMemo, useRef, useState, type RefObject } from "react";
import {
  Button,
  ColorSwatch,
  ColorSwatches,
  InsetGroupLabel,
  Slider,
  useColorMode,
} from "@prismshadow/penguin-kit";
import { toastError } from "@prismshadow/penguin-ui";
import {
  BUNDLED_FONT_FAMILIES,
  FONT_CJK_OPTIONS,
  FONT_LATIN_OPTIONS,
  TEXT_SIZES,
  TEXT_SIZE_PX,
} from "@prismshadow/penguin-ui/boot";
import {
  S,
  useAuth,
  useThemePackList,
  useLocale,
  accentSwatches,
  useTheme,
  type Accent,
  type FontCjk,
  type FontLatin,
  type TerminalThemeMode,
  type TextSize,
  type ThemeEntry,
  type ThemeMode,
  settingsPath,
  shownTheme,
  themeEntries,
  themeName,
  FONT_FOLLOWS_THEME,
  effectiveAccent,
} from "@prismshadow/penguin-web/internal";
import { Undo2Icon } from "lucide-react";
import {
  ContrastIcon,
  DropletIcon,
  PackageIcon,
  SquareTerminalIcon,
  TextSizeIcon,
  TypeIcon,
  TypeSquareIcon,
} from "kubai-icons-react/line";
import { AppearancePreview } from "./appearance-preview";
import { BackgroundControls } from "./background-controls";
import { useLook } from "./lib/appearance-look";
import { useHoldInPlace } from "./lib/hold-in-place";
import { PictureChoice, PictureChoices } from "./picture-choice";
import {
  SettingsBlock,
  SettingsCard,
  SettingsLinkRow,
  SettingsRow,
  rowDescribedBy,
  type RowIcon,
} from "./settings-kit";
import { SettingsActions } from "./settings-trail";
import { ModePicture, TerminalPicture, WindowPicture } from "./theme-pictures";

/** The theme packs' own page, under this one's address. */
export const THEME_PACKS_PAGE = "theme-packs";

/** The list before this browser has read it. One identity, so the rows keep still. */
const NO_PACKS: NonNullable<ReturnType<typeof useThemePackList>["value"]> = [];

/** Three small pictures beside a row's name, or across the card under it. */
const SMALL_PICTURES = "grid-cols-[repeat(3,minmax(0,6rem))] @max-[14rem]:gap-x-2";

/**
 * A font select's choices: the theme's own face first — it is the default, and the named faces
 * are the opt-out — then the faces the package lists. The package names each bundled face by
 * its proper name, the same in both languages; "theme" and "system" are not names, so their
 * words come from this app's dictionaries.
 */
export function fontChoices<T extends string>(
  options: ReadonlyArray<{ id: T; label: string }>,
): Array<{ value: T; label: string }> {
  return [
    { value: FONT_FOLLOWS_THEME as T, label: S.settings.fontFollowTheme },
    ...options
      .filter((option) => option.id !== FONT_FOLLOWS_THEME)
      .map((option) => ({
        value: option.id,
        label: option.id === "system" ? S.settings.fontSystem : option.label,
      })),
  ];
}

/** The face a choice of font is written in: the theme's own, the system's, or a bundled one. */
function faceOf(choice: string, own: string): string {
  if (choice === FONT_FOLLOWS_THEME) return `"${own}", system-ui, sans-serif`;
  const label = [...FONT_LATIN_OPTIONS, ...FONT_CJK_OPTIONS].find((o) => o.id === choice)?.label;
  const bundled = Object.entries(BUNDLED_FONT_FAMILIES).find(([name]) => name === label)?.[1];
  return bundled === undefined ? "system-ui, sans-serif" : `"${bundled}", system-ui, sans-serif`;
}

/** What a family is called: a bundled face by its display name, another by its own. */
function faceName(family: string): string {
  return (
    Object.entries(BUNDLED_FONT_FAMILIES).find(([, declared]) => declared === family)?.[0] ??
    (/^(?:ui-|system-ui|-apple-system|sans-serif)/.test(family) ? S.settings.fontSystem : family)
  );
}

/** A row of the page whose choices are pictures under its name, across the card. */
function FaceRow<T extends string>({
  icon,
  label,
  description,
  anchor,
  options,
  own,
  sample,
  value,
  onChange,
}: {
  icon: RowIcon;
  label: string;
  description?: string;
  anchor?: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  /** The family the theme itself brings. */
  own: string;
  /** What each picture writes. */
  sample: string;
  value: T;
  onChange: (next: T) => void;
}) {
  const id = useId();
  return (
    <div
      {...(anchor !== undefined ? { "data-settings-anchor": anchor } : {})}
      className="scroll-mt-6"
    >
      <SettingsRow icon={icon} label={label} labelId={id} description={description} rowId={id} />
      <PictureChoices
        value={value}
        onChange={onChange}
        labelledBy={id}
        describedBy={rowDescribedBy(id, { description })}
        className="grid-cols-3 px-4 pt-1 pb-4 @max-[14rem]:grid-cols-2 @[34rem]:grid-cols-5"
      >
        {options.map((option) => (
          <PictureChoice
            key={option.value}
            value={option.value}
            name={option.label}
            {...(option.value === FONT_FOLLOWS_THEME ? { note: faceName(own) } : {})}
            className="h-14 bg-background"
          >
            <span
              className="grid size-full place-items-center text-2xl leading-none whitespace-nowrap"
              style={{ fontFamily: faceOf(option.value, own) }}
            >
              {sample}
            </span>
          </PictureChoice>
        ))}
      </PictureChoices>
    </div>
  );
}

const FaceChoices = memo(FaceRow) as typeof FaceRow;

/**
 * The text size as a slider with a step for each size. While it is dragged only the preview is
 * drawn at the new size; letting go, or an arrow key, sets it. Esc lets go of the knob with nothing
 * changed, and so does a finger whose press turns out to scroll the page. The page grows or shrinks
 * under the hand then, so the slider's knob is kept where the hand left it.
 */
const TextSizeRow = memo(function TextSizeRow({
  value,
  stage,
  onChange,
}: {
  value: TextSize;
  /** What the preview is drawn on. */
  stage: RefObject<HTMLDivElement | null>;
  onChange: (next: TextSize) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const hold = useHoldInPlace(box, "[data-slot=slider-thumb]");
  const [at, setAt] = useState<TextSize | null>(null);
  /** The press now on the slider was given up: what it still says is not taken. */
  const dropped = useRef(false);
  const shown = at ?? value;
  const sizeOf = (next: number | readonly number[]) =>
    TEXT_SIZES[typeof next === "number" ? next : (next[0] ?? 0)] ?? value;
  const rest = () => {
    stage.current?.style.removeProperty("zoom");
    setAt(null);
  };
  const press = () => {
    dropped.current = false;
    const drop = () => {
      dropped.current = true;
      rest();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      drop();
    };
    const end = (event: PointerEvent) => {
      if (event.type === "pointercancel") drop();
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  };
  return (
    <SettingsRow
      anchor="text-size"
      icon={TextSizeIcon}
      label={S.settings.fontSize}
      labelId="appearance-size"
      // A line of its own before the room kept for the name would shorten it.
      className="@max-[630px]:*:data-[slot=item-actions]:max-w-[calc(100%-var(--spacing)*11)]! @max-[630px]:*:data-[slot=item-actions]:basis-full"
    >
      {/* At the row's end and as long at every text size: letting go moves the knob, and with it
          the page, as little as can be. So the length goes by the window, whose width no text
          size changes, and is what the largest text leaves: at 390 px and at 800 px, with the
          sidebar beside it, 180 px. The two letters stand where there is room for both. */}
      <div
        ref={box}
        className="flex max-w-full min-w-0 items-center justify-end gap-3 @max-[630px]:w-full"
      >
        <span aria-hidden className="text-xs max-xl:hidden">
          A
        </span>
        <div
          className="w-[min(180px,100vw-210px)] min-w-0 md:w-[min(180px,100vw-620px)] xl:w-[234px]"
          onPointerDownCapture={press}
          onKeyDownCapture={() => {
            dropped.current = false;
          }}
        >
          <Slider
            // A finger may begin to scroll the page on it.
            className="*:touch-pan-y!"
            min={0}
            max={TEXT_SIZES.length - 1}
            step={1}
            value={[TEXT_SIZES.indexOf(shown)]}
            aria-label={S.settings.fontSize}
            getAriaValueText={(_text, index) => S.settings.textSizeNames[sizeOf(index)]}
            onValueChange={(next) => {
              if (dropped.current) return;
              const size = sizeOf(next);
              setAt(size);
              // Straight to the preview: nothing else on the page is drawn while the knob is held.
              stage.current?.style.setProperty("zoom", `${px(size) / px(value)}`);
            }}
            onValueCommitted={(next) => {
              if (dropped.current) return;
              const size = sizeOf(next);
              hold(() => {
                rest();
                onChange(size);
              });
            }}
          />
        </div>
        <span aria-hidden className="text-xl leading-none max-xl:hidden">
          A
        </span>
        <span
          aria-hidden
          className="w-[40px] shrink-0 text-end text-sm whitespace-nowrap text-muted-foreground"
        >
          {S.settings.textSizeNames[shown]}
        </span>
      </div>
    </SettingsRow>
  );
});

const px = (size: TextSize) => Number.parseInt(TEXT_SIZE_PX[size], 10);

/** The theme's pictures: the built-in packs, then the imported ones. */
const ThemeChoices = memo(function ThemeChoices({
  entries,
  value,
  dark,
  accent,
  onChange,
}: {
  entries: readonly ThemeEntry[];
  value: string;
  dark: boolean;
  accent: Accent;
  onChange: (next: string) => void;
}) {
  const { locale } = useLocale();
  return (
    <PictureChoices
      value={value}
      onChange={onChange}
      labelledBy="appearance-theme"
      className="grid-cols-2 @[34rem]:grid-cols-4"
    >
      {entries.map((entry) => (
        <PictureChoice
          key={entry.id}
          value={entry.id}
          name={themeName(entry, locale)}
          className="h-28"
        >
          <WindowPicture theme={entry} dark={dark} accent={effectiveAccent(entry, accent)} />
        </PictureChoice>
      ))}
    </PictureChoices>
  );
});

const ModeRow = memo(function ModeRow({
  value,
  theme,
  accent,
  onChange,
}: {
  value: ThemeMode;
  theme: ThemeEntry;
  accent: Accent;
  onChange: (next: ThemeMode) => void;
}) {
  const modes: ReadonlyArray<{ value: ThemeMode; label: string }> = [
    { value: "light", label: S.settings.themeLight },
    { value: "dark", label: S.settings.themeDark },
    { value: "system", label: S.settings.followSystem },
  ];
  return (
    <SettingsRow
      anchor="color-mode"
      icon={ContrastIcon}
      label={S.settings.colorMode}
      labelId="appearance-mode"
    >
      <PictureChoices
        value={value}
        onChange={onChange}
        labelledBy="appearance-mode"
        className={SMALL_PICTURES}
      >
        {modes.map((option) => (
          <PictureChoice
            key={option.value}
            value={option.value}
            name={option.label}
            className="h-15"
          >
            <ModePicture mode={option.value} theme={theme} accent={accent} />
          </PictureChoice>
        ))}
      </PictureChoices>
    </SettingsRow>
  );
});

/**
 * The swatches are the active theme's own; a stored preset it does not list is shown as the
 * theme's own accent, which is what the page paints.
 */
const AccentRow = memo(function AccentRow({
  theme,
  dark,
  value,
  onChange,
}: {
  theme: ThemeEntry;
  dark: boolean;
  value: Accent;
  onChange: (next: Accent) => void;
}) {
  const swatches = accentSwatches(theme, dark);
  return (
    <SettingsRow
      anchor="accent"
      icon={DropletIcon}
      label={S.settings.accent}
      description={S.settings.accentInfo}
      labelId="appearance-accent"
    >
      {(describedBy) => (
        <ColorSwatches
          aria-labelledby="appearance-accent"
          {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
          value={value}
          onValueChange={(next) => {
            const hit = swatches.find((swatch) => swatch.value === next);
            if (hit !== undefined) onChange(hit.value);
          }}
        >
          {swatches.map((swatch) => (
            <ColorSwatch
              key={swatch.value}
              value={swatch.value}
              color={swatch.color}
              aria-label={S.settings.accentNames[swatch.value] ?? swatch.value}
            />
          ))}
        </ColorSwatches>
      )}
    </SettingsRow>
  );
});

const TerminalRow = memo(function TerminalRow({
  value,
  dark,
  onChange,
}: {
  value: TerminalThemeMode;
  dark: boolean;
  onChange: (next: TerminalThemeMode) => void;
}) {
  // Follow-the-app first: it is the default, and the pinned modes are the opt-out.
  const terminals: ReadonlyArray<{ value: TerminalThemeMode; label: string; dark: boolean }> = [
    { value: "app", label: S.settings.followAppTheme, dark },
    { value: "light", label: S.settings.themeLight, dark: false },
    { value: "dark", label: S.settings.themeDark, dark: true },
  ];
  return (
    <SettingsRow
      anchor="terminal-theme"
      icon={SquareTerminalIcon}
      label={S.settings.terminalTheme}
      description={S.settings.terminalThemeInfo}
      labelId="appearance-terminal"
    >
      {(describedBy) => (
        <PictureChoices
          value={value}
          onChange={onChange}
          labelledBy="appearance-terminal"
          describedBy={describedBy}
          className={SMALL_PICTURES}
        >
          {terminals.map((option) => (
            <PictureChoice
              key={option.value}
              value={option.value}
              name={option.label}
              className="h-15"
            >
              <TerminalPicture appDark={dark} dark={option.dark} />
            </PictureChoice>
          ))}
        </PictureChoices>
      )}
    </SettingsRow>
  );
});

const Preview = memo(AppearancePreview);
const Background = memo(BackgroundControls);

/** Each row takes only what it shows and is a `memo`: a choice draws its own row, not the page. */
export function AppearancePage() {
  const { theme: chosen, appliedTheme, themePackFailed, retryThemePack } = useTheme();
  const { look, set, changed, undo } = useLook();
  const { locale } = useLocale();
  const { user } = useAuth();
  const list = useThemePackList().value;
  const packs = list ?? NO_PACKS;
  const stage = useRef<HTMLDivElement>(null);
  // Another language draws the whole app anew (state/locale.tsx).
  const latinFaces = useMemo(() => fontChoices(FONT_LATIN_OPTIONS), []);
  const cjkFaces = useMemo(() => fontChoices(FONT_CJK_OPTIONS), []);

  const offered = useMemo(
    () => themeEntries(list ?? NO_PACKS).filter((entry) => entry.loadable),
    [list],
  );
  // What the page wears, not what was just chosen: the pictures change inside the window's fade
  // (lib/theme-cross-fade.ts), not a moment before it.
  const dark = useColorMode() === "dark";
  const theme = useMemo(() => shownTheme(appliedTheme.id, packs), [appliedTheme.id, packs]);
  const accent = effectiveAccent(theme, look.accent);
  // While the chosen pack's stylesheet is not in, the row says what shows instead.
  const failedHint =
    themePackFailed === null ? undefined : (
      <p role="alert" className="pt-3 text-sm text-destructive">
        {S.settings.themePackFailed(themeName(chosen, locale), themeName(theme, locale))}{" "}
        <Button
          variant="link"
          size="xs"
          className="h-auto p-0 align-baseline"
          onClick={retryThemePack}
        >
          {S.common.retry}
        </Button>
      </p>
    );

  return (
    <>
      <SettingsActions>
        <Button
          variant="ghost"
          size="sm"
          disabled={!changed}
          // Pressed, it turns itself off: the keyboard's place stays on it.
          focusableWhenDisabled
          onClick={() => {
            try {
              undo();
            } catch {
              toastError(S.settings.undoFailed);
            }
          }}
        >
          <Undo2Icon />
          {S.settings.undoChanges}
        </Button>
      </SettingsActions>
      <InsetGroupLabel className="-mb-4">{S.settings.preview.title}</InsetGroupLabel>
      <Preview
        label={S.settings.preview.describe({
          theme: themeName(theme, locale),
          dark,
          accent: S.settings.accentNames[accent] ?? accent,
          size: S.settings.textSizeNames[look.textSize],
        })}
        stage={stage}
      />
      <SettingsCard title={<span id="appearance-theme">{S.settings.theme}</span>}>
        <SettingsBlock anchor="theme" className="py-4">
          <ThemeChoices
            entries={offered}
            value={look.themeId}
            dark={dark}
            accent={look.accent}
            onChange={set.themeId}
          />
          {failedHint}
        </SettingsBlock>
        <ModeRow value={look.mode} theme={theme} accent={accent} onChange={set.mode} />
        <AccentRow theme={theme} dark={dark} value={accent} onChange={set.accent} />
      </SettingsCard>
      <SettingsCard title={S.settingsPage.sections.text}>
        <TextSizeRow value={look.textSize} stage={stage} onChange={set.textSize} />
        <FaceChoices<FontLatin>
          anchor="fonts"
          icon={TypeIcon}
          label={S.settings.fontLatin}
          description={S.settings.fontLatinInfo}
          options={latinFaces}
          own={theme.fonts.sans}
          sample="Ag12"
          value={look.fontLatin}
          onChange={set.fontLatin}
        />
        <FaceChoices<FontCjk>
          icon={TypeSquareIcon}
          label={S.settings.fontCjk}
          options={cjkFaces}
          own={theme.fonts.cjk}
          sample="永远"
          value={look.fontCjk}
          onChange={set.fontCjk}
        />
      </SettingsCard>
      <Background setImage={set.image} setSettings={set.background} />
      <SettingsCard title={S.settingsPage.sections.terminal}>
        <TerminalRow value={look.terminalMode} dark={dark} onChange={set.terminalMode} />
      </SettingsCard>
      <SettingsCard title={S.settings.themePacks.title}>
        <SettingsLinkRow
          anchor="theme-packs"
          icon={PackageIcon}
          label={user?.isAdmin === true ? S.settings.themePacks.manage : S.settings.themePacks.view}
          // A member configures nothing there.
          action={S.settingsPage.open}
          description={S.settingsPage.scopeServer}
          to={settingsPath({ category: "appearance", sub: [THEME_PACKS_PAGE] })}
        />
      </SettingsCard>
    </>
  );
}
