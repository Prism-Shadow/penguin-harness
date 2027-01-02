// @vitest-environment jsdom
/**
 * The conversation's modes on the new-chat page (features/chat/prompt-modes.ts, the mode menu of
 * chat-input.tsx), against the draft world's server.
 *
 * - The menu beside "+" lists each mode the Agent has as a switch, off; "+" lists none. Switched
 *   on, a mode shows a chip above the text, the menu stays open for the next, and the Session is
 *   created with it; its chip switches it off again.
 * - A mode the Agent lacks is in the same menu with one press to add it: that installs the plugin
 *   on the Agent and switches the mode on. Refused, the reason is toasted and it stays an offer.
 * - A goal takes no modes: the switches are held while one is set.
 * - A server from before modes were kept on the Session gets them with the first message.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastStore } from "@prismshadow/penguin-ui";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { S } from "../src/lib/strings";
import { button, click, hasButton, type, unmountAll, waitFor } from "./helpers/dom";
import { draftWorld, mountDraft } from "./helpers/draft-world";

// The page's socket is the test's to drive (see draft-send.test.ts for the one seam).
vi.mock("../test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("../src/api/socket")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

/** The library's composer-mode plugin. */
const PLAN = {
  name: "plan",
  title: "Plan mode",
  description: "Discuss the approach first.",
  version: "0.2.18",
  package: "@penguinharness/plan",
  source: "builtin",
  skills: [],
  hooks: ["user_prompt"],
  composerMode: true,
  composerCommand: "plan",
  mcpServers: [],
} satisfies PluginItem;

beforeEach(() => toastStore.setState({ items: [] }));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

const composer = () => document.querySelector("textarea")!;
const planChip = () => S.chat.modeOff("Plan mode");
const menuButton = () =>
  [...document.querySelectorAll("button")].find((b) =>
    b.getAttribute("aria-label")?.startsWith(S.chat.modes),
  );
/** The menu's switch for Plan mode, or undefined while it is not listed as one. */
const planSwitch = () =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find(
    (b) => b.getAttribute("aria-label") === "Plan mode",
  );
/** The menu's row that adds Plan mode, or undefined. */
const planOffer = () =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.includes("Plan mode") && b.textContent.endsWith(S.chat.modeAdd),
  );

/** The draft page with its library read, and the mode menu open. */
async function openMenu() {
  await mountDraft();
  await waitFor(() => composer() !== null);
  await waitFor(() => menuButton() !== undefined, 40);
  await click(menuButton()!);
}

async function send(text: string) {
  await type(composer(), text);
  await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
  await click(button(S.chat.send));
}

describe("the mode menu of a new conversation", () => {
  it("switches a mode the Agent has on and off, and the Session is created with what is on", async () => {
    const world = draftWorld({ plugins: { library: [PLAN], hooks: ["plan"] } });
    await openMenu();
    expect(planSwitch()!.getAttribute("aria-checked")).toBe("false");
    expect(planOffer()).toBeUndefined();

    await click(planSwitch()!);
    expect(planSwitch()!.getAttribute("aria-checked")).toBe("true");
    expect(menuButton()!.getAttribute("aria-label")).toContain("Plan mode");
    await click(button(planChip()));
    expect(hasButton(planChip())).toBe(false);
    // The press on the chip was outside the menu, which closed it.
    await click(menuButton()!);
    expect(planSwitch()!.getAttribute("aria-checked")).toBe("false");
    await click(planSwitch()!);

    await send("Plan the migration");
    await waitFor(() => world.tasks().length === 1, 40);
    expect(world.creates()[0]!.body).toMatchObject({ modes: ["plan"] });
    expect(world.tasks()[0]!.body).not.toHaveProperty("promptHooks");
    expect(world.installs()).toEqual([]);
  });

  it('is the one place for them: "+" lists none', async () => {
    draftWorld({ plugins: { library: [PLAN], hooks: ["plan"] } });
    await openMenu();
    await click(menuButton()!);
    await click(button(S.chat.plusMenu));
    expect(document.body.textContent).toContain(S.chat.goalMode);
    expect(document.body.textContent).not.toContain("Plan mode");
  });

  it("adds a mode the Agent lacks: installed there, switched on, and part of the Session", async () => {
    const world = draftWorld({ plugins: { library: [PLAN], hooks: [] } });
    await openMenu();
    expect(planSwitch()).toBeUndefined();
    await click(planOffer()!);

    await waitFor(() => planSwitch()?.getAttribute("aria-checked") === "true", 40);
    expect(world.installs().map((r) => [r.machine, r.body])).toEqual([[null, { names: ["plan"] }]]);
    await send("Plan the migration");
    await waitFor(() => world.creates().length === 1, 40);
    expect(world.creates()[0]!.body).toMatchObject({ modes: ["plan"] });
  });

  it("keeps the offer when the install is refused, saying why", async () => {
    const world = draftWorld({ plugins: { library: [PLAN], hooks: [] } });
    world.refuseNext("install", { status: 403, code: "forbidden" });
    await openMenu();
    await click(planOffer()!);

    await waitFor(() => toastStore.getState().items.some((t) => t.kind === "error"), 40);
    await waitFor(() => planOffer() !== undefined, 40);
    expect(planSwitch()).toBeUndefined();
    expect(hasButton(planChip())).toBe(false);
  });

  it("holds the switches while a goal is set", async () => {
    draftWorld({ plugins: { library: [PLAN], hooks: ["plan", "goal"] } });
    await openMenu();
    await click(planSwitch()!);
    await click(button(S.chat.plusMenu));
    const goal = [...document.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith(S.chat.goalMode),
    );
    await click(goal!);
    expect(hasButton(planChip())).toBe(false);
    if (planSwitch() === undefined) await click(menuButton()!);
    expect(planSwitch()!.disabled).toBe(true);
  });

  it("sends them with the first message to a server that keeps none on the Session", async () => {
    const world = draftWorld({
      plugins: { library: [PLAN], hooks: ["plan"] },
      beforeModes: true,
    });
    await openMenu();
    await click(planSwitch()!);
    await send("Plan the migration");
    await waitFor(() => world.tasks().length === 1, 40);
    expect(world.tasks()[0]!.body).toMatchObject({ promptHooks: ["plan"] });
  });
});

describe("a mode's slash command", () => {
  it("selects its installed slash command without sending, then preserves the text of a pasted command", async () => {
    const world = draftWorld({ plugins: { library: [PLAN], hooks: ["plan"] } });
    await mountDraft();
    await waitFor(() => composer() !== null);
    await type(composer(), "/plan");
    const command = () =>
      [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("/plan"));
    await waitFor(() => command() !== undefined, 40);
    await click(command()!);
    await waitFor(() => hasButton(planChip()), 40);
    expect(composer().value).toBe("");
    expect(world.creates()).toEqual([]);
    await type(composer(), "/plan draft the migration");
    expect(composer().value).toBe("draft the migration");
    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length === 1, 40);
    expect(world.creates()[0]!.body).toMatchObject({ modes: ["plan"] });
    expect(world.tasks()[0]!.body).toMatchObject({
      input: [{ type: "text", text: "draft the migration" }],
    });
  });

  it("keeps a slash prefix as ordinary draft text when the Agent has no matching mode", async () => {
    const world = draftWorld({ plugins: { library: [PLAN], hooks: [] } });
    await openMenu();
    await type(composer(), "/plan draft the migration");
    expect(composer().value).toBe("/plan draft the migration");
    expect(hasButton(planChip())).toBe(false);
    expect(world.installs()).toEqual([]);
  });
});
