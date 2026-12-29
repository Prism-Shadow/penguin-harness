import { hasUnsaved } from "@prismshadow/penguin-ui";

/** Whether anything here has edits that nobody saved: signing out ends them. */
export const holdsUnsaved = (): boolean => hasUnsaved();
