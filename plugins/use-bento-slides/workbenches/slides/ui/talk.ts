// The conversation about the open deck: what was asked, what the Agent did, and what it may do.
import { toast } from "@prismshadow/penguin-kit";
import { type Approval, type Reader, getJson, loadSdk, send, sessionPath } from "./api.js";
import { type Conversation, newConversation, readConversation } from "./conversation.js";
import { type OpenDeck, page, saveNow } from "./deck.js";
import * as models from "./models.js";
import { createStore } from "./store.js";
import { S } from "./strings.js";
import type { ModelRef, Talk } from "./types.js";

const nothing: Talk = { sessionId: null, status: null, messages: [] };
export const talk = createStore<{
  talk: Talk;
  /** Read record by record into the same object: `drawn` says when to draw it anew. */
  trace: Conversation;
  drawn: number;
  approvals: Approval[];
  deciding: readonly string[];
  /** What is written in the message box and not sent. */
  draft: string;
  /** The same on the start page. */
  startDraft: string;
}>({
  talk: nothing,
  trace: newConversation(),
  drawn: 0,
  approvals: [],
  deciding: [],
  draft: "",
  startDraft: "",
});
export const setDraft = (draft: string) => talk.set({ draft });

export const isRunning = ({ status }: Talk) => status !== null && status !== "idle";
const running = () => isRunning(talk.get().talk);
const openDeck = () => page.get().open;

let reader: Reader | null = null;
let followed: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let revision = 0;
let approvalRead = 0;
let frame: number | null = null;

/** One redraw a frame, however many records came. */
function draw() {
  frame ??= requestAnimationFrame(() => {
    frame = null;
    talk.set({ drawn: talk.get().drawn + 1 });
  });
}

function stopFollowing() {
  reader?.close();
  reader = null;
  followed = null;
  ++approvalRead;
  talk.set({ trace: newConversation(), approvals: [], deciding: [] });
}

async function readApprovals(sessionId: string) {
  const sdk = await loadSdk();
  if (!sdk || followed !== sessionId) return;
  const read = ++approvalRead;
  try {
    const { body } = await sdk.transport.get<{ approvals?: Approval[] }>(
      `${sessionPath(sessionId)}/approvals`,
    );
    if (read === approvalRead && followed === sessionId)
      talk.set({ approvals: body?.approvals ?? [] });
  } catch {
    // The next look at the Session reads them again. Keep the last request that can be answered.
  }
}

export async function decide({ id, tool_call }: Approval, decision: "allow" | "deny") {
  const { sessionId } = talk.get().talk;
  const call = tool_call.tool_call_id;
  const sdk = await loadSdk();
  if (!sdk || !sessionId || followed !== sessionId || talk.get().deciding.includes(call)) return;
  talk.set({ deciding: [...talk.get().deciding, call] });
  try {
    await sdk.transport.post(`${sessionPath(sessionId)}/approvals/${encodeURIComponent(call)}`, {
      decision,
      id,
    });
  } catch (error) {
    console.error(error);
    if (followed === sessionId) toast.error(S.decisionFailed);
  } finally {
    await readApprovals(sessionId);
    talk.set({ deciding: talk.get().deciding.filter((one) => one !== call) });
  }
}

async function follow(sessionId: string) {
  if (followed === sessionId && reader !== null) return;
  stopFollowing();
  const deck = openDeck();
  followed = sessionId;
  const sdk = await loadSdk();
  if (!sdk || !deck || openDeck() !== deck || followed !== sessionId) return;
  // The panel keeps 40 messages. The SDK's window counts whole Tasks, not records, so even a long
  // tool run comes back with its own original turn.
  const mine = (reader = sdk.followSession(sessionId, { tailLimit: 40 }));
  mine.on("event", ({ record, source }) => {
    if (reader !== mine) return;
    readConversation(talk.get().trace, record);
    if (source === "live" && record.payload?.type === "tool_call" && running())
      void readApprovals(sessionId);
    if (record.payload?.type === "task_end" && running()) refreshSoon(150);
    draw();
  });
  mine.on("reset", () => {
    if (reader === mine) talk.set({ trace: newConversation() });
  });
  mine.on("error", () => {
    if (reader === mine) reader = null;
  });
}

function refreshSoon(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void refreshTalk(), ms);
}

export async function refreshTalk(): Promise<void> {
  clearTimeout(timer);
  const deck = openDeck();
  if (deck === null) return;
  const mine = ++revision;
  const here = () => openDeck() === deck && revision === mine;
  let next: Talk;
  try {
    next = await getJson<Talk>(`/ask?deck=${encodeURIComponent(deck.id)}`);
  } catch {
    if (here() && (models.isUnsettled() || running())) refreshSoon(4000);
    return;
  }
  if (!here()) return;
  talk.set({ talk: next });
  if (next.sessionId) {
    await models.readSession(next.sessionId);
    if (!here()) return;
    void follow(next.sessionId);
  } else {
    models.forgetSession();
    stopFollowing();
  }
  // The stream says when a task ends; this is for a server without it, and for a missed end.
  if (isRunning(next) || models.isUnsettled()) {
    if (next.sessionId) void readApprovals(next.sessionId);
    refreshSoon(models.isUnsettled() ? 700 : 4000);
  } else {
    ++approvalRead;
    talk.set({ approvals: [] });
  }
}

export async function ask(text: string, model: ModelRef | null = null): Promise<void> {
  const deck = openDeck();
  if (deck === null || text.trim() === "") return;
  // What the person just did reaches the file before the Agent reads it.
  await saveNow(deck);
  if (openDeck() !== deck) return;
  ++revision;
  const before = talk.get().talk;
  talk.set({
    talk: {
      ...before,
      status: "running",
      messages: [
        ...before.messages,
        { role: "user", text: text.trim(), at: new Date().toISOString() },
      ],
    },
  });
  const { slide, selection } = page.get();
  let error: unknown;
  try {
    const res = await send("/ask", "POST", {
      deck: deck.id,
      ...(model && { model: { provider: model.provider, modelId: model.modelId } }),
      text,
      slide: slide.id === null ? null : { id: slide.id, number: slide.index + 1 },
      selection,
    });
    if (openDeck() !== deck) return;
    if (res.ok) {
      const { sessionId } = (await res.json()) as { sessionId: string };
      ++revision;
      talk.set({ talk: { ...talk.get().talk, sessionId } });
      void models.readSession(sessionId);
      await follow(sessionId);
      refreshSoon(4000);
      return;
    }
    error = (await res.json().catch(() => null))?.error ?? res.status;
  } catch (thrown) {
    error = thrown;
  }
  if (openDeck() !== deck) return;
  // The server's error is a string, or `{ code, message }` when the request never reached the
  // handler (a Project with no default model is the common one).
  const said = error as { code?: string; message?: string };
  const now = talk.get().talk;
  talk.set({
    talk: {
      ...now,
      status: "idle",
      messages: [
        ...now.messages,
        {
          role: "error",
          text:
            said?.code === "no_default_model"
              ? S.noModel
              : S.askFailed(said?.message ?? String(error)),
        },
      ],
    },
  });
}

export async function stop() {
  const { sessionId } = talk.get().talk;
  if (sessionId) await (await loadSdk())?.abortSession(sessionId);
}

export async function newTalk() {
  const deck = openDeck();
  if (deck === null) return;
  ++revision;
  await send("/ask/reset", "POST", { deck: deck.id });
  await refreshTalk();
}

const drafts = new Map<string, string>();
let last: OpenDeck | null = null;
/** Another deck, or none: its own conversation comes with it, and the words not sent there. */
page.listen(() => {
  const deck = openDeck();
  if (deck === last) return;
  if (last) drafts.set(last.id, talk.get().draft);
  last = deck;
  clearTimeout(timer);
  ++revision;
  stopFollowing();
  talk.set({ talk: nothing, draft: (deck && drafts.get(deck.id)) ?? "" });
  models.newDeck();
  void refreshTalk();
});
