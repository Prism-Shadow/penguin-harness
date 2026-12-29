/**
 * The fonts on the Appearance page: one line that says what they are and how they look, and opens
 * the choices, a row of pictures for each of the three kinds: the theme's own face first, the bundled
 * ones, the reader's own once they have one, and the way to choose it (font-dialog.tsx).
 */
import { memo, useCallback, useEffect, useId, useState } from "react";
import {
  PictureChoice,
  PictureChoiceAdd,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
  cn,
} from "@prismshadow/penguin-kit";
import {
  BUNDLED_FONT_FAMILIES,
  FONT_CJK_OPTIONS,
  FONT_LATIN_OPTIONS,
  OWN_FONT,
  OWN_FONT_FACES,
  type OwnFont,
  type OwnFontKind,
} from "@prismshadow/penguin-kit/boot";
import { FONT_FOLLOWS_THEME, S, type ThemeEntry } from "@prismshadow/penguin-web/internal";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { BracesIcon, TypeIcon, TypeSquareIcon } from "kubai-icons-react/line";
import { FONT_SAMPLES, FontDialog } from "./font-dialog";
import type { Look, LookSetters } from "./lib/appearance-look";
import { isInstalled } from "./lib/font-check";
import { SettingsCard, SettingsRow, rowDescribedBy, type RowIcon } from "./settings-kit";
import { SettingsOpenRow } from "./settings-open-row";

/** The faces a kind of text has; the code font has only the theme's. */
const FACES: Record<OwnFontKind, ReadonlyArray<{ id: string; label: string }>> = {
  latin: FONT_LATIN_OPTIONS,
  cjk: FONT_CJK_OPTIONS,
  mono: [],
};

/**
 * A kind's choices: the theme's own face first, which is the default, then the bundled ones by their
 * proper names, the same in both languages.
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

const optionLabel = (choice: string): string | undefined =>
  [...FONT_LATIN_OPTIONS, ...FONT_CJK_OPTIONS].find(({ id }) => id === choice)?.label;

/** The families a choice is written in; what the reader's own face lacks, the theme's shows. */
function faceOf(kind: OwnFontKind, choice: string, themes: string): string {
  if (choice === OWN_FONT) return `"${OWN_FONT_FACES[kind].family}", "${themes}", system-ui`;
  if (choice === FONT_FOLLOWS_THEME) return `"${themes}", system-ui, sans-serif`;
  const label = optionLabel(choice);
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

/** Whether this device lacks an own font that is known by its name only. */
function useMissing(font: OwnFont | undefined): boolean {
  const name = font?.file === undefined ? font?.name : undefined;
  const [missing, setMissing] = useState<string | null>(null);
  useEffect(() => {
    if (name === undefined) return;
    let gone = false;
    void isInstalled(name).then((there) => !gone && setMissing(there ? null : name));
    return () => {
      gone = true;
    };
  }, [name]);
  return name !== undefined && missing === name;
}

const FaceRow = memo(function FaceRow({
  kind,
  icon,
  label,
  description,
  anchor,
  themeFont,
  ownFont,
  missing,
  value,
  onChange,
  onBring,
}: {
  kind: OwnFontKind;
  icon: RowIcon;
  label: string;
  description?: string | undefined;
  anchor: string;
  /** The family the theme itself brings. */
  themeFont: string;
  /** The reader's own, whether it shows or not. */
  ownFont: OwnFont | undefined;
  missing: boolean;
  value: string;
  onChange: (next: never) => void;
  onBring: (kind: OwnFontKind) => void;
}) {
  const id = useId();
  const choices: { value: string; label: string; note?: string | undefined }[] = fontChoices(
    FACES[kind],
  );
  choices[0]!.note = faceName(themeFont);
  if (ownFont !== undefined) {
    const note = missing ? S.settings.ownFont.missing : undefined;
    choices.push({ value: OWN_FONT, label: ownFont.name, note });
  }
  return (
    <div data-settings-anchor={anchor} className="scroll-mt-6">
      <SettingsRow icon={icon} label={label} labelId={id} description={description} rowId={id} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(6rem,40%),1fr))] gap-3 px-4 pt-1 pb-4">
        <PictureChoices<string>
          value={value}
          onValueChange={(next) => onChange(next as never)}
          aria-labelledby={id}
          aria-describedby={rowDescribedBy(id, { description })}
          className="contents"
        >
          {choices.map((option) => (
            <PictureChoice key={option.value} value={option.value}>
              <PictureChoiceMedia className="h-14">
                <span
                  className={cn(
                    "grid size-full place-items-center leading-none whitespace-nowrap",
                    kind === "mono" ? "text-lg" : "text-2xl",
                  )}
                  style={{ fontFamily: faceOf(kind, option.value, themeFont) }}
                >
                  {FONT_SAMPLES[kind]}
                </span>
              </PictureChoiceMedia>
              <PictureChoiceLabel>
                {option.label}
                {option.note !== undefined && <PictureChoiceNote>{option.note}</PictureChoiceNote>}
              </PictureChoiceLabel>
            </PictureChoice>
          ))}
        </PictureChoices>
        <PictureChoiceAdd aria-haspopup="dialog" onClick={() => onBring(kind)}>
          <PictureChoiceMedia className="h-14" />
          {S.settings.ownFont.choose}
        </PictureChoiceAdd>
      </div>
    </div>
  );
});

export function FontsCard({
  look,
  set,
  theme,
  dropFonts,
}: {
  look: Look;
  set: LookSetters;
  theme: ThemeEntry;
  dropFonts: (files: readonly string[]) => void;
}) {
  const [bringing, setBringing] = useState<OwnFontKind | null>(null);
  const bring = useCallback((kind: OwnFontKind) => setBringing(kind), []);
  const own = look.ownFonts;
  const missing = {
    latin: useMissing(own.latin),
    cjk: useMissing(own.cjk),
    mono: useMissing(own.mono),
  };
  const kinds = [
    {
      kind: "latin",
      value: look.fontLatin,
      onChange: set.fontLatin,
      themeFont: theme.fonts.sans,
      anchor: "latin-font",
      icon: TypeIcon,
      label: S.settings.fontLatin,
      description: undefined,
    },
    {
      kind: "cjk",
      value: look.fontCjk,
      onChange: set.fontCjk,
      themeFont: theme.fonts.cjk,
      anchor: "cjk-font",
      icon: TypeSquareIcon,
      label: S.settings.fontCjk,
      description: undefined,
    },
    {
      kind: "mono",
      value: look.fontMono,
      onChange: set.fontMono,
      themeFont: theme.fonts.mono,
      anchor: "code-font",
      icon: BracesIcon,
      label: S.settings.fontMono,
      description: S.settings.fontMonoInfo,
    },
  ] as const;
  const names = kinds.map(({ kind, value, themeFont }) => {
    if (value === "system") return S.settings.fontSystem;
    if (value === OWN_FONT && own[kind] !== undefined) return own[kind].name;
    if (value === FONT_FOLLOWS_THEME || value === OWN_FONT) return faceName(themeFont);
    return optionLabel(value) ?? value;
  });
  const all = [...new Set(names)].join(S.todo.listSeparator);
  const following = kinds.every(({ value }) => value === FONT_FOLLOWS_THEME);
  const lacking = kinds
    .filter(({ kind, value }) => value === OWN_FONT && missing[kind])
    .flatMap(({ kind }) => own[kind]?.name ?? []);
  return (
    <>
      <SettingsCard>
        <SettingsOpenRow
          id="appearance-fonts"
          anchor="fonts"
          icon={TypeIcon}
          label={S.settings.fonts}
          now={following ? S.settings.customize.themeFont(all) : all}
          status={
            lacking.length > 0 && S.settings.ownFont.lacking(lacking.join(S.todo.listSeparator))
          }
          sample={
            <span className="flex items-baseline gap-2 text-lg leading-none">
              {kinds.map(({ kind, value, themeFont }) => (
                <span
                  key={kind}
                  className={cn(kind === "mono" && "text-sm")}
                  style={{ fontFamily: faceOf(kind, value, themeFont) }}
                >
                  {FONT_SAMPLES[kind]}
                </span>
              ))}
            </span>
          }
          open={S.settings.customize.change}
          openLabel={S.settings.customize.changeFont(S.settings.fonts)}
        >
          {kinds.map((row) => (
            <FaceRow
              key={row.kind}
              {...row}
              ownFont={own[row.kind]}
              missing={missing[row.kind]}
              onBring={bring}
            />
          ))}
        </SettingsOpenRow>
      </SettingsCard>
      <DialogPresence when={bringing}>
        {(kind, presence) => (
          <FontDialog
            {...presence}
            kind={kind}
            themeFont={theme.fonts[kind === "latin" ? "sans" : kind]}
            ownFonts={own}
            onClose={() => setBringing(null)}
            onUse={(font) => {
              setBringing(null);
              set.ownFonts({ ...own, [kind]: font });
              ({ latin: set.fontLatin, cjk: set.fontCjk, mono: set.fontMono })[kind](OWN_FONT);
            }}
            onDeleted={dropFonts}
          />
        )}
      </DialogPresence>
    </>
  );
}
