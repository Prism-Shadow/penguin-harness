/**
 * What a "New chat" entry point starts (features/chat/new-chat.ts). draft-sessions.ts keeps an
 * in-memory mirror keyed by storage key, so every test uses its own user id.
 *
 * - The new chat starts on the Project's default Agent while it names a listed Agent, else
 *   default_agent wherever it sits, else the first Agent, else none — never on the system Agent.
 * - Preparing the draft parks typed text with its selections, then leaves only the model
 *   carry-over and staged skills in the active slot: a text-less draft's other selections are
 *   released, a slot holding nothing it keeps is emptied, and an empty slot is left alone.
 * - Files that wait there without words stay for the new chat, except for one that brings its own:
 *   then they are parked as a draft of their own.
 */
import { describe, expect, it } from "vitest";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  draftKey,
  loadDraft,
  saveDraft,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { getDraftSession } from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import {
  newChatAgentId,
  prepareNewChatDraft,
} from "@prismshadow/penguin-library-session/web/chat/new-chat";
import { AttachmentTray, adoptDraftUploads, draftUploads } from "@prismshadow/penguin-web/internal";
import { memoryStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const agent = (agentId: string) => ({ agentId }) as AgentSummary;

describe("newChatAgentId", () => {
  const agents = [agent("coder"), agent("default_agent"), agent("writer")];

  it("starts on the Project's default Agent when one is set, ahead of default_agent", () => {
    expect(newChatAgentId(agents, { agentId: "writer" })).toBe("writer");
  });

  it("falls back to default_agent when no default is set, wherever it sits in the list", () => {
    expect(newChatAgentId(agents, {})).toBe("default_agent");
    expect(newChatAgentId(agents, { workspace: "/srv/repo", approvalMode: "read-only" })).toBe(
      "default_agent",
    );
  });

  it("ignores a default that no longer names an Agent of the Project", () => {
    expect(newChatAgentId(agents, { agentId: "deleted_agent" })).toBe("default_agent");
  });

  it("never starts on the system Agent, even as the Project's default", () => {
    const system = { ...agent("system_agent"), system: true } as AgentSummary;
    expect(newChatAgentId([system, ...agents], { agentId: "system_agent" })).toBe("default_agent");
  });

  it("falls back to the first Agent without default_agent, and to null for an empty list", () => {
    expect(newChatAgentId([agent("coder"), agent("writer")], {})).toBe("coder");
    expect(newChatAgentId([agent("coder"), agent("writer")], { agentId: "gone" })).toBe("coder");
    expect(newChatAgentId([], { agentId: "writer" })).toBeNull();
  });
});

describe("prepareNewChatDraft", () => {
  it("releases the selections a text-less draft left behind, keeping the model and staged skills", () => {
    const s = memoryStorage();
    // What an abandoned Workspace-group "+" leaves: its path and an Agent, pinned by the draft
    // page's persist-on-mount, with nothing typed.
    saveDraft(
      draftKey("u-release", "proj"),
      {
        text: "",
        agentId: "coder",
        workspace: "/srv/group-path",
        approvalMode: "read-only",
        modelRef: { provider: "deepseek", modelId: "deepseek-v4-pro" },
        skills: ["ship-it"],
      },
      s,
    );
    expect(prepareNewChatDraft("u-release", "proj", s)).toBeNull();
    expect(loadDraft(draftKey("u-release", "proj"), s)).toEqual({
      modelRef: { provider: "deepseek", modelId: "deepseek-v4-pro" },
      skills: ["ship-it"],
    });
  });

  it("empties a slot that holds nothing it keeps", () => {
    const s = memoryStorage();
    saveDraft(
      draftKey("u-nothing-kept", "proj"),
      { text: "  ", agentId: "coder", handoffAgentId: "writer" },
      s,
    );
    expect(prepareNewChatDraft("u-nothing-kept", "proj", s)).toBeNull();
    expect(s.getItem(draftKey("u-nothing-kept", "proj"))).toBeNull();
  });

  it("parks typed text with its selections, leaving only the model carry-over in the slot", () => {
    const s = memoryStorage();
    saveDraft(
      draftKey("u-typed", "proj"),
      {
        text: "half-written prompt",
        agentId: "coder",
        workspace: "/srv/repo",
        approvalMode: "read-only",
        modelRef: { provider: "anthropic", modelId: "claude-sonnet-5" },
      },
      s,
    );
    const id = prepareNewChatDraft("u-typed", "proj", s);
    expect(id).toMatch(/^draft-[0-9a-f]{8}$/);
    expect(loadDraft(draftKey("u-typed", "proj"), s)).toEqual({
      modelRef: { provider: "anthropic", modelId: "claude-sonnet-5" },
    });
    // The parked entry is the only record of the typed draft, so it keeps every selection.
    expect(getDraftSession("u-typed", "proj", id!, s)?.draft).toMatchObject({
      text: "half-written prompt",
      agentId: "coder",
      workspace: "/srv/repo",
      approvalMode: "read-only",
    });
  });

  it("parks files without words only for a new chat that brings its own", () => {
    const s = memoryStorage();
    const tray = new AttachmentTray();
    tray.restore({
      images: [],
      files: [{ fileName: "plan.txt", dataUrl: "data:text/plain;base64,Ym9keQ==" }],
    });
    adoptDraftUploads("u-files", "proj", { tray });
    expect(prepareNewChatDraft("u-files", "proj", s)).toBeNull();
    expect(draftUploads("u-files", "proj").tray).toBe(tray);
    const id = prepareNewChatDraft("u-files", "proj", s, { files: true });
    expect(getDraftSession("u-files", "proj", id!, s)).not.toBeNull();
    expect(draftUploads("u-files", "proj", id!).tray).toBe(tray);
    expect(draftUploads("u-files", "proj").tray.isEmpty).toBe(true);
  });

  it("is a no-op on an empty slot", () => {
    const s = memoryStorage();
    expect(prepareNewChatDraft("u-empty", "proj", s)).toBeNull();
    expect(loadDraft(draftKey("u-empty", "proj"), s)).toEqual({});
  });
});
