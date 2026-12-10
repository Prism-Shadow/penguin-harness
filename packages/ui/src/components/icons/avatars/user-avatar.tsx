/**
 * An account's avatar, wherever it is drawn: a navigation row, a collapsed rail's trigger, an
 * account menu's header, a profile page's preview.
 *
 * Two states, one component. With an avatar stored it is that image, cropped to the circle;
 * without one it is the default person: the person glyph (`ICONS.user`) in the canvas colour on a
 * disc of the foreground colour — never a letter of the name. It is deliberately NOT the hashed
 * colour `AgentAvatar` draws its mascot in: an account is the one identity the viewer already
 * knows, so it does not need a colour to be told apart from its neighbours, and there is only
 * ever one of it on screen. Where several people stand side by side (a channel's members, a
 * company's principals) the name beside or over each avatar is what tells them apart.
 *
 * `size` is in pixels and the glyph's size is derived from it, rather than both coming from the
 * icon scale: the disc is a fixed box, and the glyph keeps its share of it at every rung.
 */
import type { CSSProperties, ReactNode } from "react";
import { GlyphIcon } from "../glyph-icon/glyph-icon";
import { ICONS } from "../icons";

/**
 * The sizes a user avatar is drawn at, named by the slot rather than by the number (the
 * `ICON_SIZE` convention). `tile` is what a navigation row, a rail and a menu header share — the
 * three must stay identical, because collapsing a sidebar swaps one for another and a changed
 * size would pop. `preview` is a profile page, where the avatar is the subject of its settings
 * row — one step above the row's controls, not a hero (40px; it was 64px until 2026-10-02).
 */
export const USER_AVATAR_SIZE = { tile: 28, preview: 40 } as const;

/** The glyph's share of the disc: large enough to read at 14px, inside the circle at every rung. */
const GLYPH_RATIO = 0.6;

export function UserAvatar({
  avatar,
  size = USER_AVATAR_SIZE.tile,
  className,
  children,
}: {
  /** Stored avatar as a URL (a data URL from a profile upload); absent, the default person is drawn. */
  avatar?: string;
  /** Edge length in pixels — pass a `USER_AVATAR_SIZE` rung. */
  size?: number;
  className?: string;
  /** Overlay slot, positioned against this disc: a trigger hangs its update dot here. */
  children?: ReactNode;
}) {
  const box: CSSProperties = { width: size, height: size };
  if (avatar !== undefined) {
    return (
      <span className={`relative block shrink-0 ${className ?? ""}`} style={box}>
        {/* object-cover, though a stored avatar is usually square already: one written by an API
            client rather than by a cropping upload must still fill the circle, not stretch into
            it. alt="" for the reason the default person is aria-hidden — see below. */}
        <img src={avatar} alt="" className="h-full w-full rounded-full object-cover" style={box} />
        {children}
      </span>
    );
  }
  return (
    <span
      // Decorative, like the image above: every anchor this sits in already names the account,
      // in its own accessible name or in the text beside it.
      aria-hidden
      data-default-avatar="user"
      className={`relative flex shrink-0 items-center justify-center rounded-full bg-fg text-canvas ${className ?? ""}`}
      style={box}
    >
      <GlyphIcon d={ICONS.user} size={Math.round(size * GLYPH_RATIO)} />
      {children}
    </span>
  );
}
