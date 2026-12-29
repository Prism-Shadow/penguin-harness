/**
 * The context window written for a custom model whose field is left blank. A million: such models
 * are large today, a low guess would compact too early, and a high one is corrected once. (128000
 * is what the app assumes for a window it doesn't know.)
 */
export const CUSTOM_CONTEXT_DEFAULT = 1000000;
