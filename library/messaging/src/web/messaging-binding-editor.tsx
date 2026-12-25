/**
 * Shared messaging binding editor — ONE implementation behind both the session-row dialog
 * and the conversation's Messaging dock panel (the two hosts differ only in where they
 * place the Save action and the FAQ folds, so the state machine is a hook and the pieces
 * are body components; neither host forks the form).
 *
 * Channel model: a Session keeps at most one saved config PER channel — all of them may
 * sit saved side by side — and AT MOST ONE of them is enabled. The channel selector
 * switches freely between the channel forms (each independently savable, each showing its
 * own configured/enabled state); enabling one channel while another is enabled is gated
 * with a "turn that one off first" hint (the server refuses it too, 409).
 *
 * A channel with nothing stored shows the steps of a first connection, in the order one does them
 * (the kit's Stepper): prepare the bot at the platform, hand over its credentials (typed, or by a
 * scan), write to it. One button saves the credentials and binds the bot; a finished scan binds it
 * by itself. While another channel holds the connection the button only saves, and a line says why.
 *
 * A channel with stored credentials shows the connection: the switch, its state and the probes, then
 * the delivery switches, then the credentials in a fold. The connection switch IS the bind/unbind
 * control: enabling binds the bot to this conversation, turning it off releases it, and the
 * credentials stay saved through both, so several conversations may keep one bot saved and take
 * turns holding it (the server refuses a second live one with 409 `account_enabled_elsewhere`).
 *
 * Secrets: the field always starts empty, a stored secret shows as its mask with a "clear stored …"
 * checkbox (typing unchecks it; applied on Save), blank keeps the stored value, and clearing
 * requires the channel's connection to be disabled first.
 *
 * This file is the shell, and names no channel: whatever differs (a channel's steps, fields, how
 * its draft validates and saves, its probe, its copy) is that channel's half of the form
 * (`channels/<name>/`, listed once in `channels/registry.ts`).
 *
 * The GET is re-polled while the host shows the editor (the hook's `poll` flag) so
 * connect/error flips show up live.
 *
 * A binding lives on the server that runs its Session, and for a Session on a machine that is
 * the machine (`messaging-binding-location.ts`): the editor says where the bot connects from,
 * asks the machine only while it can be asked, and otherwise shows what it last answered
 * (`messaging-binding-cache.ts`) read-only under a notice naming the machine's state. Turning a
 * bot on asks this server first which servers already hold it, and refuses when another one does.
 *
 * Under the settings commit model a delivery switch writes itself, and the credentials wait for Save,
 * which hosts show once the selected channel's form differs from what
 * is stored. Pressing it (or Connect) checks the form (the kit's Forms pattern): each missing or
 * malformed value is said under its field with what to put there, and nothing is sent; after that
 * press the fields are rechecked as they change. The connection switch is the instant control
 * beside them, gated while the form holds unsaved edits. Each host registers the editor's unsaved
 * edits with the shared guard under a scope of its own, so leaving it asks first: the dialog's
 * close, the dock tab's ×, a route change.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type {
  MessagingBindingInfo,
  MessagingBindingsResponse,
  MessagingChannel,
  MessagingRuntimeStatus,
  MessagingUnreachableMachine,
} from "@prismshadow/penguin-library-messaging/vocabulary";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Alert,
  AlertDescription,
  Button,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Fold,
  FoldContent,
  FoldTrigger,
  InsetGroup,
  InsetGroupContent,
  InsetGroupFootnote,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Status,
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
// The app's toasts still render through the UI package's toaster (p4.md).
import { toastError, toastInfo, toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  apiErrorText,
  formatDateTime,
  machineLink,
  useMachines,
  useProject,
  toastApiError,
  toastFailure,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import { cachedBinding, rememberBinding } from "./messaging-binding-cache";
import {
  accountIdOf,
  bindingLocation,
  editorAccess,
  holderConflict,
  holdersNote,
} from "./messaging-binding-location";
import type { MessagingChannelFacts } from "./channels/channel-form";
import { ExternalLink } from "./channels/fields-kit";
import { CHANNEL_FORMS, MESSAGING_CHANNELS, channelForm } from "./channels/registry";
import {
  bindingsToForm,
  emptyMessagingForm,
  formDirty,
  formTestable,
  formToPut,
  formToTest,
  type MessagingDeliveryFields,
  type MessagingFormErrors,
  type MessagingFormState,
} from "./messaging-binding-form";

export type { MessagingChannelFacts } from "./channels/channel-form";

/** How often the visible editor refreshes the runtime status (connects settle within a poll or two). */
const STATUS_POLL_MS = 3000;

/** How long the hint line holds its attention colour after a click on the gated switch. */
const HINT_EMPHASIS_MS = 1500;

/** The kit's status for each connection state: its icon carries the state with the word. */
const STATUS_OF: Record<MessagingRuntimeStatus["state"], RunStatus> = {
  disconnected: "idle",
  connecting: "running",
  connected: "success",
  error: "error",
};

const EMPTY_FACTS: MessagingChannelFacts = {
  secretConfigured: false,
  secretMasked: null,
  enabled: false,
  status: { state: "disconnected" },
  lastChatKnown: false,
  accountId: null,
};

type ChannelFactsMap = Record<MessagingChannel, MessagingChannelFacts>;

/** Every channel with nothing saved. */
function emptyFacts(): ChannelFactsMap {
  return Object.fromEntries(MESSAGING_CHANNELS.map((c) => [c, EMPTY_FACTS])) as ChannelFactsMap;
}

function factsOf(
  binding: MessagingBindingInfo | null,
  status: MessagingRuntimeStatus,
): MessagingChannelFacts {
  if (binding === null) return { ...EMPTY_FACTS, status };
  // The token channels name the field `botTokenMasked`, the App-Secret ones `appSecretMasked`:
  // the same fact — a credential is stored — under the name its own channel gives it.
  const masked = channelForm(binding.channel).secretMasked(binding);
  return {
    secretConfigured: masked !== undefined,
    secretMasked: masked ?? null,
    enabled: binding.enabled,
    status,
    lastChatKnown: binding.lastChatKnown,
    accountId: accountIdOf(binding),
  };
}

function factsFromList(res: MessagingBindingsResponse): ChannelFactsMap {
  const map = emptyFacts();
  for (const entry of res.bindings) {
    // A channel this build has no form for (a newer server's) has nowhere to be shown.
    if (!Object.hasOwn(CHANNEL_FORMS, entry.binding.channel)) continue;
    map[entry.binding.channel] = factsOf(entry.binding, entry.status);
  }
  return map;
}

/** Everything a host renders the editor from: state + handlers, one instance per session. */
export interface MessagingBindingEditorState {
  /** The Session being edited (flows that talk to the API from inside the body need it). */
  sessionId: string;
  /** The machine the binding runs on, named by its ssh alias; null for this server's Session. */
  location: { machineId: string; alias: string } | null;
  /**
   * Whether the binding's server may be asked anything now. Not live, the editor sends nothing:
   * every control is disabled and `reason` says why over what the machine last answered, read
   * at `asOf` (null: never, in this browser).
   */
  access: { live: boolean; reason: string | null; asOf: string | null };
  /** After an enable: which machines could not be asked whether they hold the bot (null: none). */
  holdersNote: { channel: MessagingChannel; text: string } | null;
  /** null until the stored bindings have been loaded (hosts show nothing until then). */
  form: MessagingFormState | null;
  patchForm(patch: Partial<MessagingFormState>): void;
  /** The selector's write: switches which channel's form shows (both stay editable). */
  selectChannel(channel: MessagingChannel): void;
  /** Per-channel server-side facts (secret / enabled / status / chat-known). */
  channels: ChannelFactsMap;
  /** What is wrong with the selected channel's draft, per field, once it has unsaved edits. */
  fieldErrors: MessagingFormErrors;
  /** Unsaved edits on the SELECTED channel (a typed secret and a checked clear box count). */
  dirty: boolean;
  /** The selected channel's draft can be sent as it is. */
  valid: boolean;
  /** Unsaved edits on ANY channel's form — every form stays editable across a switch, so this is what closing the editor throws away. */
  unsavedAny: boolean;
  /** Puts every channel's form back to what is stored: what the leave prompt's "discard" runs. */
  discard(): void;
  busy: boolean;
  toggling: boolean;
  testing: boolean;
  sendingTest: boolean;
  /** The credential probe needs a testable credential: the selected channel's draft or stored secret. */
  testable: boolean;
  /** A save or a toggle is in flight: the switch is natively disabled until it settles. */
  toggleBusy: boolean;
  /**
   * What must happen before the switch may enable the selected channel (null when nothing
   * must). The switch only looks disabled while gated: a click explains instead of toggling.
   */
  enableGate: EnablePrerequisite | null;
  /** The id hosts give their Save action, so a switch gated on unsaved edits can focus it. */
  saveButtonId: string;
  /**
   * A flow OUTSIDE the form saved this channel's binding — either scan-to-connect, whose
   * credentials never pass through the browser. Folds the result into that channel's facts
   * and the form baseline as a Save would, and turns the bot on: a scan asks for the connection.
   */
  adoptBinding(binding: MessagingBindingInfo): void;
  save(): Promise<void>;
  /** Writes one delivery switch of the selected channel at once, with the stored credentials kept. */
  setDelivery(patch: Partial<MessagingDeliveryFields>): Promise<void>;
  /** A delivery switch is being written; a second flip waits for it. */
  delivering: boolean;
  /**
   * A first connection in one press: stores the selected channel's credentials and, unless another
   * channel holds the connection, turns this one on.
   */
  connect(): Promise<void>;
  /** The channel's credentials are stored: the panel shows the connection rather than its steps. */
  configured: boolean;
  /** The channel that holds this conversation's connection, if any. */
  enabledChannel: MessagingChannel | null;
  toggleEnabled(next: boolean): Promise<void>;
  testConnection(): Promise<void>;
  sendTestMessage(): Promise<void>;
}

/** The unmet prerequisite that keeps the selected channel from being enabled. */
export interface EnablePrerequisite {
  /** The sentence the hint line shows, and a click on the switch repeats as a toast. */
  hint: string;
  /** The click lands on Save; false when the fix is turning another channel off, not on this form. */
  toSave: boolean;
}

/**
 * Why a channel with stored credentials cannot be enabled yet, strongest reason first: another
 * channel holds the connection, the form has unsaved edits. Null when it can, and always while it is enabled: turning a live connection off is never gated.
 */
export function enablePrerequisite({
  channel,
  facts,
  enabledChannel,
  dirty,
}: {
  channel: MessagingChannel;
  facts: Pick<MessagingChannelFacts, "enabled">;
  /** The channel enabled on this Session, if any. */
  enabledChannel: MessagingChannel | null;
  /** Unsaved edits on the selected channel's form. */
  dirty: boolean;
}): EnablePrerequisite | null {
  if (facts.enabled) return null;
  if (enabledChannel !== null && enabledChannel !== channel) {
    return {
      hint: S.messaging.otherEnabledHint(S.messaging.channelName[enabledChannel]),
      toSave: false,
    };
  }
  if (dirty) return { hint: S.messaging.saveBeforeEnable, toSave: true };
  return null;
}

export function useMessagingBinding(
  sessionId: string,
  opts: {
    /** Keep the status poll running (hosts pass their visibility, e.g. the dock tab's `active`). */
    poll: boolean;
    /** Fired when the ENABLED channel changed (null = none); callers refresh their row/list indicator. */
    onChanged?: (sessionId: string, channel: MessagingChannel | null) => void;
    /** Fired when the initial load fails (the dialog closes itself; the panel shows its own retry). */
    onLoadFailed?: () => void;
  },
): MessagingBindingEditorState {
  const { poll, onChanged, onLoadFailed } = opts;
  const projectId = useProject().currentProject?.projectId ?? null;
  const machines = useMachines();
  const { machineId } = bindingLocation(sessionId);
  const link = machineId === null ? null : machineLink(machines.state, machines.settled, machineId);
  /** The machine's ssh alias, its id until the list has named it. */
  const alias =
    machineId === null
      ? null
      : (machines.state?.machines.find((m) => !m.local && m.machineId === machineId)?.alias ??
        machineId);
  /** When the state on screen was last read from the machine, tagged with its Session. */
  const [readAt, setReadAt] = useState<{ sessionId: string; at: string } | null>(null);
  const asOf = readAt?.sessionId === sessionId ? readAt.at : null;
  const access = editorAccess(link, alias ?? "", asOf);
  const live = access.live;
  const [note, setNote] = useState<{ channel: MessagingChannel; text: string } | null>(null);
  const [form, setForm] = useState<MessagingFormState | null>(null);
  /** What the form last loaded/saved — the dirty check compares against it. */
  const [baseline, setBaseline] = useState<MessagingFormState | null>(null);
  const [channels, setChannels] = useState<ChannelFactsMap>(emptyFacts);
  const [busy, setBusy] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const saveButtonId = useId();
  // The form is checked on Save (the kit's Forms pattern); after the first press, as it changes.
  const [submitted, setSubmitted] = useState(false);

  /**
   * Which session the form was filled for, on which server, and from what: a live read, or the
   * machine's last answer remembered in this browser (the initial load runs once per session,
   * not per poll flip). The server is part of it: the same id read from another server is
   * another binding.
   */
  const loadedFor = useRef<{
    sessionId: string;
    machineId: string | null;
    live: boolean;
  } | null>(null);
  /**
   * The whole binding as last answered — a read, or a read amended by each write's answer — and
   * written down for a Session on a machine (`messaging-binding-cache.ts`), so what shows while
   * the machine is away is what was last on screen, a switch flipped a moment before included.
   */
  const known = useRef<MessagingBindingsResponse | null>(null);
  const remember = (res: MessagingBindingsResponse): void => {
    known.current = res;
    if (machineId === null) return;
    const at = new Date().toISOString();
    setReadAt({ sessionId, at });
    if (projectId !== null) rememberBinding(projectId, machineId, sessionId, res, at);
  };

  // Initial load fills the form; the poll afterwards refreshes ONLY the per-channel
  // facts (stored / secret / enabled / status / chat-known), never the fields being
  // edited. A re-shown editor (the dock keeps hidden tabs mounted, `poll` flips back on)
  // only resumes that refresh: the form survives hide/show untouched.
  //
  // A Session on a machine out of reach is asked nothing (nor while the machines list has not
  // answered): the form shows what the machine last answered, read-only, and the first read
  // runs the moment it is back. A form already filled by a live read stays as it is when the
  // machine drops — it is newer than anything remembered — and only its poll stops.
  useEffect(() => {
    let cancelled = false;
    const current = loadedFor.current;
    const same =
      current !== null && current.sessionId === sessionId && current.machineId === machineId;
    const fresh = !same;
    const fill = (res: MessagingBindingsResponse) => {
      setChannels(factsFromList(res));
      const initialForm = bindingsToForm(res.bindings.map((b) => b.binding));
      setForm(initialForm);
      setBaseline(initialForm);
    };
    if (!live) {
      if (!fresh) return;
      // A swapped session must never show the previous one's fields.
      setForm(null);
      setBaseline(null);
      known.current = null;
      if (link === "unknown") return; // the list will say where it stands; this runs again then
      loadedFor.current = { sessionId, machineId, live: false };
      const remembered =
        machineId !== null && projectId !== null
          ? cachedBinding(projectId, machineId, sessionId)
          : null;
      if (remembered !== null) {
        known.current = remembered.res;
        fill(remembered.res);
        setReadAt({ sessionId, at: remembered.at });
      }
      return;
    }
    let initialDone = same && current.live;
    const refresh = async (initial: boolean) => {
      try {
        const res = await api.getMessagingBinding(sessionId);
        if (cancelled) return;
        setChannels(factsFromList(res));
        remember(res);
        if (initial) {
          fill(res);
          initialDone = true;
        }
      } catch (e) {
        if (cancelled) return;
        if (initial) {
          initialDone = true; // reported; a retry is the host's call, not a silent loop
          toastApiError(e);
          onLoadFailed?.();
        }
      }
    };
    if (!initialDone) {
      if (fresh) {
        // A swapped session must never show the previous one's fields while its load runs. A
        // remembered answer of the same one stays on screen until the live one replaces it.
        setForm(null);
        setBaseline(null);
        known.current = null;
      }
      loadedFor.current = { sessionId, machineId, live: true };
      void refresh(true);
    }
    const timer = poll ? setInterval(() => void refresh(false), STATUS_POLL_MS) : null;
    return () => {
      cancelled = true;
      if (timer !== null) clearInterval(timer);
      // An initial load cancelled mid-flight (poll flipped, the machine dropped, host unmounted)
      // must retry on the next run instead of leaving the form permanently unloaded.
      if (!initialDone && loadedFor.current?.sessionId === sessionId) loadedFor.current = null;
    };
    // Only the session, the poll flag and where the binding can be read from may restart the
    // effect: onLoadFailed's identity would otherwise re-run it every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, poll, live, link, machineId, projectId]);

  const patchForm = (patch: Partial<MessagingFormState>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const selectChannel = (channel: MessagingChannel) => {
    // Each channel's form is checked on its own Save.
    setSubmitted(false);
    patchForm({ channel });
  };

  const selected: MessagingChannel = form?.channel ?? MESSAGING_CHANNELS[0];
  const facts = channels[selected];
  const enabledChannel: MessagingChannel | null =
    MESSAGING_CHANNELS.find((channel) => channels[channel].enabled) ?? null;
  const dirty = form !== null && baseline !== null && formDirty(form, baseline);
  const unsavedAny =
    form !== null &&
    baseline !== null &&
    MESSAGING_CHANNELS.some((channel) => formDirty({ ...form, channel }, baseline));
  /** The selected channel's draft as Save would send it, or what is wrong with it. */
  const built = form === null ? null : formToPut(form, channels[form.channel].secretConfigured);
  const valid = built !== null && built.ok;
  const fieldErrors: MessagingFormErrors =
    submitted && built !== null && !built.ok ? built.errors : {};
  const discard = () => {
    setForm((prev) =>
      prev !== null && baseline !== null ? { ...baseline, channel: prev.channel } : prev,
    );
  };

  /** What a write answered, as that channel's facts and as what is remembered of the machine. */
  const noteAnswer = (
    channel: MessagingChannel,
    binding: MessagingBindingInfo | null,
    status: MessagingRuntimeStatus,
  ): void => {
    setChannels((prev) => ({ ...prev, [channel]: factsOf(binding, status) }));
    if (known.current !== null) {
      const others = known.current.bindings.filter((entry) => entry.binding.channel !== channel);
      remember({ bindings: binding === null ? others : [...others, { binding, status }] });
    }
  };

  /** One channel's PUT/state response lands only in that channel's facts + form baseline. */
  const applyChannel = (
    channel: MessagingChannel,
    binding: MessagingBindingInfo | null,
    status: MessagingRuntimeStatus,
  ): void => {
    noteAnswer(channel, binding, status);
    if (binding !== null) {
      const sub = { [channel]: bindingsToForm([binding])[channel] } as Partial<MessagingFormState>;
      setForm((prev) => (prev ? { ...prev, ...sub } : prev));
      setBaseline((prev) => (prev ? { ...prev, ...sub } : prev));
    }
  };

  /** A channel test the platform failed: its words, and a report holding the platform's own. */
  const testFailed = (channel: string, text: string, error: string | undefined) =>
    toastFailure(
      toldFailure(text, {
        what: "a messaging channel test failed",
        facts: [["Channel", channel]],
        detail: error ?? null,
      }),
    );

  const testConnection = async () => {
    if (!form) return;
    setTesting(true);
    try {
      const draft = formToTest(form);
      const outcome = await channelForm(draft.channel).test(
        sessionId,
        "body" in draft ? draft.body : undefined,
      );
      for (const notice of outcome.notices) {
        if (notice.tone === "error") testFailed(draft.channel, notice.text, outcome.error);
        else if (notice.tone === "info") toastInfo(notice.text);
        else toastSuccess(notice.text);
      }
    } catch (e) {
      toastApiError(e, { text: S.messaging.testFail(apiErrorText(e)) });
    } finally {
      setTesting(false);
    }
  };

  const sendTestMessage = async () => {
    setSendingTest(true);
    try {
      await api.sendMessagingTestMessage(sessionId, selected);
      toastSuccess(S.messaging.testMessageSent);
    } catch (e) {
      toastApiError(e);
    } finally {
      setSendingTest(false);
    }
  };

  /** Persists the selected channel's credentials and preferences; what was stored, or null when nothing was. */
  const store = async (): Promise<MessagingBindingInfo | null> => {
    if (built === null) return null;
    setSubmitted(true);
    if (!built.ok) {
      // The fields mark themselves invalid on this render; put the caret in the first, and show it
      // with its label: the focus alone would leave the box cut at the panel's edge.
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>(
          `[data-messaging-form="${saveButtonId}"] [aria-invalid="true"]`,
        );
        first?.focus({ preventScroll: true });
        first?.closest('[data-slot="field"]')?.scrollIntoView?.({ block: "center" });
      });
      return null;
    }
    setBusy(true);
    try {
      const res = await channelForm(built.channel).put(sessionId, built.body);
      applyChannel(built.channel, res.binding, res.status);
      setSubmitted(false);
      return res.binding;
    } catch (e) {
      toastApiError(e);
      return null;
    } finally {
      setBusy(false);
    }
  };

  /** Save has no connection side effect: the switch owns that. */
  const save = async () => {
    if ((await store()) !== null) toastSuccess(S.common.saved);
  };

  /**
   * One delivery switch, on the gesture. Form and baseline move together, so it never counts as an
   * edit, and credentials being typed beside it stay as they are; a refused write moves both back.
   */
  const setDelivery = async (patch: Partial<MessagingDeliveryFields>) => {
    if (form === null || baseline === null || delivering) return;
    const channel = form.channel;
    const before = baseline[channel];
    const move = (part: Partial<MessagingDeliveryFields>) => {
      const moved = (prev: MessagingFormState | null) =>
        prev && ({ ...prev, [channel]: { ...prev[channel], ...part } } as MessagingFormState);
      setForm(moved);
      setBaseline(moved);
    };
    const stored = formToPut(
      { ...baseline, channel, [channel]: { ...before, ...patch } } as MessagingFormState,
      true,
    );
    if (!stored.ok) return;
    setDelivering(true);
    move(patch);
    try {
      const res = await channelForm(channel).put(sessionId, stored.body);
      noteAnswer(channel, res.binding, res.status);
    } catch (e) {
      move({
        linePerMessage: before.linePerMessage,
        finalReplyOnly: before.finalReplyOnly,
        renderMarkdown: before.renderMarkdown,
      });
      toastApiError(e);
    } finally {
      setDelivering(false);
    }
  };

  const connect = async () => {
    const binding = await store();
    if (binding === null) return;
    if (enabledChannel === null) await enable(binding.channel, accountIdOf(binding), true);
    else toastSuccess(S.common.saved);
  };

  /**
   * Connects or disconnects one channel with its stored credentials (the switch, Connect, a scan). Turning it
   * on asks this server first which servers already hold that bot: one other than the binding's
   * own refuses here, before anything is sent to it, and machines that could not be asked are
   * named once the enable has gone through. The switch changes no field, so edits stay as typed.
   */
  const enable = async (channel: MessagingChannel, accountId: string | null, next: boolean) => {
    setToggling(true);
    setNote(null);
    try {
      let unasked: MessagingUnreachableMachine[] = [];
      if (next && accountId !== null && projectId !== null) {
        const found = await api.getMessagingAccountHolders(projectId, channel, accountId);
        const conflict = holderConflict(found.holders, machineId);
        if (conflict !== null) {
          toastError(S.messaging.accountHeldOn(conflict.alias));
          return;
        }
        unasked = found.unreachable;
      }
      const res = await api.setMessagingBindingState(sessionId, channel, next);
      noteAnswer(channel, res.binding, res.status);
      const unchecked = res.binding?.enabled === true ? holdersNote(unasked, machineId) : null;
      if (unchecked !== null) setNote({ channel, text: unchecked });
      onChanged?.(sessionId, next && res.binding?.enabled === true ? channel : null);
    } catch (e) {
      toastApiError(e);
    } finally {
      setToggling(false);
    }
  };

  const toggleEnabled = (next: boolean) => enable(selected, facts.accountId, next);

  // Enabling needs no unsaved edits, and the other channels dark;
  // disabling is always allowed. Nothing gates a switch that cannot be pressed at all.
  const enableGate = live
    ? enablePrerequisite({ channel: selected, facts, enabledChannel, dirty })
    : null;

  return {
    sessionId,
    location: machineId === null ? null : { machineId, alias: alias ?? machineId },
    access: { live, reason: access.reason, asOf },
    holdersNote: note,
    form,
    patchForm,
    selectChannel,
    channels,
    fieldErrors,
    dirty,
    valid,
    unsavedAny,
    discard,
    busy,
    toggling,
    testing,
    sendingTest,
    testable: form !== null && formTestable(form, facts.secretConfigured),
    toggleBusy: toggling || busy,
    enableGate,
    saveButtonId,
    adoptBinding: (binding) => {
      applyChannel(binding.channel, binding, channels[binding.channel].status);
      if (enabledChannel === null) void enable(binding.channel, accountIdOf(binding), true);
    },
    save,
    setDelivery,
    delivering,
    connect,
    configured: facts.secretConfigured,
    enabledChannel,
    toggleEnabled,
    testConnection,
    sendTestMessage,
  };
}

/**
 * One delivery preference: a row with its switch, written as it is flipped, and its semantics behind the label's "?".
 * What the option does to a reply is read once, then stepped over on every later visit.
 */
function DeliveryOptionRow({
  id,
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  /** A node rather than a string because one channel's answer needs a second paragraph. */
  help: ReactNode;
  checked: boolean;
  /** A write is in flight, or the binding's machine is out of reach. */
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Item size="sm" data-disabled={disabled || undefined}>
      <ItemContent>
        <ItemTitle>
          <FieldLabel htmlFor={id} info={help}>
            {label}
          </FieldLabel>
        </ItemTitle>
      </ItemContent>
      <ItemActions>
        <Switch
          id={id}
          checked={checked}
          disabled={disabled}
          onCheckedChange={(next) => onChange(next)}
        />
      </ItemActions>
    </Item>
  );
}

/**
 * Where the binding runs, above everything else: the machine its bot connects from while that
 * machine answers, or the notice saying why it cannot be asked and how old the state under it
 * is. Nothing for this server's own conversations.
 */
function BindingWhere({ b }: { b: MessagingBindingEditorState }) {
  if (b.access.reason !== null) {
    return (
      <Alert variant="warning" role="status">
        <TriangleAlertIcon />
        <AlertDescription>{b.access.reason}</AlertDescription>
      </Alert>
    );
  }
  if (b.location === null || !b.access.live) return null;
  return <p className="text-sm text-muted-foreground">{S.messaging.runsOn(b.location.alias)}</p>;
}

/**
 * A status line that may run long (a platform's error): two lines, with "Show more" for the
 * rest — readable on touch, where a hover never comes.
 */
function StatusLine({ children }: { children: ReactNode }) {
  return (
    <ClampedText lines={2}>
      <ClampedTextContent render={<p />} className="text-xs wrap-break-word text-muted-foreground">
        {children}
      </ClampedTextContent>
      <ClampedTextTrigger />
    </ClampedText>
  );
}

/** A list of things to do, in order. */
function SetupSteps({ steps }: { steps: readonly string[] }) {
  return (
    <ol className="list-decimal space-y-1 ps-4">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

/**
 * A first connection, in the order one does it: the bot at the platform, its credentials here, a
 * message to it. The steps say where one stands by what is on the form: with a credential typed,
 * the bot exists.
 */
function FirstConnection({
  b,
  spec,
  started,
  readOnly,
  children,
}: {
  b: MessagingBindingEditorState;
  spec: ReturnType<typeof channelForm>;
  /** Something is typed on the form. */
  started: boolean;
  readOnly: boolean;
  /** The channel's credential section, given the button that sends typed credentials. */
  children: (submit: ReactNode) => ReactNode;
}) {
  const per = spec.copy();
  const { source, tutorial } = spec;
  const rule = spec.rule?.();
  const prepared = per.setupTitle === undefined;
  const working = b.busy || b.toggling;
  const connects = b.enabledChannel === null;
  return (
    <Stepper orientation="vertical" value={started && !prepared ? 1 : 0}>
      {!prepared && (
        <StepperItem>
          <StepperIndicator />
          <StepperContent className="flex-1 gap-2">
            <StepperTitle>{per.setupTitle}</StepperTitle>
            <div className="text-muted-foreground">
              <SetupSteps steps={per.setupSteps} />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {source !== null && <ExternalLink href={source.href} label={source.label()} />}
              {tutorial !== null && <ExternalLink href={tutorial} label={S.messaging.tutorial} />}
            </div>
          </StepperContent>
        </StepperItem>
      )}
      <StepperItem>
        <StepperIndicator />
        <StepperContent className="flex-1 gap-3">
          <StepperTitle>{per.connectTitle}</StepperTitle>
          {prepared && (
            <div className="text-muted-foreground">
              <SetupSteps steps={per.setupSteps} />
            </div>
          )}
          {per.connectHint !== undefined && <FieldDescription>{per.connectHint}</FieldDescription>}
          <FieldGroup>
            {children(
              <div className="flex flex-col items-start gap-2">
                <Button
                  variant={spec.scanFirst === true ? "outline" : "default"}
                  disabled={working || readOnly}
                  onClick={() => void b.connect()}
                >
                  {connects
                    ? working
                      ? S.messaging.status.connecting
                      : S.messaging.connect
                    : working
                      ? S.common.saving
                      : S.common.save}
                </Button>
                {b.enabledChannel !== null && (
                  <FieldDescription>
                    {S.messaging.otherEnabledHint(S.messaging.channelName[b.enabledChannel])}
                  </FieldDescription>
                )}
              </div>,
            )}
          </FieldGroup>
        </StepperContent>
      </StepperItem>
      <StepperItem>
        <StepperIndicator />
        <StepperContent className="flex-1">
          <StepperTitle>{per.finishTitle}</StepperTitle>
          <StepperDescription>{per.finishHint}</StepperDescription>
          {rule !== undefined && <StepperDescription>{rule}</StepperDescription>}
        </StepperContent>
      </StepperItem>
    </Stepper>
  );
}

/**
 * The connection of a channel with stored credentials: the switch (what flipping it does, and what
 * keeps it from turning on), what the connection is right now with its own observations and
 * failures, and the two probes.
 */
function ConnectionSection({
  b,
  facts,
  readOnly,
  ids,
  hintEmphasized,
  explainGate,
  noChatReason,
}: {
  b: MessagingBindingEditorState;
  facts: MessagingChannelFacts;
  readOnly: boolean;
  ids: { toggle: string; bind: string; hint: string; noChat: string };
  hintEmphasized: boolean;
  explainGate: (gate: EnablePrerequisite) => void;
  noChatReason: string | null;
}) {
  const gate = b.enableGate;
  const note = b.holdersNote?.channel === b.form?.channel ? b.holdersNote?.text : null;
  const status = facts.status;
  const sendDisabled =
    b.sendingTest || b.busy || status.state !== "connected" || !facts.lastChatKnown || readOnly;
  return (
    <>
      {/* The failure the connection is in now: the platform's words name what to do. */}
      {status.state === "error" && status.lastError !== undefined && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertDescription>
            <ClampedText lines={3}>
              <ClampedTextContent render={<p />} className="wrap-break-word">
                {status.lastError}
              </ClampedTextContent>
              <ClampedTextTrigger />
            </ClampedText>
          </AlertDescription>
        </Alert>
      )}
      <InsetGroup data-messaging-connection="">
        <InsetGroupContent>
          <Item size="sm" data-disabled={readOnly || undefined}>
            <ItemContent>
              <ItemTitle>
                <FieldLabel htmlFor={ids.toggle}>{S.messaging.enabled}</FieldLabel>
              </ItemTitle>
              {/* Flipping it on is the bind and off the unbind; the credentials stay either way. */}
              <ItemDescription id={ids.bind}>{S.messaging.bindByEnableHint}</ItemDescription>
              {/* What makes it available. Lit for a moment after a click on the gated switch, which
                  also repeats it as a toast. */}
              {gate !== null && (
                <ItemDescription
                  id={ids.hint}
                  className={hintEmphasized ? "text-foreground" : undefined}
                >
                  {gate.hint}
                </ItemDescription>
              )}
              {/* The enable went through without some machine being asked whether it holds this
                  bot: named here until the next toggle. */}
              {note != null && <ItemDescription>{note}</ItemDescription>}
            </ItemContent>
            <ItemActions>
              {/* Natively disabled only while a request is in flight or nothing can be asked. A
                  missing prerequisite leaves it clickable (aria-disabled), because a control that
                  ignores a click never says what it is waiting for. */}
              <Switch
                id={ids.toggle}
                checked={facts.enabled}
                disabled={b.toggleBusy || readOnly}
                aria-describedby={gate !== null ? `${ids.bind} ${ids.hint}` : ids.bind}
                {...(gate !== null ? { "aria-disabled": true, className: "opacity-50" } : {})}
                onCheckedChange={(v) => {
                  if (gate !== null) explainGate(gate);
                  else void b.toggleEnabled(v);
                }}
              />
            </ItemActions>
          </Item>
          <Item size="sm">
            <ItemContent>
              {/* Read-only, the state is the machine's last answer, not a live one: it says so, and
                  drops the status icon, so a cached "connected" never reads as live. */}
              <ItemTitle>
                {readOnly ? S.messaging.statusLastKnown : S.messaging.statusLabel}
              </ItemTitle>
              {/* A failure the connection has already recovered from: `lastError` is wiped the
                  moment the state leaves `error`, so a connector that flaps (a second program
                  polling the same bot token) would otherwise leave the symptom and no cause. */}
              {status.state !== "error" && status.lastConnectionError !== undefined && (
                <StatusLine>
                  {S.messaging.lastConnectionError(
                    formatDateTime(status.lastConnectionError.at),
                    status.lastConnectionError.detail,
                  )}
                </StatusLine>
              )}
              {/* What this connection has seen: "connected" says only that the socket is up, and a
                  bot muted by group privacy is connected with no error, forever. Reset with every
                  (re)connect, hence "since this connection opened". */}
              {status.state !== "disconnected" && (
                <ItemDescription>
                  {status.lastInboundAt !== undefined
                    ? S.messaging.inboundLastAt(formatDateTime(status.lastInboundAt))
                    : S.messaging.inboundNone}
                </ItemDescription>
              )}
              {/* A failure after a message arrived: which stage it was sends the reader to the
                  Session or to the bot's permissions. Replies the platform holds for the user's
                  next message (WeChat) say so instead, since their remedy is different. */}
              {status.heldReplySince !== undefined ? (
                <ItemDescription>
                  {S.messaging.repliesHeld(formatDateTime(status.heldReplySince))}
                </ItemDescription>
              ) : (
                status.lastDeliveryError !== undefined && (
                  <StatusLine>
                    {status.lastDeliveryError.stage === "inbound"
                      ? S.messaging.deliveryFailedInbound(
                          formatDateTime(status.lastDeliveryError.at),
                          status.lastDeliveryError.detail,
                        )
                      : S.messaging.deliveryFailedSend(
                          formatDateTime(status.lastDeliveryError.at),
                          status.lastDeliveryError.detail,
                        )}
                  </StatusLine>
                )
              )}
            </ItemContent>
            <ItemActions>
              {readOnly ? (
                <span className="text-sm text-muted-foreground">
                  {S.messaging.status[status.state]}
                </span>
              ) : (
                <Status status={STATUS_OF[status.state]}>{S.messaging.status[status.state]}</Status>
              )}
            </ItemActions>
          </Item>
          {/* The probes: standalone buttons, results as toasts. */}
          <Item size="sm">
            <ItemContent>
              <ItemTitle>{S.messaging.testLabel}</ItemTitle>
              {/* Off for want of a chat: the line says what makes it available. Off because the
                  connection is not up, the status above already says so. */}
              {noChatReason !== null && (
                <ItemDescription id={ids.noChat}>{noChatReason}</ItemDescription>
              )}
            </ItemContent>
            <ItemActions>
              <Button
                variant="outline"
                size="sm"
                disabled={b.testing || b.busy || !b.testable || readOnly}
                onClick={() => void b.testConnection()}
              >
                {b.testing ? S.messaging.testing : S.messaging.test}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={sendDisabled}
                {...(noChatReason !== null ? { "aria-describedby": ids.noChat } : {})}
                onClick={() => void b.sendTestMessage()}
              >
                {b.sendingTest ? S.messaging.sendingTestMessage : S.messaging.sendTestMessage}
              </Button>
            </ItemActions>
          </Item>
        </InsetGroupContent>
      </InsetGroup>
    </>
  );
}

/**
 * The editor's body: where it runs (for a conversation on a machine), the channel Tabs, and in the
 * selected channel's panel the steps of a first connection or, with credentials stored, the
 * connection, the delivery switches and the credentials in a fold. Hosts place their Save action,
 * while there are unsaved credentials, after it and `MessagingBindingHelp` below that.
 */
export function MessagingBindingBody({ b }: { b: MessagingBindingEditorState }) {
  // Per-instance ids: a dialog and a dock panel may be open on the same Session at once, and a
  // fixed id would send one's focus into the other.
  const idBase = useId();
  const [hintEmphasized, setHintEmphasized] = useState(false);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const emphasisTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (emphasisTimer.current !== null) clearTimeout(emphasisTimer.current);
    };
  }, []);
  const { form } = b;
  // Nothing loaded: the notice alone when the machine is out of reach with nothing remembered.
  if (!form) return <BindingWhere b={b} />;
  const channel = form.channel;
  const facts = b.channels[channel];
  /** The binding's machine is out of reach: every control shows what was saved and takes nothing. */
  const readOnly = !b.access.live;
  const spec = channelForm(channel);
  /** The id a channel's field carries, by the name its form gives it (`app-id`, `bot-token`…). */
  const fieldId = (name: string) => `${idBase}-${name}`;
  const ids = {
    hint: `${idBase}-enable-hint`,
    bind: `${idBase}-bind-hint`,
    toggle: `${idBase}-enabled`,
    noChat: `${idBase}-no-chat`,
  };
  /**
   * A click on the switch while a prerequisite is unmet sends nothing. It repeats the hint as
   * a toast, lifts the hint line to ink for a moment, and moves focus to Save when that is the
   * missing step. A click while the line is still lit skips the toast, so a few quick presses do
   * not stack copies of one sentence.
   */
  const explainGate = (prerequisite: EnablePrerequisite) => {
    if (emphasisTimer.current === null) toastInfo(prerequisite.hint);
    else clearTimeout(emphasisTimer.current);
    setHintEmphasized(true);
    emphasisTimer.current = setTimeout(() => {
      emphasisTimer.current = null;
      setHintEmphasized(false);
    }, HINT_EMPHASIS_MS);
    if (prerequisite.toSave) document.getElementById(b.saveButtonId)?.focus();
  };
  // The selected channel's sub-state, and the patch that writes part of it back. Every
  // sub-state carries the three delivery preferences.
  const fields = form[channel];
  const patchFields = (patch: Partial<MessagingDeliveryFields>) =>
    b.patchForm({ [channel]: { ...fields, ...patch } } as Partial<MessagingFormState>);
  const finalReplyOnlyNote = spec.finalReplyOnlyNote?.();
  const rule = spec.rule?.();
  const noChatReason =
    facts.status.state === "connected" && !facts.lastChatKnown && !readOnly
      ? spec.copy().testMessageNoChat
      : null;
  const credentials = (submit: ReactNode) => (
    <spec.Fields
      sessionId={b.sessionId}
      fields={fields}
      patch={patchFields}
      facts={facts}
      errors={b.fieldErrors}
      readOnly={readOnly}
      fieldId={fieldId}
      submit={submit}
      onBound={(binding) => b.adoptBinding(binding)}
    />
  );
  return (
    <div className="flex flex-col gap-6" data-messaging-form={b.saveButtonId}>
      <BindingWhere b={b} />
      {/* One panel per channel: each channel's config is saved on its own, so the Tabs switch
          forms rather than pick a value. They stay live while the rest is read-only: what each
          channel was last saved as is worth reading. */}
      <Tabs value={channel} onValueChange={(v) => b.selectChannel(v as MessagingChannel)}>
        <TabsList variant="line" overflow="menu" aria-label={S.messaging.channelLabel}>
          {MESSAGING_CHANNELS.map((value) => (
            <TabsTrigger key={value} value={value}>
              {S.messaging.channelName[value]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={channel} className="flex flex-col gap-6 pt-4">
          {!b.configured ? (
            <FirstConnection b={b} spec={spec} started={b.dirty} readOnly={readOnly}>
              {credentials}
            </FirstConnection>
          ) : (
            <>
              <ConnectionSection
                b={b}
                facts={facts}
                readOnly={readOnly}
                ids={ids}
                hintEmphasized={hintEmphasized}
                explainGate={explainGate}
                noChatReason={noChatReason}
              />
              {/* Order is the order they take effect in: which messages are sent, how each is
                  split, how each is rendered. QQ, where holding the reply to the run's end loses a
                  long run's output, adds its note to the first option's explanation. */}
              <InsetGroup>
                <InsetGroupLabel>{S.messaging.repliesTitle}</InsetGroupLabel>
                <InsetGroupContent>
                  <DeliveryOptionRow
                    id={fieldId("final-reply-only")}
                    label={S.messaging.finalReplyOnly}
                    help={
                      finalReplyOnlyNote !== undefined ? (
                        <>
                          <p>{S.messaging.finalReplyOnlyHelp}</p>
                          <p className="mt-2">{finalReplyOnlyNote}</p>
                        </>
                      ) : (
                        S.messaging.finalReplyOnlyHelp
                      )
                    }
                    checked={fields.finalReplyOnly}
                    disabled={readOnly || b.delivering || b.busy}
                    onChange={(v) => void b.setDelivery({ finalReplyOnly: v })}
                  />
                  <DeliveryOptionRow
                    id={fieldId("line-per-message")}
                    label={S.messaging.linePerMessage}
                    help={S.messaging.linePerMessageHelp}
                    checked={fields.linePerMessage}
                    disabled={readOnly || b.delivering || b.busy}
                    onChange={(v) => void b.setDelivery({ linePerMessage: v })}
                  />
                  <DeliveryOptionRow
                    id={fieldId("render-markdown")}
                    label={S.messaging.renderMarkdown}
                    help={spec.renderMarkdownHelp()}
                    checked={fields.renderMarkdown}
                    disabled={readOnly || b.delivering || b.busy}
                    onChange={(v) => void b.setDelivery({ renderMarkdown: v })}
                  />
                </InsetGroupContent>
                {rule !== undefined && <InsetGroupFootnote>{rule}</InsetGroupFootnote>}
              </InsetGroup>
              {/* A credential in need of correction is never left folded away. */}
              <Fold
                open={credentialsOpen || Object.keys(b.fieldErrors).length > 0}
                onOpenChange={setCredentialsOpen}
              >
                <FoldTrigger>{S.messaging.changeCredentials}</FoldTrigger>
                <FoldContent keepMounted>
                  <FieldGroup className="pt-3">
                    {credentials(null)}
                    {spec.source !== null && (
                      <FieldDescription>
                        <ExternalLink href={spec.source.href} label={spec.source.label()} />
                      </FieldDescription>
                    )}
                  </FieldGroup>
                </FoldContent>
              </Fold>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * The help under the save area, as an Accordion of questions, all closed: the selected channel's setup steps
 * (ending in its tutorial link; not beside the first connection, which shows them), what binding
 * does, and troubleshooting.
 * The panels stay mounted while closed, so each trigger's `aria-controls` resolves.
 */
export function MessagingBindingHelp({
  channel,
  configured,
  machineAlias = null,
}: {
  channel: MessagingChannel;
  /** The channel's credentials are stored, so its steps are no longer on screen. */
  configured: boolean;
  /** The machine a conversation on one connects from; null for this server's own. */
  machineAlias?: string | null;
}) {
  const spec = channelForm(channel);
  const per = spec.copy();
  const whatNote = spec.whatNote?.();
  return (
    <Accordion multiple>
      {configured && (
        <AccordionItem value="setup">
          <AccordionTrigger>{S.messaging.faqSetupTitle}</AccordionTrigger>
          <AccordionContent keepMounted className="text-muted-foreground">
            <SetupSteps steps={[...per.setupSteps, per.finishTitle]} />
            {/* Absent for a channel with nowhere public to send the reader. */}
            {spec.tutorial !== null && (
              <p className="mt-2">
                <ExternalLink href={spec.tutorial} label={S.messaging.tutorial} />
              </p>
            )}
          </AccordionContent>
        </AccordionItem>
      )}
      <AccordionItem value="what">
        <AccordionTrigger>{S.messaging.faqWhatTitle}</AccordionTrigger>
        <AccordionContent keepMounted className="text-muted-foreground">
          <p>{per.intro}</p>
          {/* The channel's own flavor first, then the channel-neutral rule: how the bot moves
              between conversations. */}
          {whatNote !== undefined && <p>{whatNote}</p>}
          <p>{S.messaging.faqWhatBinding}</p>
          {/* Where the bot runs, for a conversation on a machine: what that means for the
              connection, for a QR login and for this app being away. */}
          {machineAlias !== null && <p>{S.messaging.machineHelp(machineAlias)}</p>}
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="trouble">
        <AccordionTrigger>{S.messaging.faqTroubleTitle}</AccordionTrigger>
        <AccordionContent keepMounted className="text-muted-foreground">
          <ul className="list-disc space-y-1 ps-4">
            <li>{S.messaging.troubleNoChat}</li>
            <li>{S.messaging.troubleConnError}</li>
            {spec.troubles().map((entry) => (
              <li key={entry}>{entry}</li>
            ))}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
