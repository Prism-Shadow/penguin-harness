// @vitest-environment jsdom
/**
 * A repository's own Skills in the message box of a new conversation (chat/use-agent-skills.ts,
 * chat/chat-input.tsx): they are offered only after a person agreed.
 *
 * - Given a Workspace that brings Skills nobody answered for, a notice names them and `/` does not
 *   offer them; a message goes out all the same, before any answer.
 * - "Use them" keeps the yes for that Workspace: the notice goes, and `/` offers them.
 * - "Not now" keeps the no: the notice goes and does not come back, and the switch in the Skills
 *   menu gives the yes after all, and takes it back.
 * - Given a Workspace that brings none, there is neither notice nor switch.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { S } from "@prismshadow/penguin-web/internal";
import { draftKey, saveDraft } from "@prismshadow/penguin-library-session/web";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { whereIs } from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  hasButton,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  AGENT_ID,
  PROJECT_ID,
  draftWorld,
  mountDraft,
} from "@prismshadow/penguin-web/test-helpers/draft-world";
import type { DraftWorld } from "@prismshadow/penguin-web/test-helpers/draft-world";

vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("@prismshadow/penguin-web/internal")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const WORKSPACE = "/srv/repo";
const page = () => document.body.textContent;
const answers = (world: DraftWorld) =>
  world.fetch.requests.filter((r) => r.path.endsWith("/workspace-trust")).map((r) => r.body);

async function open(names?: string[]): Promise<{ world: DraftWorld; router: Router }> {
  const world = draftWorld(names ? { workspaceSkills: { names, trusted: null } } : {});
  saveDraft(draftKey(ADMIN_ME.user.userId, PROJECT_ID), {
    agentId: AGENT_ID,
    text: "Look at the build",
    workspace: WORKSPACE,
  });
  const router = await mountDraft();
  await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
  await settle();
  return { world, router };
}
type Router = Awaited<ReturnType<typeof mountDraft>>;

/** Whether typing `/` and the name's start offers the Skill. */
async function slashOffers(name: string): Promise<boolean> {
  const box = document.querySelector("textarea")!;
  await type(box, `/${name.slice(0, 4)}`);
  await settle();
  const offered = page().includes(`/${name}`);
  await type(box, "");
  return offered;
}

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a repository's own Skills in the message box", () => {
  it("are named and asked about, and a message goes out without them", async () => {
    const { world, router } = await open(["release-check", "db-migrate"]);
    expect(page()).toContain(S.chat.workspaceSkillsFound(2));
    expect(page()).toContain("release-check, db-migrate");
    expect(await slashOffers("release-check")).toBe(false);

    await type(document.querySelector("textarea")!, "Look at the build");
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(answers(world)).toEqual([]);
  });

  it("are offered after a yes, which is kept for the Workspace", async () => {
    const { world } = await open(["release-check"]);
    await click(button(S.chat.workspaceSkillsAgree));
    await settle();
    expect(answers(world)).toEqual([{ workspace: WORKSPACE, trusted: true }]);
    expect(page()).not.toContain(S.chat.workspaceSkillsFound(1));
    expect(await slashOffers("release-check")).toBe(true);
  });

  it("stay out after a no, until the switch in the Skills menu is turned on, and again once it is off", async () => {
    const { world } = await open(["release-check"]);
    await click(button(S.chat.workspaceSkillsRefuse));
    await settle();
    expect(page()).not.toContain(S.chat.workspaceSkillsFound(1));
    expect(await slashOffers("release-check")).toBe(false);

    await click(button(S.chat.skillsSelect));
    const flip = async () => {
      await click(document.querySelector<HTMLElement>('[role="switch"]')!);
      await settle();
    };
    await flip();
    expect(page()).toContain("release-check");
    await flip();
    expect(page()).not.toContain("release-check");
    expect(answers(world).map((b) => (b as { trusted: boolean }).trusted)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("are not mentioned where there are none", async () => {
    await open();
    expect(hasButton(S.chat.workspaceSkillsAgree)).toBe(false);
    await click(button(S.chat.skillsSelect));
    expect(document.querySelector('[role="switch"]')).toBeNull();
  });
});
