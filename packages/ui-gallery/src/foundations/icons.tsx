/**
 * Foundations › Icons: every icon of the shared registry (read from its source, see
 * lib/icon-registry.ts) drawn by the package's own renderer, `GlyphIcon`, grouped by the file that
 * declares it, after the size rungs of `ICON_SIZE`, and then the app icons (the App Center's
 * tile, the sidebar's round mark and the bare glyph every other surface draws, each at the sizes
 * it is drawn at; a home screen of twelve apps over the same apps' sidebar marks; and the default
 * app icon in each form) and the marks drawn as components.
 * Each registry glyph and each mark is drawn in every icon set and the theme shows its own, so
 * switching the theme switches the set: Primer's line drawings, Frost's line drawings with their
 * duotone bodies, Console's pixel drawings. A path declared under several names shows once,
 * marked with its count; a fragment the entries are composed from is not a glyph and stays a line.
 */
import type { ReactElement } from "react";
import {
  APP_ICON_PX,
  CheckIcon,
  Chevron,
  ChevronDown,
  CloseIcon,
  DownloadIcon,
  AppFaviconIcon,
  AppGlyphIcon,
  AppTileIcon,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  PlusIcon,
  UploadIcon,
  type AppHue,
  type AppInk,
} from "@prismshadow/penguin-ui";
import { WEB_ICON_SIZES, WEB_ICONS } from "../sources";
import { useGallery } from "../state";
import { BoardGroup } from "./shared";

/** The marks drawn as components, by the key the icon sets name them under. */
const MARKS: readonly { key: string; mark: ReactElement }[] = [
  { key: "caret", mark: <ChevronDown size={16} /> },
  { key: "check", mark: <CheckIcon size={16} /> },
  { key: "plus", mark: <PlusIcon size={16} /> },
  { key: "download", mark: <DownloadIcon size={16} /> },
  { key: "upload", mark: <UploadIcon size={16} /> },
  { key: "close", mark: <CloseIcon size={16} /> },
  { key: "chevron", mark: <Chevron open={false} size={16} /> },
];

/**
 * A home screen of twelve apps, as the Web App's app marks assign them: most on a light neutral
 * tile with the glyph in colour, two on graphite, and three on a saturated tile — one per accent
 * hue — with a white glyph.
 */
const APP_GRID: readonly { d: string; hue: AppHue; ink: AppInk }[] = [
  { d: ICONS.rectangleCheck, hue: "white", ink: "blue" },
  { d: ICONS.penLine, hue: "silver", ink: "amber" },
  { d: ICONS.bubbleLines, hue: "green", ink: "green" },
  { d: ICONS.eye, hue: "white", ink: "graphite" },
  { d: ICONS.barChart, hue: "white", ink: "green" },
  { d: ICONS.monitor, hue: "blue", ink: "blue" },
  { d: ICONS.calendar, hue: "white", ink: "red" },
  { d: ICONS.bookOpen, hue: "silver", ink: "blue" },
  { d: ICONS.microphone, hue: "graphite", ink: "graphite" },
  { d: ICONS.dollarCircle, hue: "silver", ink: "green" },
  { d: ICONS.gauge, hue: "amber", ink: "amber" },
  { d: ICONS.puzzle, hue: "graphite", ink: "graphite" },
];

/** Each form of an app icon and the sizes it is drawn at. */
const APP_ICON_FORMS = [
  // The App Center: the grid, a settings row, the folder dialog's row.
  { form: "tile", sizes: [APP_ICON_PX, 36, ICON_SIZE.navRow] },
  // The sidebar's app rows: a favicon's circle on the row's text line.
  { form: "favicon", sizes: [ICON_SIZE.navRow] },
  // Everywhere else: the launcher's fan, a dock's tab and "+" row.
  { form: "bare", sizes: [ICON_SIZE.launcherEntry, ICON_SIZE.inlineGlyph] },
] as const;

export function IconsBoard() {
  const { S } = useGallery();
  const sources = [...new Set(WEB_ICONS.map((icon) => icon.sources[0] ?? ""))];
  const sample =
    WEB_ICONS.find((icon) => icon.names.includes("ICONS.gear"))?.d ?? WEB_ICONS[0]?.d ?? "";
  return (
    <div className="gf-board">
      <BoardGroup
        title={S.foundations.iconSizes}
        aside={S.foundations.iconRegistry(WEB_ICONS.length, sources.length)}
      >
        <div className="gf-icon-sizes">
          {WEB_ICON_SIZES.map(({ name, px }) => (
            <span key={name} className="gf-icon-size">
              <GlyphIcon d={sample} size={px} />
              <span className="gf-caption gf-mono">
                {name} {px}
              </span>
            </span>
          ))}
        </div>
      </BoardGroup>
      {sources.map((source) => {
        const icons = WEB_ICONS.filter((icon) => icon.sources[0] === source);
        return (
          <BoardGroup
            key={source}
            title={<span className="gf-mono">{source}</span>}
            aside={icons.length}
          >
            <div className="gf-icon-grid">
              {icons.map((icon) => (
                <span
                  key={icon.d}
                  className="gf-icon"
                  data-tooltip={`${icon.names.join("\n")}\n— ${icon.sources.join(", ")}`}
                >
                  <GlyphIcon d={icon.d} size={16} />
                  <span className="gf-caption gf-mono gf-icon-name">
                    {icon.names[0]?.replace(/_ICONS?$/, "").replace(/^(?:[A-Z_]+_)?ICONS\./, "")}
                  </span>
                  {icon.names.length > 1 && (
                    <span
                      className="gf-caption gf-icon-dupes"
                      data-tooltip={S.foundations.duplicateNames}
                    >
                      ×{icon.names.length}
                    </span>
                  )}
                </span>
              ))}
            </div>
          </BoardGroup>
        );
      })}
      <BoardGroup title={S.foundations.appIcons} aside={S.foundations.appIconsAside}>
        <div className="gf-app-tiles">
          {APP_ICON_FORMS.map(({ form, sizes }) => (
            <div key={form} className="gf-icon-sizes">
              <span className="gf-caption gf-app-tile-state">
                {S.foundations.appIconForm[form]}
              </span>
              {sizes.map((px) => (
                <span key={px} className="gf-icon-size">
                  {form === "tile" ? (
                    <AppTileIcon glyph={ICONS.gauge} hue="white" ink="amber" size={px} />
                  ) : form === "favicon" ? (
                    <AppFaviconIcon glyph={ICONS.gauge} hue="white" ink="amber" size={px} />
                  ) : (
                    <AppGlyphIcon glyph={ICONS.gauge} size={px} />
                  )}
                  <span className="gf-caption gf-mono">{px}</span>
                </span>
              ))}
            </div>
          ))}
          <div className="gf-app-grid">
            {APP_GRID.map(({ d, hue, ink }, i) => (
              <span key={d} className="gf-icon-size">
                <AppTileIcon glyph={d} hue={hue} ink={ink} />
                <span className="gf-caption">{S.foundations.appTileNames[i]}</span>
              </span>
            ))}
          </div>
          <div className="gf-icon-sizes">
            {APP_GRID.map(({ d, hue, ink }) => (
              <AppFaviconIcon key={d} glyph={d} hue={hue} ink={ink} size={ICON_SIZE.navRow} />
            ))}
          </div>
          {/* The default app icon, in each form: an app that brings no glyph of its own. */}
          <div className="gf-icon-sizes" data-app-icon-board="default">
            <span className="gf-caption gf-app-tile-state">{S.foundations.appIconDefault}</span>
            <span className="gf-icon-size">
              <AppTileIcon />
              <span className="gf-caption">{S.foundations.appIconForm.tile}</span>
            </span>
            <span className="gf-icon-size">
              <AppTileIcon size={36} />
              <span className="gf-caption gf-mono">36</span>
            </span>
            <span className="gf-icon-size">
              <AppFaviconIcon size={ICON_SIZE.navRow} />
              <span className="gf-caption">{S.foundations.appIconForm.favicon}</span>
            </span>
            <span className="gf-icon-size">
              <AppGlyphIcon size={ICON_SIZE.launcherEntry} />
              <span className="gf-caption">{S.foundations.appIconForm.bare}</span>
            </span>
          </div>
        </div>
      </BoardGroup>
      <BoardGroup title={S.foundations.iconMarks} aside={MARKS.length}>
        <div className="gf-icon-grid">
          {MARKS.map(({ key, mark }) => (
            <span key={key} className="gf-icon">
              {mark}
              <span className="gf-caption gf-mono gf-icon-name">{key}</span>
            </span>
          ))}
        </div>
      </BoardGroup>
    </div>
  );
}
