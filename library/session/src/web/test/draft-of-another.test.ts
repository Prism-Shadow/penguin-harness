// @vitest-environment jsdom
/**
 * What is written while a message is on its way (chat/sent-draft.ts) is another message: in a
 * conversation opened since, whose draft the same hook stores (chat/use-session-draft.ts), and in a
 * box that stores no draft.
 *
 * - Given steering went out of the first conversation, with or without a Skill picked beside it, and
 *   the second one is being typed in as the answer comes, each keeps its own draft: the first loses
 *   what was sent and nothing else, the second has its words and its Skill.
 * - Given what is typed in the second one begins with the very words that were sent, they stay.
 * - Given a subagent's box, and "google it" typed or pasted over "go" before "go" has gone, it stays.
 */
import { createElement as h, useState, type ComponentProps } from "react";
import { afterEach, expect, it } from "vitest";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import {
  loadDraft,
  saveDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { sendingMark } from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  pasteOver,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { draftWorld, mountInWorld } from "@prismshadow/penguin-web/test-helpers/draft-world";

type Props = ComponentProps<typeof ChatInput>;
type Answer = Awaited<ReturnType<NonNullable<Props["onSteer"]>>>;

const keyOf = (id: string) => sessionDraftKey(ADMIN_ME.user.userId, id);
const box = () => document.querySelector("textarea")!;

const enter = () =>
  run(() =>
    box().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    ),
  );

let open: (id: string) => void;
let answer: (answer: Answer) => void;
let steered: string[];

/** The page of a running conversation; `open` shows another in its place, as the route does. */
function Page() {
  const [id, setId] = useState("a");
  open = setId;
  const draft = useSessionDraft(id);
  return h(ChatInput, {
    key: id,
    status: "running",
    sessionId: id,
    agents: [],
    skills: ["one", "two"].map((name) => ({ name, description: name })),
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend: async () => true,
    onStop: async () => {},
    onSteer: async (...[text, , , sent]: Parameters<NonNullable<Props["onSteer"]>>) => {
      steered.push(text);
      draft.markSending(sendingMark(sent, { to: id }));
      const came = await new Promise<Answer>((resolve) => (answer = resolve));
      if (came === "queued") draft.discard(sent);
      else draft.refuse(sent);
      return came;
    },
    initialText: draft.initial.text ?? "",
    onTextChange: draft.onTextChange,
    initialSkills: draft.initial.skills,
    onSkillsChange: draft.onSkillsChange,
  } as unknown as Props);
}

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it.each<[string[], string, Answer]>([
  [["one"], "in the other one", "queued"],
  [[], "in the other one", "queued"],
  [["one"], "Plan the migration of the other one", "queued"],
  [["one"], "in the other one", "failed"],
])("with the Skills %j, %j typed elsewhere, answered %s", async (skills, words, came) => {
  draftWorld();
  steered = [];
  saveDraft(keyOf("a"), { text: "Plan the migration", skills });
  saveDraft(keyOf("b"), { text: "", skills: ["two"] });
  await mountInWorld(h(Page));
  await waitFor(() => document.querySelector("textarea")?.value === "Plan the migration", 40);
  await enter();
  await waitFor(() => steered.length === 1, 40);

  await run(() => open("b"));
  await waitFor(() => box().value === "", 40);
  await type(box(), words);
  await run(() => answer(came));
  await run(() => new Promise((resolve) => setTimeout(resolve, 400)));
  await unmountAll();

  expect(loadDraft(keyOf("b"))).toMatchObject({ text: words, skills: ["two"] });
  const first = loadDraft(keyOf("a"));
  expect(first.text ?? "").toBe(came === "queued" ? "" : "Plan the migration");
  expect(first.skills ?? []).toEqual(skills);
  expect(first.sending).toBeUndefined();
});

it.each(["typed", "pasted"])("a subagent's box keeps what is %s over the message", async (how) => {
  draftWorld();
  steered = [];
  await mountInWorld(
    h(ChatInput, {
      variant: "subagent",
      status: "running",
      agents: [],
      skills: [],
      approvalMode: "always-ask",
      approvalModes: ["always-ask"],
      modelRef: null,
      contextNow: 0,
      onSend: async () => true,
      onStop: async () => {},
      onSteer: (text: string) => {
        steered.push(text);
        return new Promise<Answer>((resolve) => (answer = resolve));
      },
    } as unknown as Props),
  );
  await waitFor(() => document.querySelector("textarea") !== null, 40);
  await type(box(), "go");
  await enter();
  await waitFor(() => steered.length === 1, 40);
  if (how === "typed") {
    await type(box(), "");
    await type(box(), "google it");
  } else await pasteOver(box(), "google it");
  await run(() => answer("queued"));
  await run(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(box().value).toBe("google it");
  expect(steered).toEqual(["go"]);
});
