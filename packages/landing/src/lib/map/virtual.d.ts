/**
 * The build's map modules (scripts/map-plugin.ts), typed where they are read (data.ts, parts-data.ts): an ambient
 * module cannot import this repository's own types by relative path.
 */
declare module "virtual:harness-map" {
  export const world: unknown;
  export const loadIndex: () => Promise<unknown>;
  export const loadRegion: (id: string) => Promise<unknown>;
}
declare module "virtual:harness-map/parts" {
  const parts: unknown;
  export default parts;
}
