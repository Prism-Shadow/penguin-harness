/**
 * Company mode's public face: the company state (work mode, the server's switch, the open
 * organization) for the shell and the features that change with the mode.
 */
export { useCompany } from "./company-state";

export { parseOrgKey } from "@prismshadow/penguin-web/internal";

export { switchDeskModel } from "./desk-model";

export { PathCapsulesProvider } from "./older-path-capsule";

export { deskRows } from "./org-sessions";

export { chatPath, openTempSession } from "./temp-session";

export { ConversationCitedFiles } from "./cited-file-dock";
