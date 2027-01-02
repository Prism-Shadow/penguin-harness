/** App icons as the product draws them: the artwork of an app it ships, and a tile for a new one. */
import type { ReactNode } from "react";
import { AppIconShape } from "../../../ui/src/components/icons/app-icon-shape/app-icon-shape";
import { AppTileIcon } from "../../../ui/src/components/icons/app-tile-icon/app-tile-icon";
import { appArtOf } from "../../../ui/src/components/icons/app-tile-icon/app-art-registry";
import { appTileMaterial } from "../../../ui/src/components/icons/app-tile-icon/app-tile-material";
import type { MarkTile } from "../../../ui/src/components/icons/app-tile-icon/mark-tile";
import "./app-mark.css";

/** The icon of an app the product ships, by its App Center id. */
export function AppMark({ app, size }: { app: string; size: number }) {
  const art = appArtOf(app);
  if (art === undefined) throw new Error(`no app art for ${app}`);
  return <AppTileIcon art={art} size={size} className="app-mark" />;
}

/** The tile of an app an agent made: a white mark on one of the tiles the product gives such apps. */
export function MadeAppMark({
  tile,
  size,
  children,
}: {
  tile: MarkTile;
  size: number;
  children: ReactNode;
}) {
  return (
    <AppIconShape
      size={size}
      aria-hidden
      className="app-mark flex items-center justify-center"
      style={{ ...appTileMaterial(tile), boxShadow: "var(--ui-app-tile-shadow)" }}
    >
      {children}
    </AppIconShape>
  );
}
