/**
 * Identity-colour helpers: a deterministic tile colour family hashed from a stable key (FNV-1a →
 * hue). `AgentAvatar`'s palette slot is this hue, rounded (agent-palette.ts), and `ProviderLogo`
 * draws a user-defined provider group's generic glyph on this tile, so two groups stay told apart
 * by colour. No avatar draws a letter: each kind has its default glyph.
 *
 * The colour keys off an id rather than a name so it survives renames. The tile is a light
 * 14%-alpha tint with the mark as coloured ink rather than white on a solid fill: hsl(h 55% 27%)
 * in light and hsl(h 55% 77%) in dark, lightness picked so the worst-case hue keeps ≥ 4.5:1 (WCAG
 * AA) against the tinted tile on every surface it sits on, in every theme — checked over all 360
 * hues against the surfaces the theme files declare, in test/avatar.test.ts. The two inks travel
 * as one `light-dark()` value, which follows the colour scheme the theme sets on the root, so a
 * tile needs no dark-mode class.
 *
 * The tile colours are identity data, not theme colours: the one place outside the token
 * contract a component may spell a colour of its own.
 */

/** FNV-1a 32-bit hash of a stable key: what an avatar derives its looks from. */
export function avatarHash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic hue (0-359) for a stable key (an agent id, a provider id). */
export function avatarHue(key: string): number {
  return avatarHash(key) % 360;
}

/** A tile's colours: the translucent tint, and the mark's ink per mode and as one value. */
export interface AvatarTile {
  bg: string;
  /** The ink on a light surface. */
  fg: string;
  /** The ink on a dark surface. */
  fgDark: string;
  /** Both inks as `light-dark(fg, fgDark)`: what a component paints the mark with. */
  ink: string;
}

/** Tile colours for a hue (0-359). */
export function avatarTileOfHue(h: number): AvatarTile {
  const fg = `hsl(${h} 55% 27%)`;
  const fgDark = `hsl(${h} 55% 77%)`;
  return { bg: `hsl(${h} 55% 50% / 0.14)`, fg, fgDark, ink: `light-dark(${fg}, ${fgDark})` };
}

/** Tile colours for a stable key. */
export function avatarTile(key: string): AvatarTile {
  return avatarTileOfHue(avatarHue(key));
}
