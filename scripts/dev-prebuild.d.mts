/**
 * Types for dev-prebuild.mjs so typechecked tests can import its helpers directly.
 */
export declare const DEV_PREBUILD_FILTERS: readonly string[];
export declare function buildInputHash(root?: string): string;
export declare function lockfileHash(root?: string): string;
export declare function outputsReady(root?: string): boolean;
export declare function verifyUiWorkspaceLink(root?: string): boolean;
