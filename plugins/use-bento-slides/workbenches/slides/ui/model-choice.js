// Session settings come from the host. A choice on the start page belongs to the next deck only.
import { S } from "./strings.js";

const key = (model) => model && JSON.stringify([model.provider, model.modelId]);
const sessionPath = (id) => "/sessions/" + encodeURIComponent(id);
const label = (model) => model?.label || model?.modelId;

export function setupModelChoice({
  $,
  notice,
  send,
  loadSdk,
  currentDeck,
  currentTalk,
  refreshTalk,
}) {
  /** Each model's name and mark, as the app shows it. */
  const shown = new Map();
  let defaultModel;
  let thinking = null;
  let startModel = null;
  let startEffort = null;
  let startPicking = false;
  let railModel, newModel, railEffort, newEffort;
  /** Each model's own thinking options, asked once per model (null while the app answers). */
  const thinkingByModel = new Map();

  /** The model the rail's controls act on. */
  const railModelOf = (deck) =>
    deck?.waitingChoice?.target ?? deck?.pendingModel ?? deck?.model ?? defaultModel;

  /**
   * A model's thinking options: its own levels once the app has answered, the generic ones
   * until then (and from an app that answers every model alike).
   */
  function thinkingFor(model) {
    if (!model) return thinking;
    const k = key(model);
    if (!thinkingByModel.has(k)) {
      thinkingByModel.set(k, null);
      void loadSdk()
        .then((api) =>
          api?.getChatThinkingOptions?.({ provider: model.provider, modelId: model.modelId }),
        )
        .then((levels) => {
          if (!levels) return;
          thinkingByModel.set(k, levels);
          draw();
        })
        .catch(() => thinkingByModel.delete(k));
    }
    return thinkingByModel.get(k) ?? thinking;
  }

  function draw() {
    const deck = currentDeck();
    const fallback = defaultModel === null ? S.pickModel : S.defaultModel;
    railModel?.(
      railModelOf(deck),
      fallback,
      S.chooseModel,
      !deck || !!(deck.choosingModel || deck.retryingChoice),
      !!deck?.choosingModel,
    );
    newModel?.(startModel ?? defaultModel, fallback, S.chooseModel, startPicking, startPicking);
    railEffort?.(
      thinkingFor(railModelOf(deck)),
      deck?.draftEffort ?? deck?.effort,
      !deck || !!deck.choosingModel,
    );
    newEffort?.(thinkingFor(startModel ?? defaultModel), startEffort, startPicking);
    $("send").disabled = !!(deck?.savingChoice || deck?.waitingChoice || deck?.retryingChoice);
    $("rail-reset").disabled = !!deck?.savingChoice;
  }

  function confirm(title, description) {
    const dialog = $("choice-confirm");
    $("choice-title").textContent = title;
    $("choice-description").textContent = description;
    dialog.returnValue = "";
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "switch"), {
        once: true,
      });
      dialog.showModal();
    });
  }

  async function ensureSession(deck, model) {
    const response = await send("/ask/session", "POST", {
      deck: deck.id,
      ...(model ? { model } : {}),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message || body.error || String(response.status));
    return body.sessionId;
  }

  async function setEffort(api, sessionId, thinkingLevel) {
    const response = await fetch(api.apiBase + sessionPath(sessionId), {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ thinkingLevel }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error?.message ?? String(response.status));
    }
  }

  // Only an explicit busy refusal guarantees that the first request was not accepted.
  // Older hosts can still run the ordinary handoff on this Session once it becomes idle.
  async function switchModel(api, deck, id, target, waitIfBusy) {
    try {
      const { status } = await api.transport.post(sessionPath(id) + "/switch-model", {
        provider: target.provider,
        modelId: target.modelId,
        whenIdle: true,
      });
      deck.choiceRead = (deck.choiceRead || 0) + 1;
      deck.waitingChoice = null;
      deck.pendingModel = status === 202 ? target : null;
      // Idle-only hosts do not report a pending target while they summarize the conversation.
      deck.idleHandoff = !waitIfBusy && status === 202 ? target : null;
      if (status === 200) deck.model = target;
    } catch (error) {
      if (
        !waitIfBusy ||
        error.status !== 409 ||
        !["task_in_progress", "compacting"].includes(error.code)
      )
        throw error;
      deck.waitingChoice = { id, target };
    }
    draw();
  }

  // The session and its label lookup are distinct reads. A slower lookup must not repaint
  // an earlier selection over a later reply, or a conversation that was reset.
  async function readSessionModel(deck, id) {
    const revision = (deck.choiceRead = (deck.choiceRead || 0) + 1);
    const api = await loadSdk();
    if (!api) return;
    const {
      body: { session },
    } = await api.transport.get(sessionPath(id));
    async function named(ref) {
      if (!ref) return null;
      const k = key(ref);
      if (!shown.has(k)) {
        const row = await api.getChatModel?.(ref).catch(() => null);
        shown.set(k, { label: row?.label || ref.modelId, mark: row?.mark });
      }
      return { provider: ref.provider, modelId: ref.modelId, ...shown.get(k) };
    }
    const [model, pending] = await Promise.all([named(session), named(session.pendingModel)]);
    if (currentDeck() !== deck || currentTalk().sessionId !== id || deck.choiceRead !== revision)
      return;
    const previous = deck.pendingModel;
    const failure = session.modelSwitchFailure;
    if (failure && failure.id !== deck.seenSwitchFailure && key(previous) === key(failure))
      notice(S.handoffFailed);
    deck.seenSwitchFailure = failure?.id;
    deck.model = model;
    if (session.status !== "compacting" || pending) deck.idleHandoff = null;
    deck.pendingModel = pending ?? deck.idleHandoff;
    deck.effort = session.thinkingLevel ?? null;
    const waiting = deck.waitingChoice;
    if (waiting && waiting.id !== id) deck.waitingChoice = null;
    else if (waiting && !deck.choosingModel && !deck.retryingChoice && session.status === "idle") {
      if (key(waiting.target) !== key(pending ?? model)) {
        deck.retryingChoice = true;
        try {
          await switchModel(api, deck, id, waiting.target, false);
        } catch (error) {
          if (currentDeck() === deck && currentTalk().sessionId === id)
            notice(S.modelFailed(String(error.message || error)));
        } finally {
          deck.retryingChoice = false;
        }
      }
      deck.waitingChoice = null;
    }
    draw();
  }

  async function choose(start, level = null) {
    const deck = currentDeck();
    if (start ? startPicking : !deck || deck.choosingModel || deck.retryingChoice) return;
    if (start) startPicking = true;
    else deck.choosingModel = true;
    draw();
    try {
      const api = await loadSdk();
      if (!api?.chooseChatModel) {
        notice(S.modelUnsupported);
        return;
      }
      let choice = null;
      if (level === null) {
        choice = await api.chooseChatModel(
          start ? (startModel ?? defaultModel) : railModelOf(deck),
        );
        if (!choice) return;
        shown.set(key(choice), { label: label(choice), mark: choice.mark });
      }
      if (start) {
        if (choice) startModel = choice;
        else startEffort = level;
        return;
      }
      if (currentDeck() !== deck) return;
      const talk = currentTalk();
      const initialId = talk.sessionId;
      if (level !== null && !initialId && defaultModel === null && !deck.model) {
        deck.draftEffort = level;
        return;
      }
      // The first task can already be running when its acknowledgement has not reached the
      // rail. This endpoint returns the deck's existing Session or creates its first one.
      const id = initialId ?? (await ensureSession(deck, choice));
      const stillHere = () => {
        const current = currentTalk().sessionId;
        return currentDeck() === deck && (current === initialId || current === id);
      };
      if (!stillHere()) return;
      const {
        body: { session },
      } = await api.transport.get(sessionPath(id));
      if (!stillHere()) return;
      if (choice && key(choice) === key(deck.waitingChoice?.target)) return;
      if (choice && key(choice) === key(session.pendingModel ?? session)) {
        deck.waitingChoice = null;
        await refreshTalk();
        return;
      }
      if (
        session.hasTrace ||
        session.status !== "idle" ||
        talk.messages.some((m) => m.role === "user")
      ) {
        const levels = thinkingFor(railModelOf(deck));
        const copy = choice
          ? key(choice) !== key(session) && S.modelCost(label(choice))
          : (session.thinkingLevel ?? levels?.defaultLevel) !== level && S.effortCost;
        if (copy && !(await confirm(choice ? S.chooseModel : levels.title, copy))) return;
      }
      if (!stillHere()) return;
      deck.savingChoice = true;
      draw();
      if (level !== null) await setEffort(api, id, level);
      else await switchModel(api, deck, id, choice, true);
      if (deck.draftEffort) {
        await setEffort(api, id, deck.draftEffort);
        deck.draftEffort = null;
      }
      await refreshTalk();
    } catch (error) {
      if (start || currentDeck() === deck)
        notice(
          error.name === "WorkbenchHostUnavailable"
            ? S.modelUnsupported
            : S.choiceFailed(String(error.message || error)),
        );
    } finally {
      if (start) startPicking = false;
      else {
        deck.choosingModel = false;
        deck.savingChoice = false;
      }
      draw();
      if (level === null)
        requestAnimationFrame(() => {
          if (start || currentDeck() === deck)
            $(start ? "start-model" : "chat-model")
              .querySelector("button")
              ?.focus();
        });
    }
  }

  async function prepareStart(deck) {
    if (startEffort === null) return;
    const id = await ensureSession(deck, startModel);
    const api = await loadSdk();
    await setEffort(api, id, startEffort);
  }

  void import("./model-control.js")
    .then(({ mountModelControl, mountEffortControl }) => {
      railModel = mountModelControl($("chat-model"), () => void choose(false));
      newModel = mountModelControl($("start-model"), () => void choose(true));
      railEffort = mountEffortControl($("chat-effort"), (level) => void choose(false, level));
      newEffort = mountEffortControl($("start-effort"), (level) => void choose(true, level));
      draw();
      void loadSdk().then((api) => {
        void api
          ?.getChatModel?.()
          .then((model) => {
            defaultModel = model;
            draw();
          })
          .catch(() => {});
        void api
          ?.getChatThinkingOptions?.()
          .then((levels) => {
            thinking = levels;
            draw();
          })
          .catch((error) => notice(S.choiceFailed(error.message)));
      });
    })
    .catch(() => {
      /* Static previews have no host UI runtime. */
    });

  return {
    draw,
    readSessionModel,
    prepareStart,
    startChoice: () => startModel,
    clearStartChoice() {
      startModel = null;
      startEffort = null;
      draw();
    },
    needsModel: (deck) => defaultModel === null && !(deck ? deck.model : startModel),
    pick: (start) => void choose(start),
  };
}
