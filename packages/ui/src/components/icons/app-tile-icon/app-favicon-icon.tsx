/**
 * An app's mark where it leads a row of the sidebar's app list: the app's artwork on a small
 * disc, the way a browser tab carries its site's favicon, sized to sit on the row's text line. It
 * is the App Center tile at a row's size — the same tile material (`appTileMaterial`), the same
 * artwork in its compact drawing (the `fine` layers drop out, `AppArtSvg`), the tile's tight
 * shadow (`--ui-app-tile-shadow-sm`) — so one app is the same tile and the same drawing in the App
 * Center and in the sidebar, and only the shape tells them apart. The disc is round in every
 * theme, Console's square corners included: the shape is the mark's.
 *
 * An app with no artwork wears the default app icon. One that brings a full-colour icon shows it
 * filling the disc under the disc's own shadow, as on its tile (`ColorIconPicture`); one that
 * brings a monochrome SVG instead (or whose colour icon fails to load) shows that image in white on
 * the saturated tile its key picks, as on its tile (`markTileOf`).
 *
 * The disc keeps its colour on the selected row, whose own fill says which app is on screen; a
 * row that does not open dims it with the rest of the row.
 */
import { AppIconFace, APP_FAVICON_ART_FRACTION, type AppTileIconProps } from "./app-tile-icon";

export { APP_FAVICON_ART_FRACTION };

export function appFaviconArtPx(size: number): number {
  return Math.round(size * APP_FAVICON_ART_FRACTION);
}

export type AppFaviconIconProps = AppTileIconProps & { size: number };

export function AppFaviconIcon(props: AppFaviconIconProps) {
  return <AppIconFace {...props} disc />;
}
