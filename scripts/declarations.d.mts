/**
 * Types for declarations.mjs. The module is plain JavaScript because the tsup configs load it
 * directly; this lets a typechecked config or test import it.
 */
export declare const JS_ONLY: boolean;
export declare function declarations(options?: { keep?: string[]; ships?: boolean }): {
  dts: boolean;
  clean: true | string[];
};
