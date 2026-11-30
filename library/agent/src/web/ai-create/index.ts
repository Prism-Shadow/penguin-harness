/**
 * The "Create with AI" kit: the bridge into a new conversation with the Project's default agent,
 * the prompt panel with its examples and full-prompt preview, the dialog around it, and the pair
 * of buttons — "Create with AI" beside "Create manually" — that opens either path. A workbench that
 * fails to load is handed over through the same bridge ("Fix with AI", workbench-repair.tsx).
 */
export { aiChatRouteState, buildAiDraft, useAiBridge } from "./ai-bridge";
export type { AiChatRequest, AiChatRouteState } from "./ai-bridge";
export { composeAiPrompt } from "./ai-create-prompt";
export { AiCreatePanel, AiExamples, PromptFold } from "./ai-create-panel";
export type { AiCreatePanelProps, AiExample } from "./ai-create-panel";
export { AiCreateModal } from "./ai-create-modal";
export type { AiCreateModalProps } from "./ai-create-modal";
export { AiCreateButtons } from "./ai-create-buttons";
export type { AiCreateButtonsProps } from "./ai-create-buttons";
export { pickDefaultAgent } from "@prismshadow/penguin-web/internal";
export {
  WorkbenchRepairButton,
  useWorkbenchRepair,
  workbenchRepairRequest,
} from "./workbench-repair";
