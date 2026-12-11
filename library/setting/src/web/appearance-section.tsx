/**
 * Appearance page: the look-and-feel preferences. Theme, light or dark, accent, text size and
 * font pairing come first, since each restyles the whole app. Everything applies on the spot
 * (the theme store persists per browser), so there is no Save button. The theme row offers the
 * built-in packs and then the packs an admin imported on this server; the theme packs themselves
 * are listed, exported, imported and removed in their own group at the foot of the page
 * (theme-packs-section.tsx). The terminal keeps its
 * own theme row because plenty of people pin a dark terminal inside a light app; it follows
 * the app unless pinned (see TerminalThemeMode). The workbench launcher's row is here rather
 * than with the chat's own settings because it is the same kind of choice: whether a piece of
 * chrome is drawn. The tool short-name row is here for the same reason — it changes how a
 * tool call is spelled on screen, never what runs. So is the tray-icon row, the one piece of
 * chrome here that is not drawn by this page at all: it is the desktop shell's, and only the
 * shell's own window may reach it (see isDesktopShellWindow), so the row is absent in a
 * browser.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Button,
  ColorSwatch,
  ColorSwatches,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  Label,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import { FONT_CJK_OPTIONS, FONT_LATIN_OPTIONS, TEXT_SIZES } from "@prismshadow/penguin-ui/boot";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  isDesktopShellWindow,
  useThemePackList,
  useInstantSetting,
  useAuth,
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
  THEME_PACKS_OFFERED,
  effectiveAccent,
} from "@prismshadow/penguin-web/internal";
import {
  launcherHiddenVersion,
  readLauncherHidden,
  subscribeLauncherHidden,
  writeLauncherHidden,
} from "@prismshadow/penguin-web/internal-hub";
import { BackgroundControls } from "./background-controls";
import { ThemePacksSection } from "./theme-packs-section";
import { ChoiceSelect, SettingsSection, SwitchField } from "./settings-kit";

/** A Segmented over labelled choices: one chip per option, named by the row it sits in. */
function Choices<T extends string>({
  labelledBy,
  options,
  value,
  onChange,
}: {
  /** The id of the Field's label, which names the group. */
  labelledBy: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <Segmented
      aria-labelledby={labelledBy}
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
 * The theme row's control. The built-in themes alone are segments, as they have always been. Once
 * the server offers imported packs the row is a select: a pack's name is whatever its author chose,
 * and segments that grow with each name and each pack overflow the row at phone width.
 */
function ThemePicker({
  options,
  segments,
  value,
  onChange,
}: {
  options: ReadonlyArray<{ value: string; label: string }>;
  /** Every option is a built-in theme. */
  segments: boolean;
  value: string;
  onChange: (next: string) => void;
}) {
  // One chip per built-in theme, on one line.
  if (segments) {
    return (
      <Choices labelledBy="appearance-theme" options={options} value={value} onChange={onChange} />
    );
  }
  return (
    <ChoiceSelect
      id="appearance-theme-select"
      aria-label={S.settings.theme}
      className="w-full sm:w-56"
      value={value}
      options={options}
      onChange={onChange}
    />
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

/** One of the two font selects, under the short visible name that tells the pair apart. */
function FontSelect<T extends string>({
  id,
  name,
  value,
  choices,
  onChange,
}: {
  id: string;
  name: string;
  value: T;
  choices: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {name}
      </Label>
      <ChoiceSelect
        id={id}
        aria-label={`${S.settings.fonts} · ${name}`}
        className="w-full"
        value={value}
        options={choices}
        onChange={onChange}
      />
    </div>
  );
}

export function AppearanceSection() {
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
    toolAliases,
    setToolAliases,
    activityDisplayMode,
    setActivityDisplayMode,
    dark,
    theme,
    appliedTheme,
    themePackFailed,
    retryThemePack,
  } = useTheme();
  const { locale } = useLocale();
  const packs = useThemePackList().value ?? [];
  // The fan's "hide launcher" entry writes the same preference, so this row follows it.
  useSyncExternalStore(subscribeLauncherHidden, launcherHiddenVersion);
  const launcherShown = !readLauncherHidden();
  const { desktopMode, sessionVia } = useAuth();
  const offersTrayIcon = isDesktopShellWindow({ desktopMode, sessionVia });
  // The shell owns this one, so it is fetched rather than read from a store. Anything the
  // shell has not told us — no push yet, a request that failed — reads as on, the shell's
  // own default, so the row never claims the icon is off while it is sitting in the tray.
  const [trayIcon, setTrayIcon] = useState(true);
  useEffect(() => {
    if (!offersTrayIcon) return;
    let live = true;
    void api.getDesktopTray().then(
      (res) => {
        if (live) setTrayIcon(res.status?.showTrayIcon ?? true);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [offersTrayIcon]);
  // Optimistic: the switch answers the click, and a refused write snaps it back — saying why,
  // rather than leaving the user to notice that the row disagrees with the click.
  const tray = useInstantSetting(trayIcon, async (next: boolean) => {
    await api.setDesktopTray({ showTrayIcon: next });
    setTrayIcon(next);
  });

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

  const groups = S.settings.appearanceGroups;

  return (
    <SettingsSection>
      <FieldSet>
        <FieldLegend>{groups.look}</FieldLegend>
        <FieldGroup>
          {THEME_PACKS_OFFERED && (
            <Field orientation="responsive" data-invalid={failedHint !== undefined || undefined}>
              <FieldLabel id="appearance-theme" info={S.settings.themeInfo}>
                {S.settings.theme}
              </FieldLabel>
              <ThemePicker
                options={themeIdOptions}
                segments={offered.every((entry) => entry.builtin)}
                value={themeId}
                onChange={setThemeId}
              />
              {failedHint !== undefined && <FieldError>{failedHint}</FieldError>}
            </Field>
          )}
          <Field orientation="responsive">
            <FieldLabel id="appearance-mode" info={S.settings.colorModeInfo}>
              {S.settings.colorMode}
            </FieldLabel>
            <Choices
              labelledBy="appearance-mode"
              options={themeOptions}
              value={mode}
              onChange={setMode}
            />
          </Field>
          {/* The swatches are the active theme's own; a stored preset it does not list is shown
              as the theme's own accent, which is what the page paints, and comes back with the
              theme that lists it. */}
          <Field orientation="responsive">
            <FieldLabel id="appearance-accent" info={S.settings.accentInfo}>
              {S.settings.accent}
            </FieldLabel>
            <ColorSwatches
              aria-labelledby="appearance-accent"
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
          </Field>
          <BackgroundControls />
        </FieldGroup>
      </FieldSet>
      <FieldSeparator />
      <FieldSet>
        <FieldLegend>{groups.text}</FieldLegend>
        <FieldGroup>
          <Field orientation="responsive">
            <FieldLabel id="appearance-size" info={S.settings.fontSizeInfo}>
              {S.settings.fontSize}
            </FieldLabel>
            <Choices
              labelledBy="appearance-size"
              options={textSizeOptions}
              value={textSize}
              onChange={setTextSize}
            />
          </Field>
          <Field>
            <FieldLabel info={S.settings.fontsInfo}>{S.settings.fonts}</FieldLabel>
            <div className="flex flex-col gap-3 sm:flex-row">
              <FontSelect<FontLatin>
                id="appearance-font-latin"
                name={S.settings.fontLatin}
                value={fontLatin}
                choices={fontChoices(FONT_LATIN_OPTIONS)}
                onChange={setFontLatin}
              />
              <FontSelect<FontCjk>
                id="appearance-font-cjk"
                name={S.settings.fontCjk}
                value={fontCjk}
                choices={fontChoices(FONT_CJK_OPTIONS)}
                onChange={setFontCjk}
              />
            </div>
          </Field>
        </FieldGroup>
      </FieldSet>
      <FieldSeparator />
      <FieldSet>
        <FieldLegend>{groups.chat}</FieldLegend>
        <FieldGroup>
          <Field orientation="responsive">
            <FieldLabel id="appearance-reasoning" info={S.settings.activityDisplayModeInfo}>
              {S.settings.activityDisplayMode}
            </FieldLabel>
            <Choices
              labelledBy="appearance-reasoning"
              options={[
                { value: "standard", label: S.settings.activityDisplayStandard },
                { value: "expanded", label: S.settings.activityDisplayExpanded },
                { value: "compact", label: S.settings.activityDisplayCompact },
              ]}
              value={activityDisplayMode}
              onChange={setActivityDisplayMode}
            />
          </Field>
          <Field orientation="responsive">
            <FieldLabel id="appearance-terminal" info={S.settings.terminalThemeInfo}>
              {S.settings.terminalTheme}
            </FieldLabel>
            <Choices
              labelledBy="appearance-terminal"
              options={terminalThemeOptions}
              value={terminalMode}
              onChange={setTerminalMode}
            />
          </Field>
          <SwitchField
            label={S.settings.toolAliases}
            info={S.settings.toolAliasesInfo}
            checked={toolAliases}
            onChange={setToolAliases}
          />
          <SwitchField
            label={S.settings.launcher}
            info={S.settings.launcherInfo}
            checked={launcherShown}
            onChange={(shown) => writeLauncherHidden(!shown)}
          />
          {offersTrayIcon && (
            <SwitchField
              label={S.settings.trayIcon}
              info={S.settings.trayIconInfo}
              checked={tray.value}
              onChange={(next) => void tray.set(next)}
              disabled={tray.busy}
            />
          )}
        </FieldGroup>
      </FieldSet>
      {THEME_PACKS_OFFERED && (
        <>
          <FieldSeparator />
          <ThemePacksSection />
        </>
      )}
    </SettingsSection>
  );
}
