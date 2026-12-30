/**
 * New-chat defaults routes: GET|PUT /api/projects/:p/chat-defaults (the `[default_chat]`
 * block of .project_config.toml). Any member can read (the draft page prefills from it);
 * only the owner can replace it. PUT is declarative whole-block replace: an omitted key
 * clears it, an empty body removes the block. The default MODEL is not part of this block —
 * it stays the top-level `default_model` maintained via the models routes.
 */
import type {
  Access,
  ProjectConfigStore,
} from "@prismshadow/penguin-library-project";
import type { ChatDefaultsDto } from "@prismshadow/penguin-library-session/contract";
import { Hono } from "hono";
import {
  CHAT_APPROVAL_MODES,
  DEFAULT_CHAT_THINKING_LEVELS,
  isValidId,
  parseDefaultChat,
  projectConfigPath,
} from "@prismshadow/penguin-core";
import type { SessionSandbox } from "@prismshadow/penguin-library-session";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { optionalEnum, optionalString, readJson, requireValidId } from "../validate.js";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { Machines } from "../../machines/service.js";

/** What this route group reaches — bound by its module (src/modules). */
export interface ChatDefaultsRouteDeps {
  agentConfigService: AgentConfig;
  root: string;
  projectConfigService: Pick<ProjectConfigStore, "readRaw" | "writeRaw">;
  access: Access;
  /** The sandbox policy a new Session starts with (the server's settings), served beside the block. */
  sandboxDefaults?: () => SessionSandbox;
  /** The machines this Project uses read the same defaults (machines/service.ts). */
  machines: Pick<Machines, "syncConfigEverywhere">;
}

export function chatDefaultsRoutes(deps: ChatDefaultsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const read = async (projectId: string): Promise<ChatDefaultsDto> => {
    const { default_chat } = await deps.projectConfigService.readRaw(projectId);
    const { chat, unread } = parseDefaultChat(projectConfigPath(deps.root, projectId), default_chat);
    return {
      ...(chat?.agent_id && { agentId: chat.agent_id }),
      ...(chat?.workspace && { workspace: chat.workspace }),
      ...(chat?.approval_mode && { approvalMode: chat.approval_mode }),
      ...(chat?.thinking_level && { thinkingLevel: chat.thinking_level }),
      ...(unread !== undefined && { approvalModeUnread: unread }),
    };
  };

  app.get("/", async (c) => {
    // Defensive id validation.
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const defaults = await read(projectId);
    const sandbox = deps.sandboxDefaults?.();
    return c.json({
      ...defaults,
      ...(sandbox !== undefined ? { sandbox } : {}),
    } satisfies ChatDefaultsDto);
  });

  app.put("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    const block: Record<string, string> = {};

    // agentId must reference an existing Agent of this Project (a stale default would make
    // every prefilled draft 404). isValidId first: existence is checked by path
    // (system_config.yaml presence, the same rule the agent routes use), so a junk id must
    // never reach path construction.
    const agentId = optionalString(body, "agentId", { minLen: 1, maxLen: 64, label: "agentId" });
    if (agentId !== undefined) {
      if (!isValidId(agentId) || !(await deps.agentConfigService.exists(projectId, agentId))) {
        throw new HttpError(
          400,
          "unknown_agent",
          `agentId does not reference an Agent of this Project: ${agentId}.`,
        );
      }
      block.agent_id = agentId;
    }

    // Not validated as an existing directory on purpose: the default is a prefill, and the
    // directory is (re)checked when a Session is actually created. "" = clear (temporary workspace).
    const workspace = optionalString(body, "workspace", { maxLen: 4096, label: "workspace" });
    if (workspace !== undefined && workspace !== "") block.workspace = workspace;

    const approvalMode = optionalEnum(body, "approvalMode", CHAT_APPROVAL_MODES);
    if (approvalMode !== undefined) block.approval_mode = approvalMode;

    // Any of the six levels: the picker offers the default model's, "none" among them where it can turn thinking off.
    const thinkingLevel = optionalEnum(body, "thinkingLevel", DEFAULT_CHAT_THINKING_LEVELS);
    if (thinkingLevel !== undefined) block.thinking_level = thinkingLevel;

    // Replace only this block. Missing keys clear old pins, including on an empty PUT.
    const { default_chat: _, ...rest } = await deps.projectConfigService.readRaw(projectId);
    await deps.projectConfigService.writeRaw(
      projectId,
      Object.keys(block).length ? { ...rest, default_chat: block } : rest,
    );
    const stored = await read(projectId);
    // An Agent on one of this Project's machines falls back to that machine's thinking level.
    // Not awaited: the person saving is not the one who should wait for a set of ssh tunnels.
    void deps.machines.syncConfigEverywhere(projectId);
    return c.json(stored);
  });

  return app;
}
