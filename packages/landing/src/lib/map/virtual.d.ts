/**
 * The build's map modules (scripts/map-plugin.ts), typed where they are read (data.ts,
 * parts-data.ts): an ambient module cannot import this repository's own types by relative path.
 */
declare module "virtual:harness-map" {
  const world: unknown;
  export default world;
}
declare module "virtual:harness-map/parts" {
  const parts: unknown;
  export default parts;
}
