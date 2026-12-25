/**
 * The themes for code: their names and manifests (`tokens.ts`) and the layer scale. Not part of the
 * kit's index: a page draws with components, and only the app's own shell and its Appearance page
 * need this. What runs before the first paint is `@prismshadow/penguin-kit/boot`.
 */
export * from "./tokens";
export { layer, type Layer } from "./layer";
