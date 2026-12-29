/**
 * A server behind the package's fetch fake ({@link stubFetch}) for the Project dialogs' suites:
 * the signed-in admin, one Project the admin owns, and the Project's settings the dialog reads
 * — its name, its members, its chat defaults and models, and its command policy, which a PUT
 * replaces and echoes the way the real route does (rules without a pattern stay named, and a list
 * made from an older policy is refused). A test can start the policy from rules of its own, say
 * what in the stored file could not be read (`stored`), change it behind the page's back
 * ({@link ProjectSettingsServer.changePolicy}), refuse the next policy PUT, or keep writes in
 * flight with {@link ProjectSettingsServer.hold}.
 */
import type {
  ChatDefaultsDto,
  CommandPolicyDto,
  CommandPolicyRuleDto,
  ModelsResponse,
  ModelInfo,
  ProjectSummary,
} from "@prismshadow/penguin-server/api";
import type { VoicePolishSettings } from "../../src/api/tool-types";
import { ADMIN_ME } from "./admin-settings";
import { apiError, json, stubFetch, type FakeFetch } from "./fetch";

export const PROJECT: ProjectSummary = {
  projectId: "p1",
  name: "Research",
  role: "owner",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00Z",
};

export const FACTORY_RULE: CommandPolicyRuleDto = {
  name: "no-rm-root",
  pattern: "rm -rf /",
  enabled: true,
};

export interface ProjectSettingsServer {
  fetch: FakeFetch;
  /** The Project's models, the first one the default; none until a test adds some. */
  models: ModelInfo[];
  /** The policy the server holds now. */
  policy(): CommandPolicyDto;
  /** The bodies of every policy PUT, oldest first, without the revision the server checks. */
  policyPuts(): unknown[];
  /** Changes the stored policy the way another page or an edit of the file does. */
  changePolicy(next: Partial<CommandPolicyDto>): void;
  /** The bodies of every new-chat defaults PUT, oldest first. */
  defaultsPuts(): unknown[];
  /** The next policy PUT answers this error (a converged 500 unless given) instead of storing. */
  refuseNextPolicy(answer?: () => Response): void;
  /** Writes wait until {@link ProjectSettingsServer.release} is called (a save in flight). */
  hold(): void;
  release(): void;
}

export function projectSettingsServer(
  rules: CommandPolicyRuleDto[] = [FACTORY_RULE],
  stored: {
    /** Whether the policy is on; it is by default. */
    enabled?: boolean;
    unreadPolicy?: CommandPolicyDto["unread"];
    unknownPolicyKeys?: string[];
    chatDefaults?: ChatDefaultsDto;
    models?: ModelsResponse;
    /** A Project id the server refuses as taken, though nobody here is told of it. */
    takenId?: string;
    /** What the signed-in person is in the Project; the owner by default. */
    role?: ProjectSummary["role"];
    /** The factory rules the server names; the one factory rule here by default. */
    defaultRules?: CommandPolicyRuleDto[];
  } = {},
): ProjectSettingsServer {
  let policy: CommandPolicyDto = {
    enabled: stored.enabled ?? true,
    rules,
    defaultRules: stored.defaultRules ?? [FACTORY_RULE],
    revision: "1",
    ...(stored.unreadPolicy !== undefined ? { unread: stored.unreadPolicy } : {}),
    ...(stored.unknownPolicyKeys !== undefined ? { unknownKeys: stored.unknownPolicyKeys } : {}),
  };
  let chatDefaults = stored.chatDefaults ?? {};
  let project = { ...PROJECT, role: stored.role ?? PROJECT.role };
  let projects = [project, { ...PROJECT, projectId: "p2", name: "Second" }];
  let members = [
    { userId: "admin", role: "owner" },
    { userId: "mia", role: "member" },
  ];
  const models: ModelInfo[] = [];
  let polish: VoicePolishSettings = {
    enabled: false,
    prompt: "Tidy it.",
    defaultPrompt: "Tidy it.",
    model: { provider: "custom", modelId: "first" },
  };
  const defaultsPuts: unknown[] = [];
  const store = (next: Partial<CommandPolicyDto>) => {
    policy = { ...policy, ...next, revision: String(Number(policy.revision) + 1) };
  };
  const converged = () => apiError(500, "internal", "refused by the test");
  let refusal: (() => Response) | null = null;
  let held: Array<() => void> | null = null;
  const puts: unknown[] = [];
  const fetch = stubFetch(async (req) => {
    if (held !== null && req.method !== "GET") {
      await new Promise<void>((resolve) => held!.push(resolve));
    }
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/projects" && req.method === "GET") return json({ projects });
    if (req.path === "/api/projects/p1" && req.method === "PATCH") {
      project = { ...project, ...(req.body as { name: string }) };
      projects = [project, ...projects.slice(1)];
      return json({ project });
    }
    if (req.path === "/api/projects/p1" && req.method === "DELETE") {
      projects = projects.slice(1);
      return json({});
    }
    if (req.path === "/api/projects" && req.method === "POST") {
      const made = { ...PROJECT, ...(req.body as { projectId: string }) };
      if (made.projectId === stored.takenId) return apiError(409, "project_exists");
      projects = [...projects, made];
      return json({ project: made });
    }
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    if (req.path === "/api/projects/p1/members") {
      return json({ members });
    }
    if (req.path === "/api/projects/p1/members/mia" && req.method === "DELETE") {
      members = members.slice(0, 1);
      return json({});
    }
    if (req.path === "/api/projects/p1/chat-defaults") {
      if (req.method === "PUT") {
        defaultsPuts.push(req.body);
        chatDefaults = req.body as ChatDefaultsDto;
      }
      return json(chatDefaults);
    }
    if (req.path === "/api/projects/p1/models") {
      return json(stored.models ?? { providers: {}, models, defaultModel: models[0] });
    }
    if (req.path === "/api/projects/p1/models/default" && req.method === "PUT") {
      return json({ defaultModel: req.body });
    }
    if (req.path === "/api/projects/p1/command-policy" && req.method === "GET") {
      return json(policy);
    }
    if (req.path === "/api/projects/p1/command-policy" && req.method === "PUT") {
      const { revision, ...body } = req.body as {
        enabled: boolean;
        rules: CommandPolicyRuleDto[];
        revision?: string;
      };
      puts.push(body);
      if (refusal !== null) {
        const answer = refusal;
        refusal = null;
        return answer();
      }
      if (revision !== undefined && revision !== policy.revision) {
        return apiError(409, "command_policy_changed", "changed since");
      }
      const { unread, unknownKeys: _dropped, ...kept } = policy;
      policy = kept;
      store({
        ...body,
        ...(unread?.noPattern !== undefined ? { unread: { noPattern: unread.noPattern } } : {}),
      });
      return json(policy);
    }
    if (req.path === "/api/projects/p1/multimodal-tools/voice-polish/settings") {
      polish = { ...polish, ...(req.body as Partial<VoicePolishSettings> | undefined) };
      return json(polish);
    }
    return apiError(404, "not_found");
  });
  return {
    fetch,
    models,
    policy: () => policy,
    policyPuts: () => puts,
    changePolicy: store,
    defaultsPuts: () => defaultsPuts,
    refuseNextPolicy: (answer = converged) => {
      refusal = answer;
    },
    hold: () => {
      held = [];
    },
    release: () => {
      const waiting = held ?? [];
      held = null;
      for (const resume of waiting) resume();
    },
  };
}
