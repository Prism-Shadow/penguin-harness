/**
 * Foundations › Icons › the app icon contact sheet: every artwork of the registry (the apps by app
 * id, our plugins by name, and the default app icon) in its three forms — the App Center's tile,
 * the sidebar's round mark and the bare line glyph — at 128, 64, 32, 20, 16 and 14 px (14 is a
 * sidebar row's disc), in the theme and colour scheme the gallery shows; then all of them at 20 px in greyscale, where two icons
 * that read alike by silhouette alone would show it. It is the icons' review surface: each is
 * checked here at every size before it ships.
 */
import {
  APP_ART,
  AppFaviconIcon,
  AppGlyphIcon,
  AppTileIcon,
  DEFAULT_APP_ART,
  pluginArtNames,
  pluginArtOf,
  type AppArt,
} from "@prismshadow/penguin-ui";
import { useGallery } from "../state";
import { BoardGroup } from "./shared";

/** The sizes every form is drawn at on the sheet, largest first. */
const SHEET_SIZES = [128, 64, 32, 20, 16, 14] as const;

/** Every artwork on the sheet: the apps, our plugins (prefixed), the default. */
function sheetEntries(): readonly { id: string; art: AppArt }[] {
  return [
    ...[...APP_ART].map(([id, art]) => ({ id, art })),
    ...pluginArtNames().map((name) => ({ id: `plugin:${name}`, art: pluginArtOf(name)! })),
    { id: "default", art: DEFAULT_APP_ART },
  ];
}

function FormCells({ form, art }: { form: "tile" | "favicon" | "bare"; art: AppArt }) {
  return (
    <>
      {SHEET_SIZES.map((px) => (
        <span key={px} className="gf-sheet-cell" style={{ width: Math.max(px, 20) }}>
          {form === "tile" ? (
            <AppTileIcon art={art} size={px} />
          ) : form === "favicon" ? (
            <AppFaviconIcon art={art} size={px} />
          ) : art.glyph !== undefined ? (
            <AppGlyphIcon glyph={art.glyph} size={px} />
          ) : null}
        </span>
      ))}
    </>
  );
}

export function AppIconSheet() {
  const { S } = useGallery();
  const entries = sheetEntries();
  return (
    <>
      {(["tile", "favicon", "bare"] as const).map((form) => (
        <BoardGroup
          key={form}
          title={`${S.foundations.appIconSheet} · ${S.foundations.appIconForm[form]}`}
          aside={S.foundations.appIconSheetAside(entries.length)}
        >
          <div className="gf-sheet" data-app-icon-sheet={form}>
            {entries.map(({ id, art }) => (
              <div key={id} className="gf-sheet-row">
                <span className="gf-caption gf-mono gf-sheet-name">{id}</span>
                <FormCells form={form} art={art} />
              </div>
            ))}
          </div>
        </BoardGroup>
      ))}
      <BoardGroup title={S.foundations.appIconGrey} aside={S.foundations.appIconGreyAside}>
        <div className="gf-sheet-grey" data-app-icon-sheet="grey">
          {entries.map(({ id, art }) => (
            <span key={id} className="gf-sheet-grey-cell" data-tooltip={id}>
              <AppTileIcon art={art} size={20} />
              <AppFaviconIcon art={art} size={20} />
            </span>
          ))}
        </div>
      </BoardGroup>
    </>
  );
}
