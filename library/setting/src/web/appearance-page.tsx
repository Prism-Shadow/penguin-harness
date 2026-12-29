/**
 * Settings › Appearance: how the app looks. A small window of the app stands at the top and wears
 * every choice as it is made (appearance-preview.tsx). Everything applies on the spot and follows
 * the account, so there is no Save; one button in the page's top row puts everything as it was when
 * the page was opened.
 */
import { memo, useCallback, useMemo, useRef, useState, type RefObject } from "react";
import {
  Button,
  ColorSwatch,
  ColorSwatches,
  FieldError,
  InsetGroupLabel,
  PictureChoice,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
  Slider,
  toast,
  useColorMode,
} from "@prismshadow/penguin-kit";
import { TEXT_SIZES, TEXT_SIZE_PX, type ThemePaint } from "@prismshadow/penguin-kit/boot";
import {
  S,
  useThemePackList,
  useLocale,
  accentSwatches,
  useTheme,
  type Accent,
  type TerminalThemeMode,
  type TextSize,
  type ThemeEntry,
  type ThemeMode,
  shownTheme,
  themeEntries,
  themeName,
  effectiveAccent,
  readBaseLook,
  readablePaint,
  type BaseLook,
  type OwnTheme,
} from "@prismshadow/penguin-web/internal";
import { Undo2Icon } from "lucide-react";
import {
  ContrastIcon,
  DropletIcon,
  SquareTerminalIcon,
  TextSizeIcon,
} from "kubai-icons-react/line";
import { FontsCard } from "./appearance-fonts";
import { AppearancePreview } from "./appearance-preview";
import { BackgroundControls } from "./background-controls";
import { useLook } from "./lib/appearance-look";
import { useHoldInPlace } from "./lib/hold-in-place";
import { useLetGo } from "./lib/let-go";
import { T } from "./pages/appearance/strings";
import { SettingsFold } from "./pages/fold";
import { SettingsBlock, SettingsCard, SettingsRow } from "./settings-kit";
import { OwnThemeRow, OwnThemeTile } from "./own-theme-rows";
import { SidebarClarityRow } from "./sidebar-clarity-row";
import { SettingsActions } from "./settings-trail";
import { ModePicture, TerminalPicture, WindowPicture } from "./theme-pictures";
import { ThemePacksSection } from "./theme-packs-section";

/** The packs' old page: its address leads to them on this one. */
export const THEME_PACKS_PAGE = "theme-packs";

/** The list before this browser has read it. One identity, so the rows keep still. */
const NO_PACKS: NonNullable<ReturnType<typeof useThemePackList>["value"]> = [];

/** Three small pictures beside a row's name, or across the card under it. */
const SMALL_PICTURES = "grid-cols-[repeat(3,minmax(0,6rem))] @max-3xs:gap-x-2";

/**
 * The text size as a slider with a step for each size. While it is dragged only the preview, and
 * the size's name beside the slider, are drawn at the new size; letting go, or an arrow key, sets
 * it. Esc lets go of the knob with nothing changed, and so does a finger whose press turns out to
 * scroll the page. The page grows or shrinks under the hand then, so the slider's knob is kept
 * where the hand left it.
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
  const shown = at ?? value;
  const sizeOf = (next: number | readonly number[]) =>
    TEXT_SIZES[typeof next === "number" ? next : (next[0] ?? 0)] ?? value;
  const rest = () => {
    stage.current?.style.removeProperty("zoom");
    setAt(null);
  };
  const { dropped, holding } = useLetGo(rest);
  return (
    <SettingsRow
      anchor="text-size"
      icon={TextSizeIcon}
      label={S.settings.fontSize}
      labelId="appearance-size"
      // A line of its own before the room kept for the name would shorten it.
      // ui-allow hand-width: by the window, which no text size changes: the slider stays under the hand
      actionsClassName="@max-[630px]:max-w-[calc(100%-var(--spacing)*11)] @max-[630px]:basis-full"
    >
      {/* At the row's end and as long at every text size: letting go moves the knob, and with it
          the page, as little as can be. So the length goes by the window, whose width no text
          size changes, and is what the largest text leaves: at 390 px and at 800 px, with the
          sidebar beside it, 180 px. The two letters stand where there is room for both. */}
      {/* ui-allow hand-width: turns with the row above, at the same width */}
      <div
        ref={box}
        className="flex max-w-full min-w-0 items-center justify-end gap-3 @max-[630px]:w-full"
      >
        <span aria-hidden className="text-xs max-xl:hidden">
          A
        </span>
        {/* ui-allow hand-size: as long at every text size, which this slider sets */}
        <div
          className="w-[min(180px,100vw-210px)] min-w-0 md:w-[min(180px,100vw-620px)] xl:w-[234px]"
          {...holding}
        >
          <Slider
            // A page this long is scrolled by a finger anywhere; useLetGo gives the press up.
            scrollsPage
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
        {/* Written in the size it names, held or not: the preview may be out of view by here. In
            pixels, so letting go, when the page takes the size over, changes nothing in it. */}
        {/* ui-allow hand-size: in pixels, as the size it names */}
        <span
          aria-hidden
          data-slot="size-sample"
          className="h-[20px] w-[40px] shrink-0 text-end leading-[20px] whitespace-nowrap"
          style={{ fontSize: TEXT_SIZE_PX[shown] }}
        >
          {S.settings.textSizeNames[shown]}
        </span>
      </div>
    </SettingsRow>
  );
});

const px = (size: TextSize) => Number.parseInt(TEXT_SIZE_PX[size], 10);

/** Before the id of an own theme among the pictures; no theme's id has a colon. */
const OWN = "own:";

interface OwnPicture {
  own: OwnTheme;
  base: ThemeEntry;
  /** What it paints; none while its base's values are not known. */
  paint: ThemePaint | undefined;
  /** Those values. */
  look: BaseLook | null;
}

/** The size of a theme's picture. */
const THEME_PICTURE = "h-24";

/** The theme's pictures: the built-in packs, the imported ones, then the reader's own. */
const ThemeChoices = memo(function ThemeChoices({
  entries,
  owns,
  value,
  dark,
  accent,
  onChange,
}: {
  entries: readonly ThemeEntry[];
  owns: readonly OwnPicture[];
  value: string;
  dark: boolean;
  accent: Accent;
  onChange: (next: string) => void;
}) {
  const { locale } = useLocale();
  return (
    <PictureChoices
      value={value}
      onValueChange={onChange}
      aria-labelledby="appearance-theme"
      className="contents"
    >
      {entries.map((entry) => (
        <PictureChoice key={entry.id} value={entry.id}>
          <PictureChoiceMedia className={THEME_PICTURE}>
            <WindowPicture theme={entry} dark={dark} accent={effectiveAccent(entry, accent)} />
          </PictureChoiceMedia>
          <PictureChoiceLabel>{themeName(entry, locale)}</PictureChoiceLabel>
        </PictureChoice>
      ))}
      {owns.map(({ own, base, paint }) => (
        <PictureChoice key={own.id} value={`${OWN}${own.id}`}>
          <PictureChoiceMedia className={THEME_PICTURE}>
            <WindowPicture
              theme={base}
              dark={dark}
              accent={effectiveAccent(base, accent)}
              own={paint}
            />
          </PictureChoiceMedia>
          <PictureChoiceLabel>
            {own.name}
            <PictureChoiceNote>
              {S.settings.customize.mine(themeName(base, locale))}
            </PictureChoiceNote>
          </PictureChoiceLabel>
        </PictureChoice>
      ))}
    </PictureChoices>
  );
});

const ModeRow = memo(function ModeRow({
  value,
  theme,
  accent,
  own,
  onChange,
}: {
  value: ThemeMode;
  theme: ThemeEntry;
  accent: Accent;
  own: ThemePaint | undefined;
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
        onValueChange={onChange}
        aria-labelledby="appearance-mode"
        className={SMALL_PICTURES}
      >
        {modes.map((option) => (
          <PictureChoice key={option.value} value={option.value}>
            <PictureChoiceMedia className="h-15">
              <ModePicture mode={option.value} theme={theme} accent={accent} own={own} />
            </PictureChoiceMedia>
            <PictureChoiceLabel>{option.label}</PictureChoiceLabel>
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
  own,
  onChange,
}: {
  theme: ThemeEntry;
  dark: boolean;
  value: Accent;
  /** The accent of the reader's own theme, which is the first swatch then. */
  own: string | undefined;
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
          aria-describedby={describedBy}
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
              color={swatch.value === "neutral" ? (own ?? swatch.color) : swatch.color}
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
          onValueChange={onChange}
          aria-labelledby="appearance-terminal"
          aria-describedby={describedBy}
          className={SMALL_PICTURES}
        >
          {terminals.map((option) => (
            <PictureChoice key={option.value} value={option.value}>
              <PictureChoiceMedia className="h-15">
                <TerminalPicture appDark={dark} dark={option.dark} />
              </PictureChoiceMedia>
              <PictureChoiceLabel>{option.label}</PictureChoiceLabel>
            </PictureChoice>
          ))}
        </PictureChoices>
      )}
    </SettingsRow>
  );
});

const Preview = memo(AppearancePreview);
const Background = memo(BackgroundControls);
const ThemePacks = memo(ThemePacksSection);

/** Each row takes only what it shows and is a `memo`: a choice draws its own row, not the page. */
export function AppearancePage() {
  const { theme: chosen, appliedTheme, themePackFailed, retryThemePack } = useTheme();
  const { look, set, changed, undo, dropFonts } = useLook();
  const [undone, setUndone] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  const { locale } = useLocale();
  const list = useThemePackList().value;
  const packs = list ?? NO_PACKS;
  const stage = useRef<HTMLDivElement>(null);
  const offered = useMemo(
    () => themeEntries(list ?? NO_PACKS).filter((entry) => entry.loadable),
    [list],
  );
  // What the page wears, not what was just chosen: the pictures change inside the window's fade
  // (lib/theme-cross-fade.ts), not a moment before it.
  const dark = useColorMode() === "dark";
  const theme = useMemo(() => shownTheme(appliedTheme.id, packs), [appliedTheme.id, packs]);
  const accent = effectiveAccent(theme, look.accent);
  const { ownThemes } = look;
  // Why a file was not taken holds for the themes there were: one more or less, and it is gone.
  const [counted, setCounted] = useState(ownThemes.length);
  if (counted !== ownThemes.length) {
    setCounted(ownThemes.length);
    setRefused(null);
  }
  const owns = useMemo(() => {
    const looks = new Map<string, BaseLook | null>();
    return ownThemes.map((own): OwnPicture => {
      const base = shownTheme(own.base, packs);
      // An imported theme's values are known only while the page wears it.
      if (!looks.has(base.id)) {
        const known = base.builtin || base.id === appliedTheme.id;
        looks.set(base.id, known ? readBaseLook(document, base.id) : null);
      }
      const read = looks.get(base.id) ?? null;
      const paint = read === null ? undefined : readablePaint(own, read);
      return { own, base, paint, look: read };
    });
  }, [ownThemes, packs, appliedTheme.id]);
  const worn = owns.find(({ own }) => own.id === look.ownTheme);
  const choose = useCallback(
    (value: string) => {
      const next = owns.find(({ own }) => value === `${OWN}${own.id}`)?.own;
      try {
        set.themeId(next?.base ?? value);
        set.ownTheme(next?.id ?? null);
      } catch {
        toast.error(S.settings.customize.saveFailed);
      }
    },
    [owns, set],
  );
  const setClarity = useCallback(
    (next: number) => {
      try {
        set.sidebarClarity(next);
      } catch {
        toast.error(S.settings.sidebarClarity.saveFailed);
      }
    },
    [set],
  );
  // One element for as long as the value stands: `Background` is a memo.
  const clarityRow = useMemo(
    () => <SidebarClarityRow value={look.sidebarClarity} onChange={setClarity} />,
    [look.sidebarClarity, setClarity],
  );
  // While the chosen pack's stylesheet is not in, the row says what shows instead.
  const failedHint =
    themePackFailed === null ? undefined : (
      <FieldError className="pt-3">
        {S.settings.themePackFailed(themeName(chosen, locale), themeName(theme, locale))}{" "}
        <Button variant="link" size="xs" className="align-baseline" onClick={retryThemePack}>
          {S.common.retry}
        </Button>
      </FieldError>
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
            setUndone((n) => n + 1);
            try {
              undo();
            } catch {
              toast.error(S.settings.undoFailed);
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
          <div className="grid grid-cols-2 gap-3 @2xs:grid-cols-3 @xl:grid-cols-5">
            <ThemeChoices
              entries={offered}
              owns={owns}
              value={worn === undefined ? look.themeId : `${OWN}${worn.own.id}`}
              dark={dark}
              accent={look.accent}
              onChange={choose}
            />
            <OwnThemeTile
              themes={ownThemes}
              own={worn?.own ?? null}
              offered={offered}
              set={set}
              onRefused={setRefused}
              className={THEME_PICTURE}
            />
          </div>
          <FieldError className="pt-3">{refused}</FieldError>
          {failedHint}
        </SettingsBlock>
        <ModeRow
          value={look.mode}
          theme={theme}
          accent={accent}
          own={worn?.paint}
          onChange={set.mode}
        />
        <AccentRow
          theme={theme}
          dark={dark}
          value={accent}
          own={worn?.paint?.[dark ? "dark" : "light"]["--ui-accent"]}
          onChange={set.accent}
        />
        <TextSizeRow value={look.textSize} stage={stage} onChange={set.textSize} />
        <OwnThemeRow
          themes={ownThemes}
          own={worn?.own ?? null}
          base={theme}
          look={worn?.look ?? null}
          set={set}
        />
      </SettingsCard>
      <Background setImage={set.image} setSettings={set.background} undone={undone}>
        {clarityRow}
      </Background>
      <FontsCard look={look} set={set} theme={theme} dropFonts={dropFonts} />
      <SettingsFold id="appearance-more" title={S.settingsPage.more} holds={T.more}>
        <SettingsCard>
          <TerminalRow value={look.terminalMode} dark={dark} onChange={set.terminalMode} />
        </SettingsCard>
        <ThemePacks />
      </SettingsFold>
    </>
  );
}
