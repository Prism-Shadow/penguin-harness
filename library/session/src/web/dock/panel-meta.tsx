/**
 * The panels' display identity — label and glyph — for every surface that names them: the
 * toolbar's triggers and menu rows, the docks' tab strips, and the docks' add menus. The table
 * itself is the panel registry's (panel-registry.ts: one definition per panel, so a panel never
 * has two names or two marks); these are its readers, kept here so the surfaces that need only a
 * name or a mark keep their import. The docks draw the mark on the app tile (`AppTileIcon`).
 */
export { panelGlyphPath, panelLabel } from "./panel-registry";
