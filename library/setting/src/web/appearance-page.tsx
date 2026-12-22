/**
 * Settings › Appearance: how the app looks, and nothing else — theme, light or dark, accent,
 * background, text size and faces, the terminal's theme, and the theme packs this server offers.
 * Everything applies on the spot and follows the account, so there is no Save. (How chats show
 * their work and the launcher moved to General; the tray icon to This device.)
 *
 * The theme row offers the built-in packs and then the packs an admin imported on this server:
 * the built-ins alone are segments, and once imported packs join it is a select, since a pack's
 * name is whatever its author chose. The terminal keeps its own row because plenty of people pin
 * a dark terminal inside a light app; it follows the app unless pinned.
 */
import { useRef, type Ref } from "react";
import {
  Button,
  ColorSwatch,
  ColorSwatches,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import { FONT_CJK_OPTIONS, FONT_LATIN_OPTIONS, TEXT_SIZES } from "@prismshadow/penguin-ui/boot";
import {
  S,
  useThemePackList,
  useLocale,
  accentSwatches,
  useTheme,
  type FontCjk,
  type FontLatin,
  type TerminalThemeMode,
  type TextSize,
  type ThemeMode,
  shownTheme,
  themeEntries,
  themeName,
  FONT_FOLLOWS_THEME,
  effectiveAccent,
} from "@prismshadow/penguin-web/internal";
import { BackgroundControls } from "./background-controls";
import { ThemePacksSection } from "./theme-packs-section";
import {
  ContrastIcon,
  DropletIcon,
  SquareTerminalIcon,
  SwatchBookIcon,
  TextSizeIcon,
  TypeIcon,
  TypeSquareIcon,
} from "kubai-icons-react/line";
import { useHoldInPlace } from "./lib/hold-in-place";
import { SettingsCard, SettingsRow, SettingsSelectRow } from "./settings-kit";

/** A Segmented over labelled choices: one chip per option, named by the row it sits in. */
function Choices<T extends string>({
  labelledBy,
  describedBy,
  options,
  value,
  onChange,
  ref,
  className,
}: {
  /** The id of the Field's label, which names the group. */
  labelledBy: string;
  /** The row's lines (`aria-describedby`), from SettingsRow's function child. */
  describedBy: string | undefined;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  ref?: Ref<HTMLDivElement>;
  className?: string;
}) {
  return (
    <Segmented
      {...(ref !== undefined ? { ref } : {})}
      className={className}
      aria-labelledby={labelledBy}
      {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
      value={value}
      onValueChange={(next) => {
        const hit = options.find((option) => option.value === next);
        if (hit !== undefined) onChange(hit.value);
      }}
    >
      {options.map((option) => (
        <SegmentedItem key={option.value} value={option.value}>
          {option.label}
        </SegmentedItem>
      ))}
    </Segmented>
  );
}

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

export function AppearancePage() {
  const {
    mode,
    setMode,
    themeId,
    setThemeId,
    textSize,
    setTextSize,
    fontLatin,
    setFontLatin,
    fontCjk,
    setFontCjk,
    accent,
    setAccent,
    terminalMode,
    setTerminalMode,
    dark,
    theme,
    appliedTheme,
    themePackFailed,
    retryThemePack,
  } = useTheme();
  const { locale } = useLocale();
  const packs = useThemePackList().value ?? [];
  const sizes = useRef<HTMLDivElement>(null);
  const hold = useHoldInPlace(sizes);

  const themeOptions: ReadonlyArray<{ value: ThemeMode; label: string }> = [
    { value: "light", label: S.settings.themeLight },
    { value: "dark", label: S.settings.themeDark },
    { value: "system", label: S.settings.followSystem },
  ];
  // Follow-the-app first: it is the default, and the pinned modes are the opt-out.
  const terminalThemeOptions: ReadonlyArray<{ value: TerminalThemeMode; label: string }> = [
    { value: "app", label: S.settings.followAppTheme },
    { value: "light", label: S.settings.themeLight },
    { value: "dark", label: S.settings.themeDark },
  ];
  const offered = themeEntries(packs).filter((entry) => entry.loadable);
  /** Only the built-in themes are offered: the row is segments. */
  const builtinOnly = offered.every((entry) => entry.builtin);
  const themeIdOptions = offered.map((entry) => ({
    value: entry.id,
    label: themeName(entry, locale),
  }));
  // While the chosen pack's stylesheet is not in, the row says what shows instead.
  const failedHint =
    themePackFailed === null ? undefined : (
      <>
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
      </>
    );
  const textSizeOptions: ReadonlyArray<{ value: TextSize; label: string }> = TEXT_SIZES.map(
    (size) => ({ value: size, label: S.settings.textSizeNames[size] }),
  );

  return (
    <>
      <SettingsCard title={S.settings.theme}>
        {builtinOnly ? (
          <SettingsRow
            anchor="theme"
            icon={SwatchBookIcon}
            label={S.settings.theme}
            description={S.settings.themeInfo}
            labelId="appearance-theme"
            error={failedHint}
          >
            {(describedBy) => (
              <Choices
                describedBy={describedBy}
                labelledBy="appearance-theme"
                options={themeIdOptions}
                value={themeId}
                onChange={setThemeId}
              />
            )}
          </SettingsRow>
        ) : (
          <SettingsSelectRow
            id="appearance-theme-select"
            anchor="theme"
            icon={SwatchBookIcon}
            label={S.settings.theme}
            description={S.settings.themeInfo}
            value={themeId}
            options={themeIdOptions}
            onChange={setThemeId}
            error={failedHint}
          />
        )}
        <SettingsRow
          anchor="color-mode"
          icon={ContrastIcon}
          label={S.settings.colorMode}
          description={S.settingsPage.hints.colorMode}
          labelId="appearance-mode"
        >
          {(describedBy) => (
            <Choices
              describedBy={describedBy}
              labelledBy="appearance-mode"
              options={themeOptions}
              value={mode}
              onChange={setMode}
            />
          )}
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
              value={effectiveAccent(theme, accent)}
              onValueChange={(next) => {
                const hit = accentSwatches(theme, dark).find((swatch) => swatch.value === next);
                if (hit !== undefined) setAccent(hit.value);
              }}
            >
              {accentSwatches(theme, dark).map((swatch) => (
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
      <BackgroundControls />
      <SettingsCard title={S.settingsPage.sections.text} description={S.settings.fontsInfo}>
        <SettingsRow
          anchor="text-size"
          icon={TextSizeIcon}
          label={S.settings.fontSize}
          description={S.settingsPage.hints.textSize}
          labelId="appearance-size"
        >
          {(describedBy) => (
            <Choices
              describedBy={describedBy}
              labelledBy="appearance-size"
              options={textSizeOptions}
              value={textSize}
              onChange={(next) => hold(() => setTextSize(next))}
              ref={sizes}
              // As wide as its largest size needs, at every size (px, not rem): the next option
              // is where the pointer left it.
              className="w-[336px]"
            />
          )}
        </SettingsRow>
        <SettingsSelectRow<FontLatin>
          anchor="fonts"
          icon={TypeIcon}
          label={`${S.settings.fonts} · ${S.settings.fontLatin}`}
          description={S.settingsPage.hints.fontLatin}
          value={fontLatin}
          options={fontChoices(FONT_LATIN_OPTIONS)}
          onChange={setFontLatin}
        />
        <SettingsSelectRow<FontCjk>
          icon={TypeSquareIcon}
          label={`${S.settings.fonts} · ${S.settings.fontCjk}`}
          description={S.settingsPage.hints.fontCjk}
          value={fontCjk}
          options={fontChoices(FONT_CJK_OPTIONS)}
          onChange={setFontCjk}
        />
      </SettingsCard>
      <SettingsCard title={S.settingsPage.sections.terminal}>
        <SettingsRow
          anchor="terminal-theme"
          icon={SquareTerminalIcon}
          label={S.settings.terminalTheme}
          description={S.settingsPage.hints.terminalTheme}
          labelId="appearance-terminal"
        >
          {(describedBy) => (
            <Choices
              describedBy={describedBy}
              labelledBy="appearance-terminal"
              options={terminalThemeOptions}
              value={terminalMode}
              onChange={setTerminalMode}
            />
          )}
        </SettingsRow>
      </SettingsCard>
      <ThemePacksSection />
    </>
  );
}
