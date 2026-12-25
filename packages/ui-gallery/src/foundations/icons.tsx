/**
 * Foundations › Icons: every icon of the shared registry (read from its source, see
 * lib/icon-registry.ts) drawn by the package's own renderer, `GlyphIcon`, grouped by the file that
 * declares it, after the size rungs of `ICON_SIZE`, and then the app icons (the App Center's
 * tile, the sidebar's round mark and the bare glyph every other surface draws, each at the sizes
 * it is drawn at; the App Center's home screen over the same apps' sidebar marks; the default app
 * icon in each form; a third party's full-colour icon and its monochrome mark in each form; and
 * the contact sheet of every artwork, app-icon-sheet.tsx) and the marks
 * drawn as components.
 * Each registry glyph and each mark is drawn in every icon set and the theme shows its own, so
 * switching the theme switches the set: Primer's line drawings, Frost's line drawings with their
 * duotone bodies, Console's pixel drawings. A path declared under several names shows once,
 * marked with its count; a fragment the entries are composed from is not a glyph and stays a line.
 */
import type { ReactElement } from "react";
import {
  APP_ART,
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
  ICON_SIZE,
  PlusIcon,
  UploadIcon,
} from "@prismshadow/penguin-ui";
import { WEB_ICON_SIZES, WEB_ICONS } from "../sources";
import { useGallery } from "../state";
import { AppIconSheet } from "./app-icon-sheet";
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
 * The App Center's home screen as the registry draws it: the system apps, the browser and the
 * terminal among them, and the workbenches our plugins ship — about half on a saturated tile with
 * a white object, half on the white tile with a vivid one.
 */
const APP_GRID = [
  "models",
  "plugins",
  "machines",
  "usage",
  "rsi-workbench/benchmark",
  "tasks",
  "terminal",
  "builtin-browser",
  "use-bento-slides/slides",
  "multimodal-tools/images",
  "penguin-support/support",
  "memory",
] as const;

/** The artwork of a home screen's app. */
const gridArt = (id: string) => APP_ART.get(id)!;

/** An SVG as the server serves an icon: an image by URL, here the file's own text. */
const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/**
 * A third party's full-colour icon (`colorIcon`), drawn by its maker to fill a tile: full bleed,
 * the shape rounds it.
 */
const THIRD_PARTY_COLOR = {
  url: svgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#2f80ed"/><stop offset="1" stop-color="#7dd3fc"/>' +
      "</linearGradient></defs>" +
      '<rect width="64" height="64" fill="url(#s)"/>' +
      '<circle cx="45" cy="19" r="8" fill="#fde68a"/>' +
      '<path d="M0 50 18 34l12 10 14-14 20 18v16H0z" fill="#166534"/>' +
      '<path d="M0 56 22 44l14 8 12-6 16 8v10H0z" fill="#22c55e"/></svg>',
  ),
};

/** The same app's monochrome mark (`icon`), in currentColor. */
const THIRD_PARTY_MARK = {
  url: svgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="16" cy="8" r="2.5"/><path d="M3 19l6-7 4 4 3-3 5 6z"/></svg>',
  ),
  tint: true,
};

/** A third-party app that brings a colour icon, and one that brings only its mark. */
const THIRD_PARTY_APPS = [
  { id: "acme/peaks", color: true },
  { id: "acme/trails", color: false },
] as const;

/** The app every form row shows. */
const FORM_APP = "rsi-workbench/benchmark";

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
                    <AppTileIcon art={gridArt(FORM_APP)} size={px} />
                  ) : form === "favicon" ? (
                    <AppFaviconIcon art={gridArt(FORM_APP)} size={px} />
                  ) : (
                    <AppGlyphIcon glyph={gridArt(FORM_APP).glyph} size={px} />
                  )}
                  <span className="gf-caption gf-mono">{px}</span>
                </span>
              ))}
            </div>
          ))}
          <div className="gf-app-grid">
            {APP_GRID.map((id) => (
              <span key={id} className="gf-icon-size">
                <AppTileIcon art={gridArt(id)} />
                <span className="gf-caption gf-mono gf-icon-name">{id}</span>
              </span>
            ))}
          </div>
          <div className="gf-icon-sizes">
            {APP_GRID.map((id) => (
              <AppFaviconIcon key={id} art={gridArt(id)} size={ICON_SIZE.navRow} />
            ))}
          </div>
          {/* The default app icon, in each form: an app that brings no artwork of its own. */}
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
          {/* A third party's two icons: its full-colour one fills the tile and the disc; its
              monochrome mark sits in white on a saturated tile; the bare form draws neither. */}
          {THIRD_PARTY_APPS.map(({ id, color }) => (
            <div key={id} className="gf-icon-sizes" data-app-icon-board="third-party">
              <span className="gf-caption gf-app-tile-state">
                {color ? S.foundations.appIconColor : S.foundations.appIconMono}
              </span>
              <span className="gf-icon-size">
                <AppTileIcon
                  appId={id}
                  image={THIRD_PARTY_MARK}
                  colorImage={color ? THIRD_PARTY_COLOR : null}
                />
                <span className="gf-caption">{S.foundations.appIconForm.tile}</span>
              </span>
              <span className="gf-icon-size">
                <AppTileIcon
                  appId={id}
                  image={THIRD_PARTY_MARK}
                  colorImage={color ? THIRD_PARTY_COLOR : null}
                  size={20}
                />
                <span className="gf-caption gf-mono">20</span>
              </span>
              <span className="gf-icon-size">
                <AppFaviconIcon
                  appId={id}
                  image={THIRD_PARTY_MARK}
                  colorImage={color ? THIRD_PARTY_COLOR : null}
                  size={ICON_SIZE.navRow}
                />
                <span className="gf-caption">{S.foundations.appIconForm.favicon}</span>
              </span>
              <span className="gf-icon-size">
                <AppGlyphIcon size={ICON_SIZE.launcherEntry} />
                <span className="gf-caption">{S.foundations.appIconForm.bare}</span>
              </span>
            </div>
          ))}
        </div>
      </BoardGroup>
      <AppIconSheet />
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
