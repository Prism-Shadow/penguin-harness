/**
 * A third party's full-colour icon, filling the shape that holds it: the App Center's tile
 * (`AppTileIcon`) and the sidebar's round mark (`AppFaviconIcon`). Its maker drew it as a finished
 * icon, so it covers the whole box, cropped to it rather than letterboxed, and the shape — never
 * the picture — gives the outline. Over it lies the inset part of the shadow the shape casts (a
 * theme's top highlight), which a picture covering the box would otherwise hide, so the icon
 * wears the very material our drawings do. Where the picture is transparent the shape's own
 * fill (the white tile) shows through.
 *
 * It is an image from the URL the server serves it at, never markup put into the page. The
 * essentials are inline styles, so it draws the same on a host whose stylesheet does not scan
 * this package. The holder positions it (`position: relative`) and keeps what it does when the
 * picture fails to load (`onError`).
 */
import { useState, type CSSProperties } from "react";
import { AppArtSvg } from "./app-art-svg";
import { DEFAULT_APP_ART } from "./default-app-icon";

/** Where a colour icon is: an image the server serves, drawn as itself. */
export interface ColorIconSource {
  url: string;
}

const COVER: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
};

export function ColorIconPicture({
  icon,
  shadow,
  onError,
}: {
  icon: ColorIconSource;
  /** The shadow the holding shape casts: its inset part is drawn again over the picture. */
  shadow?: string;
  onError: () => void;
}) {
  // The caller keys this component by URL. Never start a second image for the placeholder.
  const [ready, setReady] = useState(false);
  return (
    <>
      {!ready && <AppArtSvg size="fill" art={DEFAULT_APP_ART} compact fraction={0.8} />}
      <img
        src={icon.url}
        alt=""
        aria-hidden
        draggable={false}
        decoding="async"
        loading="lazy"
        fetchPriority="low"
        onLoad={() => setReady(true)}
        data-app-color-icon=""
        onError={onError}
        style={{ ...COVER, opacity: ready ? 1 : 0, display: "block", objectFit: "cover" }}
      />
      {shadow && (
        <span
          aria-hidden
          style={{ ...COVER, borderRadius: "inherit", boxShadow: shadow, pointerEvents: "none" }}
        />
      )}
    </>
  );
}
