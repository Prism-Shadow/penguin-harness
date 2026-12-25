// Which model answers, and how long it thinks. The app has the models and draws its own picker;
// a choice for the open deck is its Session's, a choice on the start page is the next deck's only.
import { toast } from "@prismshadow/penguin-kit";
import {
  type Sdk,
  type SessionRow,
  type Thinking,
  getJson,
  loadSdk,
  send,
  sessionPath,
} from "./api.js";
import { page } from "./deck.js";
import { createStore } from "./store.js";
import { S } from "./strings.js";
import type { Model, ModelRef, Talk } from "./types.js";

const key = (model: ModelRef | null | undefined) =>
  model ? JSON.stringify([model.provider, model.modelId]) : "";
const nameOf = (model: Model) => model.label || model.modelId;
const words = (error: unknown) => String((error as Error)?.message || error);

/** The open deck's conversation, as its Session has it, and what is under way. */
interface Chat {
  model: Model | null;
  /** The model the app takes over with as soon as the running task lets it. */
  pending: Model | null;
  /** Chosen while the first request ran: asked for again once the Session is idle. */
  waiting: { id: string; target: Model } | null;
  /** A pending model an app reports itself only while it hands over. */
  handoff: Model | null;
  effort: string | null;
  /** Chosen before there is a Session to keep it. */
  draftEffort: string | null;
  choosing: boolean;
  saving: boolean;
  retrying: boolean;
  read: number;
  readFailed: boolean;
  seenFailure: string | undefined;
}
const newChat = (): Chat => ({
  model: null,
  pending: null,
  waiting: null,
  handoff: null,
  effort: null,
  draftEffort: null,
  choosing: false,
  saving: false,
  retrying: false,
  read: 0,
  readFailed: false,
  seenFailure: undefined,
});

let chat = newChat();
const state = createStore<{
  chat: Chat;
  start: { model: Model | null; effort: string | null; picking: boolean };
  /** The Project's own model: undefined until the app has said, null where it has none. */
  fallback: Model | null | undefined;
  thinking: Thinking | null;
  /** Each model's own thinking levels, asked for once a model (null while the app answers). */
  levels: Record<string, Thinking | null>;
  /** A question before a choice that costs something. */
  confirm: { title: string; text: string; answer: (yes: boolean) => void } | null;
}>({
  chat,
  start: { model: null, effort: null, picking: false },
  fallback: undefined,
  thinking: null,
  levels: {},
  confirm: null,
});

function change(of: Chat, patch: Partial<Chat>) {
  Object.assign(of, patch);
  if (of === chat) state.set({ chat: { ...of } });
}
const changeStart = (
  patch: Partial<{ model: Model | null; effort: string | null; picking: boolean }>,
) => state.set({ start: { ...state.get().start, ...patch } });

export const useConfirm = () => state.use((s) => s.confirm);
export function answerConfirm(yes: boolean) {
  const { confirm } = state.get();
  state.set({ confirm: null });
  confirm?.answer(yes);
}
const confirm = (title: string, text: string) =>
  new Promise<boolean>((answer) => state.set({ confirm: { title, text, answer } }));

/** What the two controls of a message box show, for the next deck (`start`) or the open one. */
export function useChoice(start: boolean) {
  const { chat, start: next, fallback, thinking, levels } = state.use((s) => s);
  const model = start
    ? (next.model ?? fallback)
    : (chat.waiting?.target ?? chat.pending ?? chat.model ?? fallback);
  askLevels(model);
  return {
    model,
    label: model ? nameOf(model) : fallback === null ? S.pickModel : S.defaultModel,
    levels: (model && levels[key(model)]) || thinking,
    effort: start ? next.effort : (chat.draftEffort ?? chat.effort),
    picking: start ? next.picking : chat.choosing || chat.retrying,
    /** Nothing can be sent while a choice is on its way to the Session. */
    held: !start && (chat.saving || chat.waiting !== null || chat.retrying),
    /** Neither the Project nor the person has a model for this. */
    missing: fallback === null && !(start ? next.model : chat.model),
  };
}

const asked = new Set<string>();
function askLevels(model: Model | null | undefined) {
  if (!model || asked.has(key(model))) return;
  asked.add(key(model));
  void loadSdk()
    .then((sdk) =>
      sdk?.getChatThinkingOptions?.({ provider: model.provider, modelId: model.modelId }),
    )
    .then((levels) => {
      if (levels) state.set({ levels: { ...state.get().levels, [key(model)]: levels } });
    })
    .catch(() => asked.delete(key(model)));
}

export function loadChoices() {
  void loadSdk().then((sdk) => {
    void sdk
      ?.getChatModel?.()
      .then((fallback) => state.set({ fallback }))
      .catch(() => {});
    void sdk
      ?.getChatThinkingOptions?.()
      .then((thinking) => state.set({ thinking }))
      .catch((error: unknown) => toast.error(S.choiceFailed(words(error))));
  });
}

export function newDeck() {
  chat = newChat();
  state.set({ chat });
}
export function forgetSession() {
  change(chat, { model: null, waiting: null, pending: null, effort: null });
}
/** A choice the Session has not taken yet: worth another look soon. */
export const isUnsettled = () => chat.waiting !== null || chat.pending !== null;

const readRow = async (sdk: Sdk, id: string) =>
  (await sdk.transport.get<{ session: SessionRow }>(sessionPath(id))).body.session;

/** Each model's name and mark, as the app shows it. */
const shown = new Map<string, Model>();
async function named(sdk: Sdk, ref: ModelRef | null | undefined): Promise<Model | null> {
  if (!ref) return null;
  const { provider, modelId } = ref;
  if (!shown.has(key(ref))) {
    const row = await sdk.getChatModel?.({ provider, modelId }).catch(() => null);
    shown.set(key(ref), { provider, modelId, label: row?.label || modelId, mark: row?.mark });
  }
  return shown.get(key(ref))!;
}

/**
 * The Session's own choice. The Session and its label are two reads: a slower one must not repaint
 * an earlier choice over a later one, or over a conversation that was started anew.
 */
export async function readSession(id: string): Promise<void> {
  const mine = chat;
  const read = ++mine.read;
  try {
    const sdk = await loadSdk();
    if (!sdk) return;
    const row = await readRow(sdk, id);
    const [model, pending] = await Promise.all([named(sdk, row), named(sdk, row.pendingModel)]);
    if (chat !== mine || mine.read !== read) return;
    const failure = row.modelSwitchFailure;
    if (failure && failure.id !== mine.seenFailure && key(mine.pending) === key(failure))
      toast.error(S.handoffFailed);
    if (row.status !== "compacting" || pending) mine.handoff = null;
    change(mine, {
      model,
      pending: pending ?? mine.handoff,
      effort: row.thinkingLevel ?? null,
      seenFailure: failure?.id,
      readFailed: false,
    });
    await retryWaiting(sdk, mine, id, row);
  } catch {
    if (chat === mine && !mine.readFailed && isUnsettled()) {
      mine.readFailed = true;
      toast.error(S.choiceReadFailed);
    }
  }
}

async function retryWaiting(sdk: Sdk, mine: Chat, id: string, row: SessionRow) {
  const { waiting } = mine;
  if (!waiting) return;
  if (waiting.id === id) {
    if (mine.choosing || mine.retrying || row.status !== "idle") return;
    if (key(waiting.target) !== key(row.pendingModel ?? row)) {
      change(mine, { retrying: true });
      try {
        await switchModel(sdk, mine, id, waiting.target, false);
      } catch (error) {
        if (chat === mine) toast.error(S.modelFailed(words(error)));
      }
    }
  }
  change(mine, { waiting: null, retrying: false });
}

async function ensureSession(model: Model | null): Promise<string> {
  const response = await send("/ask/session", "POST", {
    deck: page.get().open!.id,
    ...(model && { model: { provider: model.provider, modelId: model.modelId } }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message || body.error || String(response.status));
  return body.sessionId as string;
}

async function setEffort(sdk: Sdk, sessionId: string, thinkingLevel: string) {
  const response = await fetch(sdk.apiBase + sessionPath(sessionId), {
    method: "PATCH",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ thinkingLevel }),
  });
  if (response.ok) return;
  const body = await response.json().catch(() => null);
  throw new Error(body?.error?.message ?? String(response.status));
}

// Only a refusal that says "busy" is sure to mean that the first request was not accepted. Older
// apps can still hand this Session over once it is idle.
async function switchModel(sdk: Sdk, mine: Chat, id: string, target: Model, waitIfBusy: boolean) {
  try {
    const { status } = await sdk.transport.post(`${sessionPath(id)}/switch-model`, {
      provider: target.provider,
      modelId: target.modelId,
      whenIdle: true,
    });
    ++mine.read;
    change(mine, {
      waiting: null,
      pending: status === 202 ? target : null,
      // An app that only hands over when idle says nothing of the target while it does.
      handoff: !waitIfBusy && status === 202 ? target : null,
      ...(status === 200 && { model: target }),
    });
  } catch (error) {
    const { status, code } = error as { status?: number; code?: string };
    const busy = status === 409 && (code === "task_in_progress" || code === "compacting");
    if (!waitIfBusy || !busy) throw error;
    change(mine, { waiting: { id, target } });
  }
}

const tellFailure = (error: unknown) =>
  toast.error(
    (error as Error)?.name === "WorkbenchHostUnavailable"
      ? S.modelUnsupported
      : S.choiceFailed(words(error)),
  );

/** Opens the app's own list of models; null when nothing was chosen. */
async function pickFrom(current: Model | null | undefined): Promise<Model | null> {
  const sdk = await loadSdk();
  if (!sdk?.chooseChatModel) {
    toast.error(S.modelUnsupported);
    return null;
  }
  const choice = await sdk.chooseChatModel(current);
  if (choice) shown.set(key(choice), { ...choice, label: nameOf(choice) });
  return choice;
}

export async function pickStartModel(): Promise<void> {
  const { start, fallback } = state.get();
  if (start.picking) return;
  changeStart({ picking: true });
  try {
    const model = await pickFrom(start.model ?? fallback);
    if (model) changeStart({ model });
  } catch (error) {
    tellFailure(error);
  } finally {
    changeStart({ picking: false });
  }
}
export const setStartEffort = (effort: string) => changeStart({ effort });

export const pickModel = () => choose(null);
export const pickEffort = (level: string) => choose(level);

/** A model from the app's list, or a thinking level, for the open deck's conversation. */
async function choose(level: string | null): Promise<void> {
  const mine = chat;
  const here = () => chat === mine;
  if (mine.choosing || mine.retrying) return;
  change(mine, { choosing: true });
  try {
    const now = mine.waiting?.target ?? mine.pending ?? mine.model ?? state.get().fallback;
    const choice = level === null ? await pickFrom(now) : null;
    if (!here() || (level === null && !choice)) return;
    const sdk = await loadSdk();
    if (!sdk) return void toast.error(S.modelUnsupported);
    const deck = page.get().open!.id;
    const { sessionId, messages } = await getJson<Talk>(`/ask?deck=${encodeURIComponent(deck)}`);
    if (!here()) return;
    if (level !== null && !sessionId && state.get().fallback === null && !mine.model)
      return change(mine, { draftEffort: level });
    // The first task can already run before its answer has reached this page: this gives the
    // deck's own Session, or makes its first one.
    const id = sessionId ?? (await ensureSession(choice));
    const row = await readRow(sdk, id);
    if (!here()) return;
    if (choice && key(choice) === key(mine.waiting?.target)) return;
    if (choice && key(choice) === key(row.pendingModel ?? row)) {
      change(mine, { waiting: null });
      return await readSession(id);
    }
    if (row.hasTrace || row.status !== "idle" || messages.some((one) => one.role === "user")) {
      const levels = state.get().levels[key(now)] ?? state.get().thinking;
      const costs = choice
        ? key(choice) !== key(row) && S.modelCost(nameOf(choice))
        : (row.thinkingLevel ?? levels?.defaultLevel) !== level && S.effortCost;
      const title = choice ? S.chooseModel : (levels?.title ?? S.chooseModel);
      if (costs && !(await confirm(title, costs))) return;
    }
    if (!here()) return;
    change(mine, { saving: true });
    if (choice) await switchModel(sdk, mine, id, choice, true);
    else await setEffort(sdk, id, level!);
    if (mine.draftEffort) {
      await setEffort(sdk, id, mine.draftEffort);
      change(mine, { draftEffort: null });
    }
    await readSession(id);
  } catch (error) {
    if (here()) tellFailure(error);
  } finally {
    change(mine, { choosing: false, saving: false });
  }
}

/** Gives the new deck's conversation what was chosen on the start page; answers the model. */
export async function takeStartChoice(): Promise<Model | null> {
  const { model, effort } = state.get().start;
  if (effort !== null) {
    const sdk = await loadSdk();
    const id = await ensureSession(model);
    if (sdk) await setEffort(sdk, id, effort);
  }
  changeStart({ model: null, effort: null });
  return model;
}
