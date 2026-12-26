/**
 * Context window (tokens) recorded for a custom or user-group model whose field is left blank,
 * shared by the two flows that add such models so they cannot drift: the add-model dialog's
 * save (models-page.tsx) and the add-group endpoint import (group-import.ts).
 *
 * A million, not the 128000 the rest of the app assumes for an *unknown* window. The two answer
 * different questions: the assumption exists so a model with nothing on file still gets a
 * conservative compaction threshold, while this is a value the flows above are about to WRITE,
 * on an entry the user is adding — and models being added by hand today are large-window ones.
 * Guessing low there costs real capacity (the ring reads full, compaction fires early) for a
 * model that can hold far more; guessing high costs a number the user narrows once, when the
 * endpoint turns out to serve less. Preset entries left blank still mean "unknown" and stay
 * blank.
 */
export const CUSTOM_CONTEXT_DEFAULT = 1000000;
