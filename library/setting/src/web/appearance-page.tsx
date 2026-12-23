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
import { memo, useId, useMemo, useRef, useState } from "react";
import {
  Button,
  ColorSwatch,
  ColorSwatches,
  InsetGroupLabel,
  Slider,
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
  type FontCjk,
  type FontLatin,
  type TerminalThemeMode,
  type TextSize,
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
 * drawn at the new size (`onDrag`); letting go, or an arrow key, sets it. The page grows or shrinks
 * under the hand then, so the slider's knob is kept where the hand left it.
 */
function TextSizeRow({
  value,
  onDrag,
  onChange,
}: {
  value: TextSize;
  onDrag: (next: TextSize) => void;
  onChange: (next: TextSize) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const hold = useHoldInPlace(box, "[data-slot=slider-thumb]");
  const [at, setAt] = useState<TextSize | null>(null);
  const shown = at ?? value;
  const sizeOf = (next: number | readonly number[]) =>
    TEXT_SIZES[typeof next === "number" ? next : (next[0] ?? 0)] ?? value;
  return (
    <SettingsRow
      anchor="text-size"
      icon={TextSizeIcon}
      label={S.settings.fontSize}
      labelId="appearance-size"
      // A line of its own before the room kept for the name would shorten it.
      className="@max-[630px]:*:data-[slot=item-actions]:max-w-[calc(100%-var(--spacing)*11)]! @max-[630px]:*:data-[slot=item-actions]:basis-full"
    >
      {/* In px and at the row's end, so it is as long and stands at the same place at every text
          size: letting go moves the knob, and with it the page, as little as can be. */}
      <div
        ref={box}
        className="flex max-w-full min-w-0 items-center justify-end gap-[12px] @max-[630px]:w-full"
      >
        <span aria-hidden className="text-xs @max-[14rem]:hidden">
          A
        </span>
        <div className="w-[234px] min-w-0">
          <Slider
            min={0}
            max={TEXT_SIZES.length - 1}
            step={1}
            value={[TEXT_SIZES.indexOf(shown)]}
            aria-label={S.settings.fontSize}
            getAriaValueText={(_text, index) => S.settings.textSizeNames[sizeOf(index)]}
            onValueChange={(next) => {
              setAt(sizeOf(next));
              onDrag(sizeOf(next));
            }}
            onValueCommitted={(next) => {
              const size = sizeOf(next);
              hold(() => {
                setAt(null);
                onChange(size);
              });
            }}
          />
        </div>
        <span aria-hidden className="text-xl leading-none @max-[14rem]:hidden">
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
}

export function AppearancePage() {
  const { dark, theme, appliedTheme, themePackFailed, retryThemePack } = useTheme();
  const { look, set, changed, undo } = useLook();
  const { locale } = useLocale();
  const { user } = useAuth();
  const packs = useThemePackList().value ?? [];
  const stage = useRef<HTMLDivElement>(null);
  // Another language draws the whole app anew (state/locale.tsx).
  const latinFaces = useMemo(() => fontChoices(FONT_LATIN_OPTIONS), []);
  const cjkFaces = useMemo(() => fontChoices(FONT_CJK_OPTIONS), []);
  const px = (size: TextSize) => Number.parseInt(TEXT_SIZE_PX[size], 10);

  const offered = themeEntries(packs).filter((entry) => entry.loadable);
  const swatches = accentSwatches(theme, dark);
  const accent = effectiveAccent(theme, look.accent);
  const modes: ReadonlyArray<{ value: ThemeMode; label: string }> = [
    { value: "light", label: S.settings.themeLight },
    { value: "dark", label: S.settings.themeDark },
    { value: "system", label: S.settings.followSystem },
  ];
  // Follow-the-app first: it is the default, and the pinned modes are the opt-out.
  const terminals: ReadonlyArray<{ value: TerminalThemeMode; label: string; dark: boolean }> = [
    { value: "app", label: S.settings.followAppTheme, dark },
    { value: "light", label: S.settings.themeLight, dark: false },
    { value: "dark", label: S.settings.themeDark, dark: true },
  ];
  // While the chosen pack's stylesheet is not in, the row says what shows instead.
  const failedHint =
    themePackFailed === null ? undefined : (
      <p role="alert" className="pt-3 text-sm text-destructive">
        {S.settings.themePackFailed(
          themeName(theme, locale),
          themeName(shownTheme(appliedTheme.id, packs), locale),
        )}{" "}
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
          onClick={() => {
            try {
              undo();
            } catch {
              toastError(S.settings.background.storageError);
            }
          }}
        >
          <Undo2Icon />
          {S.settings.undoChanges}
        </Button>
      </SettingsActions>
      <InsetGroupLabel className="-mb-4">{S.settings.preview.title}</InsetGroupLabel>
      <AppearancePreview
        label={S.settings.preview.describe({
          theme: themeName(shownTheme(appliedTheme.id, packs), locale),
          dark,
          accent: S.settings.accentNames[accent] ?? accent,
          size: S.settings.textSizeNames[look.textSize],
        })}
        stage={stage}
      />
      <SettingsCard title={<span id="appearance-theme">{S.settings.theme}</span>}>
        <SettingsBlock anchor="theme" className="py-4">
          <PictureChoices
            value={look.themeId}
            onChange={set.themeId}
            labelledBy="appearance-theme"
            className="grid-cols-2 @[34rem]:grid-cols-4"
          >
            {offered.map((entry) => (
              <PictureChoice
                key={entry.id}
                value={entry.id}
                name={themeName(entry, locale)}
                className="h-28"
              >
                <WindowPicture
                  theme={entry}
                  dark={dark}
                  accent={effectiveAccent(entry, look.accent)}
                />
              </PictureChoice>
            ))}
          </PictureChoices>
          {failedHint}
        </SettingsBlock>
        <SettingsRow
          anchor="color-mode"
          icon={ContrastIcon}
          label={S.settings.colorMode}
          labelId="appearance-mode"
        >
          <PictureChoices
            value={look.mode}
            onChange={set.mode}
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
        {/* The swatches are the active theme's own; a stored preset it does not list is shown
            as the theme's own accent, which is what the page paints. */}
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
              value={accent}
              onValueChange={(next) => {
                const hit = swatches.find((swatch) => swatch.value === next);
                if (hit !== undefined) set.accent(hit.value);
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
      </SettingsCard>
      <SettingsCard title={S.settingsPage.sections.text}>
        <TextSizeRow
          value={look.textSize}
          // Straight to the preview: nothing else on the page is drawn while the knob is held.
          onDrag={(next) =>
            stage.current?.style.setProperty("zoom", `${px(next) / px(look.textSize)}`)
          }
          onChange={(next) => {
            stage.current?.style.removeProperty("zoom");
            set.textSize(next);
          }}
        />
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
      <BackgroundControls setImage={set.image} setSettings={set.background} />
      <SettingsCard title={S.settingsPage.sections.terminal}>
        <SettingsRow
          anchor="terminal-theme"
          icon={SquareTerminalIcon}
          label={S.settings.terminalTheme}
          description={S.settings.terminalThemeInfo}
          labelId="appearance-terminal"
        >
          {(describedBy) => (
            <PictureChoices
              value={look.terminalMode}
              onChange={set.terminalMode}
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
      </SettingsCard>
      <SettingsCard title={S.settings.themePacks.title}>
        <SettingsLinkRow
          anchor="theme-packs"
          icon={PackageIcon}
          label={user?.isAdmin === true ? S.settings.themePacks.manage : S.settings.themePacks.view}
          description={S.settingsPage.scopeServer}
          to={settingsPath({ category: "appearance", sub: [THEME_PACKS_PAGE] })}
        />
      </SettingsCard>
    </>
  );
}
