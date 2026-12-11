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
 * The form opens on the connection controls and the credential fields trail them: the
 * channels' field lists differ in length, so controls placed under the fields would sit at
 * a different height in each channel and move on every switch. That is also why QQ's
 * replies-only rule — the one piece of channel copy too load-bearing to leave in a
 * collapsed fold — sits below its fields rather than above them. The explanation lives in
 * collapsed FAQ folds below the save area (`MessagingBindingHelp`), and the channel's
 * leading credential field — where the value starts being pasted — carries at its label's
 * top-right corner a link to wherever that channel issues the credential (the models-page
 * "get API key" idiom, which puts the link on the field, not in a row of its own). Secrets
 * follow that page's interaction: the field always starts empty, a stored secret shows as a
 * masked line under it with a "clear stored …" checkbox (typing unchecks it; applied on
 * Save), blank keeps the stored value — and clearing requires the channel's connection to be
 * disabled first. The connection switch IS the bind/unbind control — enabling binds the
 * bot to this conversation, turning it off releases it, and the credentials stay saved
 * through both, so several conversations may keep one bot saved and take turns holding it
 * (the server refuses a second live one with 409 `account_enabled_elsewhere`, naming
 * nothing about who holds it). That is semantics, so it is disclosed rather than parked on
 * screen: the switch carries it as its tooltip and the "what binding does" fold states it
 * in full. Deleting a stored credential remains a separate act — the per-field clear.
 *
 * This file is the shell, and names no channel: the picker, the connection controls, the
 * probes, the delivery rows and the FAQ frame are the same on every channel, and whatever is
 * not — a channel's fields, how its draft validates and saves, its probe, its copy — is that
 * channel's half of the form (`channels/<name>/`, listed once in `channels/registry.ts`).
 *
 * Two channels lead their section with scan-to-connect, after which the server holds the
 * credentials without them ever passing through this browser. On QQ (`qq-scan-connect.tsx`)
 * the typed fields stay below the QR as the fallback; on WeChat
 * (`wechat-scan-connect.tsx`) there are no fields at all, because the bot token has no other
 * source — so that channel's section is the QR, the stored-token row, and nothing else.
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
 * Under the settings commit model the credentials and the delivery switches are one record per
 * channel: they wait for Save, which is live once the selected channel's form differs from what
 * is stored and nothing in it is wrong (a malformed value is said under its field as it is
 * typed; an empty required one is marked by its asterisk). The connection switch is the instant
 * control beside them, gated while the form holds unsaved edits. Each host registers the
 * editor's unsaved edits with the shared guard under a scope of its own, so leaving it asks
 * first — the dialog's close, the dock tab's ×, a route change.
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
  Alert,
  AlertDescription,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  SegmentedItem,
  Status,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, CircleHelpIcon, TriangleAlertIcon } from "lucide-react";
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

/** What a focus hand-off may land on inside the scan block; the first match wins. */
const FOCUSABLE =
  "button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";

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
   * and the form baseline, exactly as a Save would.
   */
  adoptBinding(binding: MessagingBindingInfo): void;
  save(): Promise<void>;
  toggleEnabled(next: boolean): Promise<void>;
  testConnection(): Promise<void>;
  sendTestMessage(): Promise<void>;
}

/** Where a click on the prerequisite-gated switch moves focus. */
export type EnableFocus = "scan" | "credential" | "save";

/** The unmet prerequisite that keeps the selected channel from being enabled. */
export interface EnablePrerequisite {
  /** The sentence the hint line shows, and a click on the switch repeats as a toast. */
  hint: string;
  /**
   * Where that click sends focus: the QR block on the scan channels, the first empty
   * credential field on the typed ones, or the Save action. Null when the fix is turning
   * another channel off, which is not on this form.
   */
  focus: EnableFocus | null;
}

/**
 * Why the selected channel cannot be enabled yet, strongest reason first: another channel
 * holds the connection, no credential is stored, the form has unsaved edits. Null when it can,
 * and always while it is enabled: turning a live connection off is never gated.
 */
export function enablePrerequisite({
  channel,
  facts,
  enabledChannel,
  dirty,
}: {
  channel: MessagingChannel;
  facts: Pick<MessagingChannelFacts, "enabled" | "secretConfigured">;
  /** The channel enabled on this Session, if any. */
  enabledChannel: MessagingChannel | null;
  /** Unsaved edits on the selected channel's form. */
  dirty: boolean;
}): EnablePrerequisite | null {
  if (facts.enabled) return null;
  if (enabledChannel !== null && enabledChannel !== channel) {
    return {
      hint: S.messaging.otherEnabledHint(S.messaging.channelName[enabledChannel]),
      focus: null,
    };
  }
  if (!facts.secretConfigured) {
    return {
      hint: S.messaging.credentialMissingHint[channel],
      // The scan block on the channels that lead with one, else the first typed field.
      focus: channelForm(channel).enableFocus,
    };
  }
  if (dirty) return { hint: S.messaging.saveBeforeEnable, focus: "save" };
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
  const [testing, setTesting] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const saveButtonId = useId();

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
  // Said under the fields once there is something to save; an empty required field is marked by
  // its asterisk instead.
  const fieldErrors: MessagingFormErrors =
    dirty && built !== null && !built.ok
      ? Object.fromEntries(Object.entries(built.errors).filter(([, code]) => code !== "required"))
      : {};
  const discard = () => {
    setForm((prev) =>
      prev !== null && baseline !== null ? { ...baseline, channel: prev.channel } : prev,
    );
  };

  /** One channel's PUT/state response lands only in that channel's facts + form baseline. */
  const applyChannel = (
    channel: MessagingChannel,
    binding: MessagingBindingInfo | null,
    status: MessagingRuntimeStatus,
  ): void => {
    setChannels((prev) => ({ ...prev, [channel]: factsOf(binding, status) }));
    if (known.current !== null) {
      const others = known.current.bindings.filter((entry) => entry.binding.channel !== channel);
      remember({ bindings: binding === null ? others : [...others, { binding, status }] });
    }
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

  /** Save = persist the selected channel's credentials (no connection side effect; the toggle owns that). */
  const save = async () => {
    if (built === null || !built.ok) return;
    setBusy(true);
    try {
      const res = await channelForm(built.channel).put(sessionId, built.body);
      applyChannel(built.channel, res.binding, res.status);
      toastSuccess(S.common.saved);
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  /**
   * The Switch: connect/disconnect the SELECTED channel with its stored credentials. Turning it
   * on asks this server first which servers already hold that bot: one other than the binding's
   * own refuses here, before anything is sent to it, and machines that could not be asked are
   * named once the enable has gone through.
   */
  const toggleEnabled = async (next: boolean) => {
    setToggling(true);
    setNote(null);
    try {
      let unasked: MessagingUnreachableMachine[] = [];
      const accountId = facts.accountId;
      if (next && accountId !== null && projectId !== null) {
        const found = await api.getMessagingAccountHolders(projectId, selected, accountId);
        const conflict = holderConflict(found.holders, machineId);
        if (conflict !== null) {
          toastError(S.messaging.accountHeldOn(conflict.alias));
          return;
        }
        unasked = found.unreachable;
      }
      const res = await api.setMessagingBindingState(sessionId, selected, next);
      applyChannel(selected, res.binding, res.status);
      const unchecked = res.binding?.enabled === true ? holdersNote(unasked, machineId) : null;
      if (unchecked !== null) setNote({ channel: selected, text: unchecked });
      onChanged?.(sessionId, next && res.binding?.enabled === true ? selected : null);
    } catch (e) {
      toastApiError(e);
    } finally {
      setToggling(false);
    }
  };

  // Enabling needs a saved credential, no unsaved edits, and the other channels dark;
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
    adoptBinding: (binding) =>
      applyChannel(binding.channel, binding, channels[binding.channel].status),
    save,
    toggleEnabled,
    testConnection,
    sendTestMessage,
  };
}

/**
 * One saved delivery preference: a label, its semantics behind the label's "?", and the
 * switch. What the option does to a reply is meaning rather than formatting, which is what
 * puts the sentence in a popover instead of under the row — a standing line of explanation
 * is read once and stepped over on every later visit.
 */
function DeliveryOptionRow({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  /**
   * The semantics behind the "?". A node rather than a string because one channel's answer
   * needs a second paragraph, and the popover's panel does not preserve newlines — a `\n\n`
   * inside a string would collapse to a space and read as one run-on sentence.
   */
  help: ReactNode;
  checked: boolean;
  /** The binding's machine is out of reach: the row shows what was saved and takes no change. */
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-1">
        <Label htmlFor={id}>{label}</Label>
        {/* p4: InfoPopover */}
        <Popover>
          <PopoverTrigger
            openOnHover
            delay={150}
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={S.common.moreInfoAbout(label)}
                className="size-5 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
              />
            }
          >
            <CircleHelpIcon className="size-3.5" />
          </PopoverTrigger>
          <PopoverContent className="w-auto max-w-80 text-xs">{help}</PopoverContent>
        </Popover>
      </span>
      <Switch
        id={id}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next)}
      />
    </div>
  );
}

/**
 * Where the binding runs, above everything else: the machine its bot connects from while that
 * machine answers, or the notice saying why it cannot be asked and how old the state under it
 * is. Nothing for this server's own conversations. Channel-independent in height, like
 * everything above the fields.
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
  return <p className="text-xs text-muted-foreground">{S.messaging.runsOn(b.location.alias)}</p>;
}

/**
 * A status line that may run long (a platform's error), clamped to two lines so it cannot push
 * the probes far; the whole of it is on hover.
 */
function ClampedLine({ full, children }: { full: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<p className="line-clamp-2 text-xs wrap-break-word text-muted-foreground" />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm wrap-break-word">{full}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The editor's body, top to bottom: where it runs (for a conversation on a machine), the channel selector, the connection controls (enable
 * toggle + live status, then the two probes, then the hint naming what gates the switch),
 * then the selected channel's credential fields (credential-source link at the credential
 * field's corner, models-style stored-secret row), and last the saved fields that are not
 * credentials — the two delivery options, which Save persists like the rest. Only the
 * selector and the controls sit above the fields, and everything above the fields is
 * channel-independent in height, so the toggle and the probes hold one vertical position no
 * matter which channel is selected. Hosts place their own Save action after it and
 * `MessagingBindingHelp` below that.
 */
export function MessagingBindingBody({ b }: { b: MessagingBindingEditorState }) {
  // Per-instance ids for the gated switch's focus hand-off: a dialog and a dock panel may be
  // open on the same Session at once, and a fixed id would send one's focus into the other.
  const idBase = useId();
  const [hintEmphasized, setHintEmphasized] = useState(false);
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
  const gate = b.enableGate;
  /** The binding's machine is out of reach: every control shows what was saved and takes nothing. */
  const readOnly = !b.access.live;
  const note = b.holdersNote?.channel === channel ? b.holdersNote.text : null;
  // Lit for a moment after a click on the gated switch: the line steps from muted to ink.
  const hintInk = hintEmphasized ? "text-foreground" : "text-muted-foreground";
  const spec = channelForm(channel);
  /** The id a channel's field carries, by the name its form gives it (`app-id`, `bot-token`…). */
  const fieldId = (name: string) => `${idBase}-${name}`;
  const ids = {
    hint: `${idBase}-enable-hint`,
    bind: `${idBase}-bind-hint`,
    toggle: `${idBase}-enabled`,
    scan: `${idBase}-scan`,
  };
  /**
   * A click on the switch while a prerequisite is unmet sends nothing. It repeats the hint as
   * a toast, lifts the hint line to ink for a moment, and moves focus to
   * where the missing step is done. A click while the line is still lit skips the toast, so a
   * few quick presses do not stack copies of one sentence.
   */
  const explainGate = (prerequisite: EnablePrerequisite) => {
    if (emphasisTimer.current === null) toastInfo(prerequisite.hint);
    else clearTimeout(emphasisTimer.current);
    setHintEmphasized(true);
    emphasisTimer.current = setTimeout(() => {
      emphasisTimer.current = null;
      setHintEmphasized(false);
    }, HINT_EMPHASIS_MS);
    if (prerequisite.focus === "scan") {
      const block = document.getElementById(ids.scan);
      block?.scrollIntoView({ block: "nearest" });
      block?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    } else if (prerequisite.focus === "credential") {
      // The first credential field still empty; with all of them typed, Save is what is left.
      const typed = (spec.credentialFields?.(form[channel]) ?? []).map(
        ([name, value]): [id: string, value: string] => [fieldId(name), value],
      );
      const empty = typed.find(([, value]) => value.trim() === "");
      document.getElementById(empty?.[0] ?? b.saveButtonId)?.focus();
    } else if (prerequisite.focus === "save") {
      document.getElementById(b.saveButtonId)?.focus();
    }
  };
  // The selected channel's sub-state, and the patch that writes part of it back. Every
  // sub-state carries the three delivery preferences, so the rows at the bottom read them
  // from it without a selector they have nothing to say about.
  const fields = form[channel];
  const patchFields = (patch: Partial<MessagingDeliveryFields>) =>
    b.patchForm({ [channel]: { ...fields, ...patch } } as Partial<MessagingFormState>);
  const finalReplyOnlyNote = spec.finalReplyOnlyNote?.();
  const noChatReason = !facts.lastChatKnown ? spec.copy().testMessageNoChat : null;
  const sendDisabled =
    b.sendingTest ||
    b.busy ||
    facts.status.state !== "connected" ||
    !facts.lastChatKnown ||
    readOnly;
  const sendTest = (
    <Button
      variant="outline"
      size="sm"
      disabled={sendDisabled}
      // Kept focusable while it says why it is off: a disabled button fires no hover.
      {...(noChatReason !== null ? { focusableWhenDisabled: true } : {})}
      onClick={() => void b.sendTestMessage()}
    >
      {b.sendingTest ? S.messaging.sendingTestMessage : S.messaging.sendTestMessage}
    </Button>
  );
  return (
    <div className="flex flex-col gap-4">
      <BindingWhere b={b} />
      {/* Channel first — each channel's config is saved independently, so the selector
          switches forms rather than locking (the mcp transport idiom). It stays live while the
          rest is read-only: what each channel was last saved as is worth reading. */}
      <Segmented
        aria-label={S.messaging.channelLabel}
        value={channel}
        onValueChange={(v) => b.selectChannel(v as MessagingChannel)}
        className="w-full"
      >
        {MESSAGING_CHANNELS.map((value) => (
          <SegmentedItem key={value} value={value}>
            {S.messaging.channelName[value]}
          </SegmentedItem>
        ))}
      </Segmented>
      {/* The connection toggle + live status on one line: the Switch is the intent, the
          status is what the connection actually is right now. The switch's tooltip says the
          thing its label cannot — flipping it on is the bind, flipping it off the unbind — as
          a tooltip rather than a line, because a permanent sentence here would push
          everything below it down for a fact read once (screen readers hear it as the
          switch's description). At most one channel is enabled per Session, and at most one
          conversation may hold a given bot; the hint under the probes names what gates the
          switch, and only the per-Session rule is knowable client-side — the
          cross-conversation one arrives as the server's 409. The error state's `lastError`
          gets its own line below rather than a track on this one: the connection failures
          worth reporting name what to do about them ("another program is already polling
          this bot …"), and a share of a row that already carries a switch, a label and a
          status word truncates that to a couple of words. Clamped to two lines so an error
          still cannot push the probes far, with the whole message on hover. */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="flex items-center gap-2">
            {/* Natively disabled only while a request is in flight. A missing prerequisite
                dims it the same way but leaves it clickable (aria-disabled), because a
                control that ignores a click never says what it is waiting for. */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Switch
                    id={ids.toggle}
                    checked={facts.enabled}
                    disabled={b.toggleBusy || readOnly}
                    aria-describedby={gate !== null ? `${ids.bind} ${ids.hint}` : ids.bind}
                    {...(gate !== null
                      ? { "aria-disabled": true, className: "opacity-50" }
                      : {})}
                    onCheckedChange={(v) => {
                      if (gate !== null) explainGate(gate);
                      else void b.toggleEnabled(v);
                    }}
                  />
                }
              />
              <TooltipContent className="max-w-xs">{S.messaging.bindByEnableHint}</TooltipContent>
            </Tooltip>
            <span id={ids.bind} className="sr-only">
              {S.messaging.bindByEnableHint}
            </span>
            <Label htmlFor={ids.toggle}>{S.messaging.enabled}</Label>
          </span>
          {/* Read-only, the state is the machine's last answer, not a live one: it says so,
              and drops the status icon, so a cached "connected" never reads as live. */}
          <span className="flex items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">
              {readOnly ? S.messaging.statusLastKnown : S.messaging.statusLabel}
            </span>
            {readOnly ? (
              <span className="font-medium text-muted-foreground">
                {S.messaging.status[facts.status.state]}
              </span>
            ) : (
              <Status status={STATUS_OF[facts.status.state]} className="font-medium">
                {S.messaging.status[facts.status.state]}
              </Status>
            )}
          </span>
        </div>
        {facts.status.state === "error" && facts.status.lastError !== undefined && (
          <ClampedLine full={facts.status.lastError}>{facts.status.lastError}</ClampedLine>
        )}
        {/* A failure the connection has already recovered from. `lastError` belongs to the
            error state and is wiped the moment the state leaves it, so a connector that flaps
            — which is what a second program polling the same bot token produces — shows a
            clean `connected` in every snapshot taken between its failures, and the reader is
            left with the symptom and no trace of the cause. */}
        {facts.status.state !== "error" && facts.status.lastConnectionError !== undefined && (
          <ClampedLine full={facts.status.lastConnectionError.detail}>
            {S.messaging.lastConnectionError(
              formatDateTime(facts.status.lastConnectionError.at),
              facts.status.lastConnectionError.detail,
            )}
          </ClampedLine>
        )}
        {/* What this connection has actually seen. "Connected" answers whether the socket is
            up, and nothing else on this panel could tell a user whether the platform is
            delivering anything — a Telegram bot muted by group privacy, or one that was never
            really added to the group, is `connected` with no error, forever. It resets with
            every (re)connect, a re-enable or a credential save included (it is the live
            connection's own observation), which is why the empty case says "since this
            connection opened" rather than reading as "never".

            Shown outside `connected` too, and gated only on there being a connection at all:
            it is a fact about traffic rather than about the socket, and `connecting` (a
            Telegram bot is mid-handshake and backlog drain) and `error` (a flapping token) are
            exactly where a reader needs to know whether this bot has been receiving at all. */}
        {facts.status.state !== "disconnected" && (
          <p className="text-xs text-muted-foreground">
            {facts.status.lastInboundAt !== undefined
              ? S.messaging.inboundLastAt(formatDateTime(facts.status.lastInboundAt))
              : S.messaging.inboundNone}
          </p>
        )}
        {/* A failure AFTER a message arrived. Both stages reach the chat as silence, so the
            line has to say which one it was: "it never started" sends the user to the Session,
            "the reply never went out" sends them to the bot's permissions in the chat. Nothing
            clears it on a later success, so the time goes in the sentence like the connection
            error's: a revoked send right restored a minute later otherwise reads for days as a
            live fault, and a hover-only hint is unreachable on touch.

            WeChat replies the platform would not take yet are held for the user's next WeChat
            message rather than failed, and while any are held this line says so instead: an
            older failure beside it would read as the reason for the silence, when the remedy
            is the held line's (message the bot), not the failure's. */}
        {facts.status.heldReplySince !== undefined ? (
          <p className="text-xs text-muted-foreground">
            {S.messaging.repliesHeld(formatDateTime(facts.status.heldReplySince))}
          </p>
        ) : (
          facts.status.lastDeliveryError !== undefined && (
            <ClampedLine full={facts.status.lastDeliveryError.detail}>
              {facts.status.lastDeliveryError.stage === "inbound"
                ? S.messaging.deliveryFailedInbound(
                    formatDateTime(facts.status.lastDeliveryError.at),
                    facts.status.lastDeliveryError.detail,
                  )
                : S.messaging.deliveryFailedSend(
                    formatDateTime(facts.status.lastDeliveryError.at),
                    facts.status.lastDeliveryError.detail,
                  )}
            </ClampedLine>
          )
        )}
      </div>
      {/* Entry-level probes — the MCP dialog idiom: standalone buttons, results as toasts. */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={b.testing || b.busy || !b.testable || readOnly}
          onClick={() => void b.testConnection()}
        >
          {b.testing ? S.messaging.testing : S.messaging.test}
        </Button>
        {noChatReason !== null ? (
          <Tooltip>
            <TooltipTrigger render={sendTest} />
            <TooltipContent className="max-w-xs">{noChatReason}</TooltipContent>
          </Tooltip>
        ) : (
          sendTest
        )}
      </div>
      {/* The gating reason closes the control block rather than sitting under the switch:
          it comes and goes with the switch's own state, so anything below it shifts by a
          line — trailing the probes leaves both of them at a fixed offset. */}
      {gate !== null && (
        <p id={ids.hint} className={`-mt-2 text-xs transition-colors ${hintInk}`}>
          {gate.hint}
        </p>
      )}
      {/* The enable went through without some machine being asked whether it holds this bot:
          named here until the next toggle, since a bot running in two places shows up only as
          a flapping status much later. */}
      {note !== null && <p className="-mt-2 text-xs text-muted-foreground">{note}</p>}
      {/* The credential fields trail the controls above; explanations live in the FAQ folds
          below the save area. */}
      <spec.Fields
        sessionId={b.sessionId}
        fields={fields}
        patch={patchFields}
        facts={facts}
        errors={b.fieldErrors}
        readOnly={readOnly}
        fieldId={fieldId}
        scanId={ids.scan}
        onBound={(binding) => b.adoptBinding(binding)}
      />
      {/* The saved fields that are not credentials, so they close the form rather than
          sitting among them. Every row is offered on every channel, and their explanations
          sit behind the label's "?" — see DeliveryOptionRow. Order is the order they take
          effect in: which messages are sent, then how each one is split, then how each of
          those is rendered. The Markdown row's sentence is the one that differs per channel,
          because what a channel can show is the whole of what the reader needs to decide.

          The one place a channel changes the answer rather than shading it — QQ, where holding
          the reply to the run's end loses a long run's output instead of delaying it — the
          channel's `finalReplyOnlyNote` is appended to this option's explanation, and only
          there. A standing strip under the row would be the third thing on this form
          permanently explaining a channel to someone who has already read it once; what
          belongs on screen is the switch, and what belongs behind the "?" is why you might not
          want it. `linePerMessage` needs nothing similar: QQ clamps the split to its own budget
          and the reply still arrives. */}
      <div className="flex flex-col gap-3">
        <DeliveryOptionRow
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
          disabled={readOnly}
          onChange={(v) => patchFields({ finalReplyOnly: v })}
        />
        <DeliveryOptionRow
          label={S.messaging.linePerMessage}
          help={S.messaging.linePerMessageHelp}
          checked={fields.linePerMessage}
          disabled={readOnly}
          onChange={(v) => patchFields({ linePerMessage: v })}
        />
        <DeliveryOptionRow
          label={S.messaging.renderMarkdown}
          help={spec.renderMarkdownHelp()}
          checked={fields.renderMarkdown}
          disabled={readOnly}
          onChange={(v) => patchFields({ renderMarkdown: v })}
        />
      </div>
    </div>
  );
}

/**
 * One self-titled fold of the help: a disclosure whose panel stays mounted (and `hidden`) while
 * folded, so its `aria-controls` always resolves.
 */
function HelpFold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Collapsible>
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="group/fold -ms-2 text-muted-foreground hover:text-foreground"
          />
        }
      >
        <ChevronDownIcon
          aria-hidden
          className="motion-chevron -rotate-90 group-aria-expanded/fold:rotate-0"
        />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent keepMounted className="ps-6 pb-1 text-xs text-muted-foreground">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The collapsed-by-default FAQ under the save area — three titled folds: the
 * selected channel's setup steps (ending in its tutorial link), what binding does, and
 * troubleshooting. Hosts place it below their Save controls, which is what keeps the
 * form itself opening on the channel selector and the connection controls.
 */
export function MessagingBindingHelp({
  channel,
  machineAlias = null,
}: {
  channel: MessagingChannel;
  /** The machine a conversation on one connects from; null for this server's own. */
  machineAlias?: string | null;
}) {
  const spec = channelForm(channel);
  const per = spec.copy();
  const setupNote = spec.setupNote?.();
  const whatNote = spec.whatNote?.();
  return (
    <div className="flex flex-col gap-1 border-t pt-3">
      <HelpFold title={S.messaging.faqSetupTitle}>
        <ol className="list-decimal space-y-1 ps-4">
          {per.setupSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {/* The channel's word on its own steps: on QQ what the QR button spares the reader,
            on WeChat why its form has no fields. Disclosed here rather than beside the
            button, which is a control and so cannot be the title a standing sentence needs. */}
        {setupNote !== undefined && <p className="mt-1.5">{setupNote}</p>}
        {/* Absent for a channel with nowhere public to send the reader. */}
        {spec.tutorial !== null && (
          <p className="mt-1.5">
            <ExternalLink href={spec.tutorial} label={S.messaging.tutorial} />
          </p>
        )}
      </HelpFold>
      <HelpFold title={S.messaging.faqWhatTitle}>
        <p>{per.intro}</p>
        {/* The channel's own flavor first (QQ's reply budget, what travels on WeChat), then
            the channel-neutral rule that owns the question a reader actually arrives with:
            how the bot moves conversations. */}
        {whatNote !== undefined && <p className="mt-1.5">{whatNote}</p>}
        <p className="mt-1.5">{S.messaging.faqWhatBinding}</p>
        {/* Where the bot runs, for a conversation on a machine: what that means for the
            connection, for a QR login and for this app being away. The visible "Connects
            from" line above the form names the machine; this is what the name implies. */}
        {machineAlias !== null && <p className="mt-1.5">{S.messaging.machineHelp(machineAlias)}</p>}
      </HelpFold>
      <HelpFold title={S.messaging.faqTroubleTitle}>
        <ul className="list-disc space-y-1 ps-4">
          <li>{S.messaging.troubleNoChat}</li>
          <li>{S.messaging.troubleConnError}</li>
          {spec.troubles().map((entry) => (
            <li key={entry}>{entry}</li>
          ))}
        </ul>
      </HelpFold>
    </div>
  );
}
