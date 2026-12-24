/**
 * Chat input area: the message box and the quiet row under it.
 *
 * The box (the kit's PromptInput, `inline`) is one line while the text fits one and nothing is
 * staged: the "+" menu, the text, the expand button, the microphone and the action button (the up
 * arrow, or Stop) in a row. Text that no longer fits, a line break, an attachment or a chip gives
 * the text the box's whole width and the controls a row under it; the content decides, never the
 * scroll position. Enter sends and Shift+Enter inserts a newline (Settings, "Send with", can give
 * sending to ⌘Enter); pasted images are staged. The expand button at the top right gives long
 * writing the conversation's whole room; it, Escape and sending put the box back.
 *
 * The row under it says where the message goes and what answers it: the parent's `details` (the
 * Agent, the folder, the machine), the permission (saved immediately on change), then the model
 * with its thinking level and the context gauge.
 *
 * In draft state (Session not yet created), when models/onChangeModel are supplied, the model
 * opens the picker's dialog (search, provider-group rail, configured-key-first listing; see
 * ModelCatalogSelect). Once the Session exists the same selector switches the conversation's model
 * in place (the parent confirms and compacts on the current model first); the subagent composer
 * shows a read-only name there instead. The draft's thinking level is the Agent's (picking a level
 * writes through to the Agent config and applies to the session created on first send); in session
 * state it is pinned on the Session;
 * `/` opens the slash command menu (`/compact` compresses context, replacing the button; each
 * installed skill gets its own entry; pressing Enter on `/<skill_name>` toggles that skill's
 * selection without sending). Matching is positional: a slash opens the menu from any caret
 * position, running a command removes just that token, and Escape only dismisses the menu —
 * the rest of the draft is never touched;
 * `/agent` and `/model` are the two **switch** commands, both offered in an active Session
 * only — a draft has no conversation to switch, and picks its Agent and model in the draft
 * page's own selectors. Both are staged rather than immediate: running one consumes its token
 * and opens a picker (agents / models), and the pick becomes a highlighted chip above the text
 * body instead of switching on the spot. The user
 * keeps typing; **Enter/Send** performs the switch — an agent chip hands the conversation off to
 * a new chat for that agent (the current Session is not sent to), a model chip opens a new
 * conversation on the picked model that continues this one, which itself stays as it is (the
 * toolbar's model picker is the in-place switch). A model fork additionally waits for this
 * Session to be idle (it branches off a Trace that a run or a compaction is still appending
 * to) and says so above the composer rather than just disabling Send. With an empty text body
 * the default auto-message is filled in. Only one chip at a time (picking either clears the other, picking
 * the model already in use clears the staging, and both are exclusive with goal mode); a chip is
 * removed via backspace at the start of the text or its x button, and both are cached with the
 * draft so they survive a session switch or reload along with the text they belong to;
 * The "+" menu carries the input add-ons: image upload, file attachment (any type, several at a
 * time — they ride the task request as base64 data URLs, and the server writes them into the
 * session scratchpad and appends an `[attached file: <path>]` line to the message, so the model
 * opens them by path), and goal mode; staged images and files show as removable tiles at the
 * top of the card — the images first, each at its own ratio — and an attachments-only message is
 * sendable with no text at all. Dragging files onto the chat area feeds the same two intakes
 * (images → paste pipeline, other files → attachments; see FileDropZone/addDroppedFiles),
 * with an overlay bounded to that region while the drag is over it.
 * Its Skills entry opens a searchable checklist from the "+" (SkillPicker; a row toggles and the
 * list stays open; disabled while running/compacting), and the chosen ones stand as chips above
 * the text. With skills selected, sending with an
 * empty text body is allowed — the sent text automatically falls back to S.chat.skillsAutoMessage.
 * When sent, the text body wraps in a `[use_skills]` block (the handoff's rest-of-message body is
 * wrapped the same way); the selection clears once sending succeeds. Quick-invoke pre-selects via
 * initialSkills (read once on mount; a name the Agent turns out not to have is dropped); the slash
 * menu also lists installed skills, and pressing Enter on `/<skill_name>` selects it. The draft
 * screen's example cards and the scheduled-tasks panel's AI dialog reach in through `controlRef` to
 * fill the text body — a fill, never a send: the user presses Send.
 * While a Task is running the input stays enabled and the box keeps ONE action button:
 * an empty composer shows Stop (abort), and typing turns that same button into Send, which
 * follows the remembered mid-run send mode — steer (delivered between turns as a
 * [user_steering] user message) or queue-as-follow-up — chosen from the "+" menu's settings
 * rows (available in draft state too, a preference of the account); sending is disabled with a
 * reason shown while compacting. The same rows hold "Upload original images", which decides how
 * the images picked next are sent (upload-original.ts).
 * Renders only the box and its row: outer positioning such as bottom-docking or vertical
 * centering is decided by the page.
 *
 * This module is the composer's container: the draft, sending, attachments, slash matching, IME,
 * paste and drop, history recall and the draft cache live here. What it draws with is the kit's
 * PromptInput family (the textarea, the toolbar, the "+" action menu, the submit button), its
 * Attachment tiles, Alert notices, Command for the `/agent` picker, and the pickers bound to the
 * catalog (model-select.tsx) and the context gauge (context-gauge.tsx).
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ClipboardEvent,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import type {
  AgentSummary,
  ApprovalMode,
  ModelInfo,
  ModelRefDto,
  PendingSteeringInfo,
  RecalledMessageResponse,
  SessionSandbox,
  SessionStatus,
  SteerRequest,
} from "@prismshadow/penguin-server/api";
import type {
  IconRef,
  SkillMetadataItem,
  TaskInputPart,
} from "@prismshadow/penguin-library-plugin/types";
import {
  AnchorIcon,
  ArrowUpIcon,
  AudioLinesIcon,
  BookOpenIcon,
  CheckIcon,
  ChevronDownIcon,
  FileTextIcon,
  ImageIcon,
  PaperclipIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import {
  AgentAvatar,
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
  AttachmentTitle,
  Badge,
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  InfoPopover,
  Input,
  Item,
  ItemContent,
  ItemDescription,
  Kbd,
  MotionItem,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PromptInput,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputButton,
  PromptInputDetails,
  PromptInputExpand,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  cn,
  useCloseWithPage,
  useKitStrings,
} from "@prismshadow/penguin-kit";
// Non-visual helpers (the app's toasts, focus across the machine cover).
import { toastError, toastInfo, useCoverFocus } from "@prismshadow/penguin-ui";

import {
  useOutsideWords,
  AttachmentTray,
  COARSE_POINTER_QUERY,
  S,
  agentDisplayName,
  buildSkillsMessage,
  currentPlatform,
  filesSettled,
  formatBytes,
  humanizeTokens,
  isImageFile,
  isLongPaste,
  isPhotoFile,
  isSendShortcut,
  localizedShortText,
  longPasteFileName,
  onCommand,
  readPaste,
  sendShortcutLabel,
  skillSlashItems,
  splitDroppedFiles,
  TEXT_ONLY_BOX,
  useAgentAvatarSrc,
  useAuth,
  useIsPageLeft,
  usePageSession,
  useKeepCornerClear,
  useLocale,
  useSendShortcut,
  rememberRecentModel,
  useProjectIfAny,
} from "@prismshadow/penguin-web/internal";
import {
  ModelCatalogSelect,
  ModelPickerModal,
  ModelWords,
  ModelMark,
  SELECTABLE_THINKING_LEVELS,
  SkillIcon,
  SkillPickList,
  ThinkingLevelChoices,
  employeesLast,
  isEmployee,
  modelLabel,
  sameModelRef,
  thinkingLevelLabel,
  thinkingLevelSuffix,
  toggleSkillName,
} from "@prismshadow/penguin-web/internal-hub";
import type {
  ComposerReference,
  DraftUploads,
  IntakeRefusal,
  OutsideWords,
  PermissionPick,
  TrayFile,
  TrayImage,
  WaitingFollowUp,
} from "@prismshadow/penguin-web/internal";

import { useClipRecording } from "./voice/clip-recording";
import { useDictation } from "./voice/dictation";
import { isAudioFileName, splitAudioClips } from "./audio-clips";
import { AudioTile } from "./audio-tile";
import { useDraftHeight } from "./use-draft-height";
import type { DraftGoal, SendingMark } from "./draft-cache";
import { noteEdit, noteResent, textAfterSend, type SentDraft } from "./sent-draft";
import { useKeptFiles } from "./use-kept-files";
import { ASK_AGAIN_MS, ASK_SOON_MS, type ReturnedMessages } from "./use-returned-messages";

import { PermissionSelect } from "./permission-select";
import { DetailTip } from "./body/detail-tip";

import { filterAgents, stagedSendRoute } from "./agent-handoff";

import { sessionModelPickerDisabled } from "./model-switch";
import { matchSlash, removeSlashToken } from "./slash-token";

import { GoalIcon, UNLIMITED_BUDGET, parseBudgetInput } from "./goal-use";
import { useGoalPluginGate } from "./goal-plugin-gate";
import type { GoalPluginGate } from "./goal-plugin-gate";
import { toggled, type ComposerSwitches } from "./prompt-modes";
import type { SkillsAnswer } from "./use-agent-skills";
import { mergeRecalledDraft, mergeRestoredSkills, nextReturned, notInTray } from "./recall-draft";
import type { RestoredMessage } from "./stopped-turn-content";
import { buildExampleFill } from "./example-fill";
import {
  caretOnFirstLine,
  caretOnLastLine,
  historyStepBack,
  historyStepForward,
  type HistoryStep,
} from "./input-history";

import { isStopAction, midRunAction } from "./composer-send";
import { composerNotice } from "./composer-notice";
import { focusAfterSend, useComposerAutoFocus } from "./composer-autofocus";
import { useTypeAhead } from "./type-ahead";
import { RefusedHandoffDetails, RefusedHandoffNotice } from "./refused-handoff-notice";
import { FileDropZone } from "./drop-zone";
import { Presence, FadeSwap } from "./presence";
import { ContextGauge } from "./context-gauge";

import { ReferenceChip } from "./reference-chip";
import {
  QueuedList,
  QueuedMessageLine,
  QueuedMessages,
  QueuedSteering,
  queuedWords,
} from "./queued-steering";
import { readSteerMode, writeSteerMode } from "./steer-mode";
import type { SteerMode } from "./steer-mode";
import { imageQualityOf, useUploadOriginal } from "./upload-original";
import {
  clearComposerUiSnapshot,
  ensureSessionUiSnapshot,
  getSessionReleaseGen,
  isSessionUiHealed,
  readSessionUiSnapshot,
  resolveHealedSessionUiId,
  useSessionUiContext,
  type SessionUiContextValue,
} from "./session-ui-state";

/** One staged chip above the text body: a mark, a name, an optional control, and its ×. */
interface StagedChip {
  key: string;
  label: string;
  /** Set in the code face: an Agent id, a skill name. */
  mono?: boolean;
  icon?: ReactNode;
  /** What the chip means, on hover. */
  tooltip?: string;
  removeLabel: string;
  onRemove: () => void;
  /** A control inside the chip after its name (the goal's budget). */
  control?: ReactNode;
}

/**
 * A chip of the composer's chip row: a pill, as the conversation's chips are (DESIGN.md Shape),
 * its name cut to one line with the whole of it — and what the chip does — in a tooltip.
 */
function ComposerChip({ chip }: { chip: StagedChip }) {
  const name = (
    <span className={cn("min-w-0 truncate", chip.mono && "font-mono")}>{chip.label}</span>
  );
  return (
    <Badge variant="outline" className="h-6 max-w-full gap-1 pr-0.5">
      {chip.icon}
      {chip.tooltip !== undefined ? (
        <Tooltip>
          <TooltipTrigger render={<span className="flex min-w-0" />}>{name}</TooltipTrigger>
          <TooltipContent className="max-w-72">{chip.tooltip}</TooltipContent>
        </Tooltip>
      ) : (
        name
      )}
      {chip.control}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={chip.removeLabel}
              onClick={chip.onRemove}
              className="size-5 rounded-full"
            />
          }
        >
          <XIcon />
        </TooltipTrigger>
        <TooltipContent>{chip.removeLabel}</TooltipContent>
      </Tooltip>
    </Badge>
  );
}

/**
 * Agent candidate panel for the `/agent` switch picker, on the kit's Command (search, scroll,
 * keyboard navigation, the current entry checked). The row is the Agent avatar (the same identity
 * tile the draft Agent picker uses), the agentId in the code face — the id is what identifies an
 * Agent everywhere else in the app — and the display name after it when it differs. The
 * conversation's own Agent is checked like the model list marks the session's model; picking it
 * is still a real action (a fresh conversation with the same Agent), not a no-op. The
 * organizations' employees come last, in a group of their own (agent-employment.ts).
 */
function AgentMenuList({
  agents,
  currentAgentId,
  onPick,
  avatarSrc,
  onDismiss,
}: {
  agents: AgentSummary[];
  /** Each Agent's own picture (lib/agent-avatar.ts), on the machine the list lives on. */
  avatarSrc: (agentId: string) => string | undefined;
  /** The Agent this conversation already belongs to (checked); undefined while it is unknown. */
  currentAgentId?: string;
  onPick: (agent: AgentSummary) => void;
  /** Escape, or focus leaving the picker: back to the text body, nothing staged. */
  onDismiss: () => void;
}) {
  const [query, setQuery] = useState("");
  const listed = employeesLast(filterAgents(agents, query));
  const own = listed.filter((a) => !isEmployee(a));
  const employees = listed.filter((a) => isEmployee(a));
  const row = (a: AgentSummary) => (
    <CommandItem
      key={a.agentId}
      value={a.agentId}
      data-checked={a.agentId === currentAgentId}
      onSelect={() => onPick(a)}
    >
      <AgentAvatar
        id={a.agentId}
        size={16}
        className="shrink-0 rounded"
        src={avatarSrc(a.agentId)}
      />
      <span className="shrink-0 font-mono text-xs">{a.agentId}</span>
      {a.name && a.name !== a.agentId && (
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{a.name}</span>
      )}
    </CommandItem>
  );
  return (
    // The list is filtered here (agentId or display name), not by cmdk's own fuzzy match.
    <Command
      shouldFilter={false}
      label={S.chat.switchAgentTitle}
      // Inline in the composer's header band, so no popup ring: the kit Command's own look.
      className="h-auto"
      onKeyDown={(e) => {
        // An input method's own Escape puts back what it was composing, and the list stays.
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onDismiss();
      }}
    >
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={S.chat.agentSearchPlaceholder}
      />
      <CommandList className="max-h-72">
        <CommandEmpty>{S.chat.agentsNoMatch}</CommandEmpty>
        {own.length > 0 && <CommandGroup>{own.map(row)}</CommandGroup>}
        {employees.length > 0 && (
          <CommandGroup heading={S.agent.employeesSection}>{employees.map(row)}</CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/**
 * The slash list, inline in the composer's header band over the text body: the kit's Command,
 * driven from the text body — the arrows move the highlight, Enter or Tab runs it, Escape puts
 * it away — so focus never leaves what is being typed. Commands in the code face, what each does
 * muted after it.
 */
function SlashList({
  items,
  active,
  onActiveChange,
  onRun,
}: {
  items: readonly { command: string; description: string; busy?: boolean; failed?: boolean }[];
  active: number;
  onActiveChange: (index: number) => void;
  onRun: (index: number) => void;
}) {
  const lit = items[active]?.command ?? "";
  const listRef = useRef<HTMLDivElement>(null);
  const pointedRef = useRef("");
  // The list follows the keys, and stays where it is under a pointer.
  useLayoutEffect(() => {
    if (lit === pointedRef.current) return;
    pointedRef.current = "";
    const rows = listRef.current?.querySelectorAll('[data-slot="command-item"]');
    rows?.[active]?.scrollIntoView?.({ block: "nearest" });
  }, [lit, active]);
  return (
    <Command
      shouldFilter={false}
      value={lit}
      onValueChange={(value) => {
        const i = items.findIndex((item) => item.command === value);
        if (i < 0) return;
        pointedRef.current = value;
        onActiveChange(i);
      }}
      // Inline in the composer's header band, so no popup ring: the kit Command's own look.
      className="h-auto"
    >
      {/* The room at its foot keeps the lit row clear of the fade there. */}
      <CommandList ref={listRef} aria-label={S.chat.slashHint} className="max-h-64 scroll-pb-6">
        {items.map((item, i) => (
          <CommandItem
            key={item.command}
            value={item.command}
            // Keep focus in the text body.
            onMouseDown={(e) => e.preventDefault()}
            onSelect={() => onRun(i)}
            aria-busy={item.busy || undefined}
            // An entry acts and is never checked: the words take the check mark's room.
            className="[&>.pk-command-item-indicator]:hidden"
          >
            <span className="shrink-0 font-mono text-xs">{item.command}</span>
            {item.failed && <TriangleAlertIcon aria-hidden="true" />}
            <Truncate className="min-w-0 flex-1 text-xs text-muted-foreground">
              {item.failed ? S.chat.commandListFailed : item.description}
            </Truncate>
            {item.busy && (
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Spinner aria-hidden="true" />
                {S.common.loading}
              </span>
            )}
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  );
}

/**
 * The mid-run send mode, as a submenu at the foot of the "+" menu: Steer (default) / Queue as a
 * follow-up / Interrupt, each with what it does under its name. Picking one keeps the menu open
 * — it is a setting, not an action — and it is never disabled: the preference is settable
 * before and during a run.
 */
function SteerModeMenu({
  steerMode,
  onChangeSteerMode,
}: {
  steerMode: SteerMode;
  onChangeSteerMode: (mode: SteerMode) => void;
}) {
  const modes: { mode: SteerMode; label: string; hint: string }[] = [
    { mode: "steer", label: S.chat.steerModeSteer, hint: S.chat.steerModeSteerHint },
    { mode: "followup", label: S.chat.steerModeFollowUp, hint: S.chat.steerModeFollowUpHint },
    { mode: "interrupt", label: S.chat.steerModeInterrupt, hint: S.chat.steerModeInterruptHint },
  ];
  const current = modes.find((m) => m.mode === steerMode) ?? modes[0]!;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <SlidersHorizontalIcon className="text-muted-foreground" />
        <span className="min-w-0 flex-1">{S.chat.steerModeLabel}</span>
        <span className="ml-3 text-xs text-muted-foreground">{current.label}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        <DropdownMenuRadioGroup
          value={steerMode}
          onValueChange={(value) => onChangeSteerMode(value as SteerMode)}
        >
          {modes.map((m) => (
            <DropdownMenuRadioItem
              key={m.mode}
              value={m.mode}
              closeOnClick={false}
              className="items-start"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span>{m.label}</span>
                <span className="text-xs text-pretty text-muted-foreground">{m.hint}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** A toolbar control named only by its icon: the accessible name, and the same words on hover. */
function ToolbarTip({
  label,
  keys,
  children,
}: {
  label: string;
  /** The key that does the same, after the label (Send's Enter). */
  keys?: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>
        {label}
        {keys !== undefined && <Kbd>{keys}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * "Upload original images", the "+" menu's second settings row: the image icon, the name with
 * its "?" and the check. What turning it on changes sits behind the "?" (a hover opens it, a
 * click pins it; a tap on a touch screen), never as a line under the name; a pick on the name
 * flips it. A pick commits at once and keeps the menu open (a setting, not an action); it is
 * settable before and during a run and applies to the images picked after it.
 */
function UploadOriginalRow({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  // The "?" is its own control inside the row: a press on it opens the explanation and must not
  // reach the menu item, which would flip the setting.
  const keep = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <DropdownMenuCheckboxItem
      checked={on}
      onCheckedChange={(checked) => onChange(checked)}
      closeOnClick={false}
      aria-description={S.chat.uploadOriginalInfo}
    >
      <ImageIcon className="text-muted-foreground" />
      {/* The name, then its "?" right after it (a "?" sits after its title). */}
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {S.chat.uploadOriginal}
        <InfoPopover
          subject={S.chat.uploadOriginal}
          // A menu opened with the mouse gives the focus to the first control in it that Tab reaches:
          // this one lit its row, and Enter then flipped the setting.
          tabIndex={-1}
          side="right"
          contentClassName="max-w-72"
          onClick={keep}
          onPointerDown={keep}
          onPointerUp={keep}
          onMouseDown={keep}
          onMouseUp={keep}
          onKeyDown={keep}
        >
          {S.chat.uploadOriginalInfo}
        </InfoPopover>
      </span>
    </DropdownMenuCheckboxItem>
  );
}

/**
 * The skills to send a message with, opened from the "+" menu's Skills entry and standing on its
 * button: the shared SkillPickList (search box + toggle rows), without its bulk row — picking
 * skills for a message is a per-message act on a handful of names, not a set to fill in. A row
 * toggles and **the panel stays open**; Escape or a press outside closes it, and the caret goes
 * back to the text. The chosen ones are the chips above the text.
 */
function SkillPicker({
  open,
  onOpenChange,
  anchor,
  returnFocus,
  skills,
  selected,
  onToggle,
  direction,
}: {
  open: boolean;
  onOpenChange: ComponentProps<typeof Popover>["onOpenChange"];
  anchor: RefObject<HTMLElement | null>;
  returnFocus: RefObject<HTMLElement | null>;
  skills: SkillMetadataItem[];
  selected: string[];
  onToggle: (name: string) => void;
  direction: "up" | "down";
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverContent
        anchor={anchor}
        finalFocus={returnFocus}
        side={direction === "up" ? "top" : "bottom"}
        align="start"
        collisionAvoidance={{ align: "shift" }}
        aria-label={S.chat.skillsSelect}
        className="w-[26rem] max-w-[calc(100vw-2rem)] p-1.5"
      >
        <SkillPickList
          skills={skills}
          selected={selected}
          onToggle={onToggle}
          emptyHint={S.chat.skillsEmptyHint}
        />
      </PopoverContent>
    </Popover>
  );
}

/** One entry of the composer's "+" extension menu. */
interface PlusMenuItem {
  key: string;
  /** A Lucide icon, or a mark of its own (a plugin's icon). */
  icon: ReactNode;
  label: string;
  /** A line under the name, only where it adds what the name does not say (a consequence). */
  desc?: string;
  /** Whether the entry is currently engaged (rendered with a check mark; picking toggles). */
  active: boolean;
  /** Grayed out and inert (e.g. goal mode while a run is in progress); the menu still opens. */
  disabled?: boolean;
  /** Opens a list of its own, which takes the keyboard; after any other pick the text has it. */
  opens?: boolean;
  /** Drawn greyed but still picked: an offer whose pick does what `trailing` names (an install). */
  offer?: boolean;
  /** Words at the row's end: what picking an offer does. */
  trailing?: ReactNode;
  onSelect: () => void;
}

/**
 * The composer's "+" extension menu: a general-purpose entry point for input add-ons (uploads,
 * goal mode, the Agent's composer modes) plus input settings (`footer`: the mid-run send mode and "Upload original images").
 * Data-driven — the caller passes the item list and footer; the menu itself knows nothing about
 * the entries. The button is never disabled: settings must stay reachable during a run, so
 * unavailable *items* gray out individually instead.
 */
function PlusMenu({
  items,
  footer,
  direction = "up",
  triggerRef,
  returnFocus,
}: {
  items: PlusMenuItem[];
  footer?: ReactNode;
  direction?: "up" | "down";
  triggerRef?: RefObject<HTMLButtonElement | null>;
  /** The text of the message, which has the keyboard once an entry is picked. */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  // The entry picked: closed without one, the menu gives the keyboard back to its button.
  const pickedRef = useRef<PlusMenuItem | null>(null);
  // An entry is a toggle checked while engaged, or opens a list of its own (Skills, whose picks
  // are the chips over the text). A pick closes the menu as it acts — an upload entry opens the file dialog, which must happen inside the click. A description, where
  // an entry has one, sits under the name, muted.
  return (
    <PromptInputActionMenu
      onOpenChange={(open) => {
        if (open) pickedRef.current = null;
      }}
    >
      <ToolbarTip label={S.chat.plusMenu}>
        <PromptInputActionMenuTrigger ref={triggerRef} aria-label={S.chat.plusMenu} />
      </ToolbarTip>
      <PromptInputActionMenuContent
        side={direction === "up" ? "top" : "bottom"}
        className="w-80 max-w-[calc(100vw-2rem)]"
        finalFocus={(by) => {
          if (pickedRef.current?.opens) return false;
          // A tap leaves the on-screen keyboard down.
          return pickedRef.current && by !== "touch" ? returnFocus.current : true;
        }}
      >
        {items.map((item) => {
          const row = {
            disabled: item.disabled ?? false,
            closeOnClick: true,
            className: "items-start",
            onClick: () => {
              pickedRef.current = item;
              item.onSelect();
            },
            children: (
              <>
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4">
                  {item.icon}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={item.offer ? "text-muted-foreground" : undefined}>
                    {item.label}
                  </span>
                  {item.desc !== undefined && (
                    <span className="text-xs text-pretty text-muted-foreground">{item.desc}</span>
                  )}
                </span>
                {item.trailing !== undefined && (
                  <span className="ml-2 shrink-0 text-xs">{item.trailing}</span>
                )}
              </>
            ),
          };
          return item.opens ? (
            <DropdownMenuItem key={item.key} aria-haspopup="dialog" {...row} />
          ) : (
            <DropdownMenuCheckboxItem key={item.key} checked={item.active} {...row} />
          );
        })}
        {footer !== undefined && (
          <>
            <DropdownMenuSeparator />
            {footer}
          </>
        )}
      </PromptInputActionMenuContent>
    </PromptInputActionMenu>
  );
}

/** How the read of a command's list stands while there is no list to open. */
export interface ListRead {
  state: "loading" | "failed";
  /** Reads it again after a failure. */
  again: () => void;
}

interface SlashCommand {
  cmd: string;
  desc: string;
  modeName?: string;
  /** Its list is not there yet, or could not be read: `run` waits for it, or reads it again. */
  list?: ListRead["state"];
  run: () => void;
}

/**
 * The upload caps are not compiled in here: they are admin-settable and arrive on `/api/me` (see
 * state/auth uploadLimits), so the tray's intake check and the server's cannot drift apart and the
 * toast can name the number actually in force. The attachments themselves live in an
 * AttachmentTray (lib/attachment-tray): each image is prepared off the main thread — normalized,
 * or at original quality with "Upload original images" on — and every attachment uploads on its
 * own before the message that names it.
 */

/** The toast for a batch the tray did not take all of. */
function refusalText(refusal: IntakeRefusal): string {
  switch (refusal.kind) {
    case "too_many_images":
      return S.chat.tooManyImages(refusal.max, refusal.dropped);
    case "too_many_files":
      return S.chat.tooManyFiles(refusal.max, refusal.dropped);
    case "too_large":
      return S.chat.attachmentTooLarge(refusal.name, refusal.limitMb);
    case "unreadable":
      return refusal.heic ? S.chat.attachmentHeic : S.chat.attachmentUnreadable;
  }
}

/** A staged tile that is not ready yet: what it is doing, in words, and Retry where one helps. */
interface TileStatus {
  state: "processing" | "uploading" | "error";
  label: string;
  /** How far the upload is, short enough to stand on a picture. */
  percent?: string;
  onRetry?: () => void;
}

/**
 * A staged tile's status line, or undefined once it is ready. A refusal over a per-file ceiling
 * is said with the number in force (the server's own sentence is English); any other refusal
 * carries the server's words.
 */
function trayStatus(
  item: TrayImage | TrayFile,
  limitMb: number,
  retry: () => void,
): TileStatus | undefined {
  switch (item.state) {
    case "ready":
      return undefined;
    case "processing":
      return { state: "processing", label: S.chat.attachmentProcessing };
    case "uploading":
      return {
        state: "uploading",
        label: S.chat.attachmentUploading(Math.round(item.progress * 100)),
        percent: `${Math.round(item.progress * 100)}%`,
      };
    case "error": {
      const reason = item.error?.reason;
      if (reason === "unreadable") return { state: "error", label: S.chat.attachmentUnreadable };
      if (reason === "heic") return { state: "error", label: S.chat.attachmentHeic };
      if (reason === "lost") return { state: "error", label: S.chat.attachmentLost };
      if (reason === "too_large") {
        return { state: "error", label: S.chat.attachmentTooLarge(item.name, limitMb) };
      }
      if (reason === "refused") {
        return {
          state: "error",
          label: S.chat.attachmentRefused(item.error?.message ?? ""),
          onRetry: retry,
        };
      }
      return { state: "error", label: S.chat.attachmentUploadFailed, onRetry: retry };
    }
  }
}

/**
 * A quiet line above the box, a row like the queued messages': the transcript ends at its edge, so
 * no line of text is cut across in the open.
 */
function BoxHint({ children }: { children: ReactNode }) {
  return (
    <Item size="xs" variant="outline" className="mb-2">
      <ItemContent>
        <ItemDescription>{children}</ItemDescription>
      </ItemContent>
    </Item>
  );
}

/** A staged picture fills its tile, as tall as a file's tile beside it. */
const pictureClass = "aspect-auto h-11 w-20 rounded-[inherit]";

/**
 * One staged attachment in the composer's header band, on the kit's Attachment: its picture or
 * file mark, the file's name and size, and — until it is uploaded — what it is doing (processing,
 * the upload's percent, or why it stopped, with Retry where one helps). The picture waits on a
 * spinner while its thumbnail is made off the main thread. A tile has its final width from the
 * start, so the ones beside it stand still: a picture carries its percent on itself, and only words
 * about a failure stand beside it.
 */
function StagedTile({
  status,
  media,
  title,
  size,
  removeLabel,
  onRemove,
}: {
  status: TileStatus | undefined;
  media: ReactNode;
  /** A file's name; an image has none on its tile. */
  title?: string;
  size?: string;
  removeLabel: string;
  onRemove: () => void;
}) {
  const line = status?.label ?? size;
  const failed = status?.state === "error";
  return (
    <Attachment
      size="sm"
      state={status?.state ?? "done"}
      // A picture fills its tile with or without a line beside it: the box keeps its height.
      className={`rounded-lg ${title === undefined ? "p-0" : "max-w-60"}`}
    >
      {media}
      {title === undefined && status !== undefined && !failed && (
        <span
          role="status"
          className="absolute inset-0 grid place-content-center rounded-[inherit] font-medium tabular-nums data-[percent]:bg-background/70"
          {...(status.percent !== undefined ? { "data-percent": "" } : {})}
        >
          <span aria-hidden>{status.percent}</span>
          <span className="sr-only">{status.label}</span>
        </span>
      )}
      {(title !== undefined || failed) && (
        // Clear of the ×, which stands over the tile's corner.
        <AttachmentContent className={title === undefined ? "pe-4" : "min-w-24 pe-2"}>
          {title !== undefined && <AttachmentTitle>{title}</AttachmentTitle>}
          {line !== undefined && (
            <AttachmentDescription
              className={failed ? "text-destructive" : undefined}
              aria-live="polite"
            >
              {line}
            </AttachmentDescription>
          )}
        </AttachmentContent>
      )}
      {status?.onRetry !== undefined && (
        <AttachmentActions>
          <AttachmentAction aria-label={S.chat.retryUpload} onClick={status.onRetry}>
            <RefreshCwIcon />
          </AttachmentAction>
        </AttachmentActions>
      )}
      <AttachmentAction corner aria-label={removeLabel} onClick={onRemove}>
        <XIcon />
      </AttachmentAction>
    </Attachment>
  );
}

/**
 * Appends the draft's attachments to a task input — images first (in pick order), then the clips
 * the model hears, then files — as a message to `target` names them: by upload id where they are staged there, inline
 * otherwise. One place, because every send path submits the same draft: the normal send, the
 * follow-up queue, the @ handoff and the `/model` switch.
 */
async function appendAttachmentParts(
  input: TaskInputPart[],
  tray: AttachmentTray,
  target: string | null,
): Promise<void> {
  // Both read the tray now: what is staged while an inline picture is encoded is the next message's.
  const [images, clips, files] = await Promise.all([
    tray.imageParts(target),
    tray.audioParts(),
    tray.fileParts(target),
  ]);
  for (const part of images) input.push({ type: "image_url", ...part });
  for (const dataUrl of clips) input.push({ type: "audio", dataUrl });
  for (const part of files) input.push({ type: "file", ...part });
}

/**
 * The message body: the staged quotations, then what was typed. Blank parts are dropped so a
 * quotation sent with no sentence after it does not trail an empty line.
 */
function withReferences(references: readonly ComposerReference[], typed: string): string {
  if (references.length === 0) return typed;
  return [...references.map((r) => r.text), typed].filter((part) => part !== "").join("\n\n");
}

/**
 * What a parent can ask of a mounted composer, handed over through ChatInput's `controlRef`.
 * Three entries: a surface that composes a whole prompt puts it in this composer instead of
 * submitting it on its own, a surface that contributes one reference stages it beside
 * whatever is already being typed, and a surface that only asks for an answer sends focus here.
 */
export interface ComposerControl {
  /**
   * Put a composed prompt in the text body and preselect the skills it pins — without sending
   * anything. `pinnedSkills` is the caller's full list; names the current Agent has not
   * installed are dropped here, where the installed list already lives. Pass an empty list to
   * leave the composer's own Skill selection untouched. Replacing text the user typed asks first.
   * An empty prompt empties the text body: a reply's choice offers "Other…", and the answer it
   * asks for is the one the user types here.
   */
  fillPrompt: (prompt: string, pinnedSkills: readonly string[]) => void;
  /**
   * Move focus to the text body and leave everything in it as it is, for a surface that asks
   * for an answer in the user's own words without clearing what is there.
   */
  focus: () => void;
  /**
   * Stage a contribution as a chip rather than typing it into the draft — a file, a directory
   * or a quoted range from the Files panel, or an excerpt selected in the conversation. The
   * text rides the message when it is sent; what the composer shows is the thing it points at.
   */
  addReference: (reference: ComposerReference) => void;
  /**
   * Put a message that was already sent back in the draft for editing — 「[修改]」 on a stopped
   * run's marker. It merges as a recalled queued message does: its text in front of whatever
   * is typed, its images and files ahead of the staged ones; its Skills join the selection
   * (those the Agent still has). Nothing typed is lost and nothing is asked. False, with
   * nothing changed, while a send is in flight: that send is about to clear the draft.
   */
  restoreMessage: (message: RestoredMessage) => boolean;
  /** What a message this composer did not send itself, named by its draft's mark, takes from it. */
  sentBefore: (mark: SendingMark) => SentDraft;
  /** Such a message is where it was sent: what it took leaves the composer. */
  clearSent: (sent: SentDraft) => void;
  /**
   * Hand what is in the box to another conversation: its words, its quotations, its Skills and its
   * staged images and files, whose tray now belongs to the caller. The box is left empty.
   */
  handOver: () => HandedOver;
}

/** What a composer gives away (ComposerControl.handOver); the tray is null with nothing staged. */
export interface HandedOver {
  text: string;
  references: ComposerReference[];
  skills: string[];
  tray: AttachmentTray | null;
}

/**
 * Attention notices already put down, for the rest of the tab session (keys: `composerNotice`).
 *
 * Module state rather than storage: the notice reports a live mismatch between two settings, so
 * a dismissal should not outlive the tab that saw it — reopening the app after changing either
 * side deserves a fresh answer.
 */
const dismissedNotices = new Set<string>();

/** How long a send goes without a sign of it on the button. */
const SLOW_SEND_MS = 400;

/** How long the row under the box waits for a read that neither answers nor fails. */
const ROW_WAIT_MS = 5000;

/**
 * The row's words come from several reads, and each longer or shorter word moves its neighbours: it
 * shows once, when all are there. After that it stays, whatever is read again.
 */
function useRowStands(read: boolean): boolean {
  const [stands, setStands] = useState(read);
  if (read && !stands) setStands(true);
  useEffect(() => {
    if (stands) return;
    const timer = setTimeout(() => setStands(true), ROW_WAIT_MS);
    return () => clearTimeout(timer);
  }, [stands]);
  return stands || read;
}

export function ChatInput({
  status,
  onSend,
  onSteer,
  steeringDeliveredCount,
  pendingSteering = [],
  returnedSteering = [],
  returned,
  onRecallSteering,
  onQueueFollowUp,
  queuedFollowUps = 0,
  pendingFollowUps = [],
  onRecallFollowUp,
  onInterruptSend,
  onInterruptFollowUp,
  onInterruptSteering,
  onStop,
  onCompact,
  modelRef,
  models,
  onChangeModel,
  onSwitchModel,
  onPickSessionModel,
  defaultModel,
  thinkingLevel,
  onChangeThinkingLevel,
  turnThinkingLevel,
  onChangeTurnThinkingLevel,
  contextWindow,
  compactionLimit,
  onChangeCompactionLimit,
  onOpenAgentSettings,
  refusalHandoff,
  onShowRefusal,
  contextNow,
  contextStale = false,
  sessionId,
  onLeaveTray,
  vision,
  audio = false,
  approvalMode,
  approvalModes,
  sandbox,
  onChangePermission,
  onReadPermission,
  sendWaiting = false,
  sendChecking = false,
  modelsPending = false,
  modeSaving,
  autoFocus,
  agents,
  agentsRead,
  modelsRead,
  agentsMachineId = null,
  machineId,
  currentAgentId,
  skills,
  skillsAnswer,
  initialSkills,
  initialSteeringSkills,
  initialGoal,
  onGoalChange,
  goalPlugin = null,
  switches,
  onSkillsChange,
  onHandoff,
  initialText,
  outsideWords,
  alreadySent = null,
  onAlreadySent,
  onTextChange,
  history = [],
  initialHandoffTargetId,
  onHandoffTargetChange,
  initialPendingModelRef,
  onPendingModelChange,
  controlRef,
  draftUploads,
  resizableDraft = false,
  details,
  detailsRead = true,
  variant = "session",
  cover = null,
}: {
  draftUploads?: DraftUploads;
  status: SessionStatus;
  /**
   * Returns whether it succeeded: on failure the input draft is kept (not cleared).
   * `goal` is non-null when goal mode is engaged: the text is the objective and the server
   * loops the Session until the goal reaches a terminal state (budget -1 = unlimited).
   */
  onSend: (
    input: TaskInputPart[],
    goal: { budget: number } | null,
    sent: SentDraft,
  ) => Promise<boolean>;
  /**
   * Mid-run steering (session state only): while a Task is running, Enter/send queues the
   * trimmed text **and any attached images and files** for the running agent — delivered
   * between turns as a standalone `[user_steering]` user message followed by its images,
   * with the files riding the text as `[attached file: <path>]` lines (#140: a file-only
   * draft steers exactly like an image-only one). `"queued"` clears the text, images and
   * files (the message then waits in the queued tray above the input — or, in the subagent
   * panel, behind the queued hint); `"not_running"` (409 race with completion) makes the
   * input fall back to its full normal send path; `"failed"` keeps the draft. When absent
   * (draft state), the input stays send-disabled while running, as before.
   */
  onSteer?: (
    text: string,
    images: SteerRequest["images"],
    files: SteerRequest["files"],
    sent: SentDraft,
    audio?: string[],
  ) => Promise<"queued" | "not_running" | "failed">;
  /**
   * The subagent panel's only: count of user inputs already visible in the child's stream. A
   * steer there shows a queued hint until this increases past its value at queue time (the
   * message was delivered) — the panel has no undelivered-steering mirror to list. The main
   * conversation passes none: its queued tray lists the message itself (`pendingSteering`).
   */
  steeringDeliveredCount?: number;
  /**
   * The server's undelivered-steering mirror as the stream controller shows it: one row each in
   * the queued tray on the input's top edge (queued-steering.tsx), with Interrupt, Recall and
   * Copy. The controller hands a row over to its delivered bubble in one update, so the row
   * leaves in the same frame the bubble appears in the transcript.
   */
  pendingSteering?: readonly PendingSteeringInfo[];
  /**
   * Steering a finished run never delivered — an interrupt while a tool was running is the
   * ordinary way to produce one. This component takes each back into the draft as soon as it
   * sees it, so the typed message lands in the input box instead of disappearing with the run.
   */
  returnedSteering?: PendingSteeringInfo[];
  /** How it does so (use-returned-messages.ts); absent, `returnedSteering` is left alone. */
  returned?: ReturnedMessages;
  /**
   * Recall an undelivered steering message (#287): resolves to its original content, which
   * this component restores into the draft (text / images / files), or null when the recall
   * failed (already delivered — the parent toasts). Renders Recall on each queued tray row
   * when supplied.
   */
  onRecallSteering?: (steerId: string) => Promise<RecalledMessageResponse | null>;
  /**
   * Follow-up queue (session state only): posts the full input with `queueIfBusy` — a busy
   * session holds it server-side and auto-sends it as an ordinary next task once the current
   * run finishes. Offered as the "follow-up" choice of the mid-run mode switch; when absent,
   * only steering is offered while running.
   */
  onQueueFollowUp?: (input: TaskInputPart[], goal: null, sent: SentDraft) => Promise<boolean>;
  /** Server-reported queued follow-up count (from task_state): renders the "N queued" hint until they auto-send. */
  queuedFollowUps?: number;
  /**
   * Queued follow-up tasks with per-entry content (from task_state): renders one line each —
   * with a recall button — instead of the bare count; empty on old servers (the count hint
   * stays as the fallback).
   */
  pendingFollowUps?: readonly WaitingFollowUp[];
  /** Recall a queued follow-up (#287): same contract as onRecallSteering, for the follow-up queue. */
  onRecallFollowUp?: (followUpId: string) => Promise<RecalledMessageResponse | null>;
  /**
   * Interrupt, then send (session state only): posts the full input with `interrupt` — a busy
   * session stops its run and sends this right after the turn it cut; undelivered steering
   * comes back to the draft as it does on Stop. Offered as the "interrupt" choice of the
   * mid-run mode switch.
   */
  onInterruptSend?: (input: TaskInputPart[], goal: null, sent: SentDraft) => Promise<boolean>;
  /** Turns one queued follow-up into an interrupt (the Interrupt link on its line); false when it failed. */
  onInterruptFollowUp?: (followUpId: string) => Promise<boolean>;
  /** Turns one undelivered steering message into an interrupt (the Interrupt on its tray row); false when it failed. */
  onInterruptSteering?: (steerId: string) => Promise<boolean>;
  /**
   * Used instead of onSend when an `/agent` target chip is staged: opens a new chat for the
   * target agent (the current Session receives no message). Returns whether it succeeded
   * (draft kept on failure). Supplied for an active Session only — a draft has no conversation
   * to hand over, so `/agent` is not offered there (same gating as `/model`'s onSwitchModel).
   */
  onHandoff?: (target: AgentSummary, input: TaskInputPart[], sent: SentDraft) => Promise<boolean>;
  onStop: () => Promise<void>;
  /** Manual context compaction (/compact). Optional: without it the command is not offered (the draft has no Session to compact, and the subagent variant has no compaction surface). */
  onCompact?: () => Promise<void>;
  /** Currently selected model reference ((provider, modelId) is the unique key); null = not yet chosen. */
  modelRef: ModelRefDto | null;
  /**
   * Candidate model list: when supplied together with onChangeModel, renders the model selector
   * to the left of the send button (draft state); with onPickSessionModel instead (session
   * state), the same selector switches this conversation's model; with neither (the subagent
   * composer), it only looks up the model's display name for the read-only badge.
   */
  models?: ModelInfo[];
  /** Changes the selected model in draft state; not passed once the Session exists. */
  onChangeModel?: (ref: ModelRefDto) => void;
  /**
   * Session state: the `/model` handoff — opens a NEW session on the picked model carrying this
   * conversation and navigates there; the draft written after the pick is posted as the new
   * session's first task, and this conversation stays as it is. Returns whether it succeeded
   * (draft kept on failure). Only passed for an active session (the command is additionally
   * gated on not running/compacting); picking the current model is a no-op.
   */
  onSwitchModel?: (ref: ModelRefDto, input: TaskInputPart[], sent: SentDraft) => Promise<boolean>;
  /**
   * Session state: a pick in the toolbar's model picker, which switches THIS conversation onto
   * the picked model (compacting on the current one first). The parent owns the decision and
   * the confirm dialog; the picker only reports the pick, and is disabled while a Task runs or
   * a compaction is under way. Not passed to the subagent composer, whose badge stays display-only.
   */
  onPickSessionModel?: (ref: ModelRefDto) => void;
  /** Project default model (marked "default" on the selector's candidate item). */
  defaultModel?: ModelRefDto;
  /**
   * Draft state: the selected Agent's current thinking level ("" = no override / provider
   * default; null while the Agent config is loading — the picker renders disabled). Supplied
   * together with onChangeThinkingLevel; without the callback the picker isn't rendered.
   */
  thinkingLevel?: string | null;
  /**
   * Draft state: writes the picked level straight through to the Agent settings (the parent
   * persists it via the agent-config API; the session created on first send picks it up and it
   * becomes the Agent's new default).
   */
  onChangeThinkingLevel?: (level: string) => void;
  /**
   * Session state: the Session's thinking level to DISPLAY — the parent resolves it as "the
   * user's pick for this session, else the Agent config's level" ("" = neither known yet),
   * so the picker auto-follows the config until touched. A pick is the parent's own state:
   * it pins the level on the Session (PATCH), and core applies it from the next LLM request
   * (soft-limited; a pick mid-chat is confirmed first, offering to compact); nothing rides a
   * task. Never written through to the Agent config (that behavior stays draft-only).
   */
  turnThinkingLevel?: string;
  /** Session state: pins the thinking level on this session (effective from its next LLM request); also enables the editable picker. */
  onChangeTurnThinkingLevel?: (level: string, sameUpstream?: boolean) => void;
  /** Model's context window (from models config; when not configured, the ring's cap falls back to 128000 via resolveContextWindow). */
  contextWindow?: number;
  /**
   * The Agent's CONFIGURED `compaction.max_context_length` (its seeded default when the config
   * carries none), fetched by the parent alongside the Agent's thinking level. It gives the
   * context ring the threshold it fills against, and it is the number the small-window notice
   * below is judged against. Absent where no Agent config is at hand (the draft and subagent
   * composers, and the moment before the fetch lands): the ring then falls back to the model
   * window and the notice cannot be raised at all.
   */
  compactionLimit?: number;
  /** Writes a new compaction threshold to the Session's Agent and re-reads `compactionLimit` from it: what the context panel's threshold menu commits through. Absent wherever no Agent config is at hand, leaving the threshold a readout. */
  onChangeCompactionLimit?: (maxContextLength: number) => Promise<void>;
  /** Opens the Session Agent's settings, where the compaction threshold is edited: the attention notice's action. */
  onOpenAgentSettings?: () => void;
  /**
   * The Session's refusal hand-off (`refusalHandoff`): its occurrence, and the provider's words
   * when it sent any, raising its notice; absent off session state.
   */
  refusalHandoff?: { occurrence: string; message?: string } | null;
  /** Opens the refused request's failure details from the notice's 「[详情]」; absent where the host cannot show them. */
  onShowRefusal?: () => void;
  /** Current context usage (total of the most recent main-session Request). */
  contextNow: number;
  /** After a successful compaction, before the next regular Request reports usage: usage is **unknown** (not 0); the ring is drawn empty and the value shown as `—`. */
  contextStale?: boolean;
  /**
   * Enables the context ring's composition panel, which is served by a Session-level endpoint.
   * Omitted in the draft composer (no Session yet) and in the subagent composer (a child Session
   * is not registered in the sessions table, so the endpoint cannot resolve it) — the ring stays
   * the plain readout it has always been there.
   */
  sessionId?: string;
  /** The box goes off the page: true takes over what is attached, uploads in flight included. */
  onLeaveTray?: (tray: AttachmentTray) => boolean;
  /** Whether the current model supports image input (models config's vision; assumed supported by default). */
  vision: boolean;
  /**
   * Whether the current model hears audio (as the server reports it, PRFC-0041). WAV and MP3 files
   * then go to it as sound, and the "+" menu can record; otherwise a sound is a file like any other.
   */
  audio?: boolean;
  /** Null while it is not known yet (a draft whose server has not answered): no level is drawn. */
  approvalMode: ApprovalMode | null;
  /**
   * The approval modes the permission button may offer, in order (`approvalModeChoices`): all
   * four, except that an organization's Session leaves out `always-ask` unless it is the current
   * value. A preset whose approval mode is not listed is left out of the menu, unless it is the
   * current preset. The button's level and title follow `approvalMode` whatever the list holds.
   */
  approvalModes: readonly ApprovalMode[];
  /** The Session's own sandbox policy (the draft's pick before there is a Session). */
  sandbox: SessionSandbox;
  /** Saves a preset's approval mode and sandbox together; a returned promise keeps the permission button's pick on screen until the save settles. */
  onChangePermission: (pick: PermissionPick) => void | Promise<unknown>;
  /** Reads the permission again: given once reading it failed, while `approvalMode` is null. */
  onReadPermission?: () => void;
  /**
   * A sent message is not away yet: it waits for what it needs (a new chat's Agent, model,
   * defaults), or left from another page of this draft. Send says so, and sends nothing more.
   */
  sendWaiting?: boolean;
  /** Then: what Send waits for is whether the last message arrived, whose answer was lost. */
  sendChecking?: boolean;
  /** No model is known yet, but one will be: a message may be sent, and `onSend` waits for it. */
  modelsPending?: boolean;
  modeSaving: boolean;
  /** Take the keyboard each time the composer comes on screen, under the rules of composer-autofocus.ts. */
  autoFocus?: boolean;
  /** Agent list of the current Project: the `/agent` command's candidates (without any, the command isn't offered). */
  agents: AgentSummary[];
  /**
   * While the Agents, or the models, have not been read: `/agent` and `/model` are offered already.
   * One that is run waits and opens its list when it arrives; after a failure it reads it again.
   */
  agentsRead?: ListRead | undefined;
  modelsRead?: ListRead | undefined;
  /** The machine `agents` lives on, for their pictures; null (the default) for this server. */
  agentsMachineId?: string | null;
  /**
   * The machine the conversation runs on (null: this server), whose Sandbox settings the
   * permission menu's More… opens. Not `agentsMachineId`: a Session's `/agent` candidates are
   * this server's Agents wherever the Session runs.
   */
  machineId: string | null;
  /** The Agent this composer already belongs to (the Session's, or the draft's selection): marked as the current entry in the `/agent` picker. */
  currentAgentId?: string;
  /**
   * Skills installed on the current Agent, as last answered (use-agent-skills.ts; empty until
   * then): candidates for the bottom toolbar's skills dropdown, and the same source feeds the
   * slash menu's skill command entries.
   */
  skills: SkillMetadataItem[];
  /** Whose list `skills` is and how old: what a picked Skill missing in it is judged by. Without it, none is dropped. */
  skillsAnswer?: SkillsAnswer;
  /**
   * Initially selected skill names (draft restore; the skill library page's quick-invoke writes
   * this into the draft cache): read once on mount; a name the Agent turns out not to have is
   * dropped.
   */
  initialSkills?: string[];
  /** The subset explicitly chosen for the running task in this draft. */
  initialSteeringSkills?: string[] | undefined;
  /** Start in goal mode, with this budget (a draft's, or a plugin's quick start): read once on mount. */
  initialGoal?: DraftGoal | undefined;
  /** Goal mode or its budget changed; undefined: it is off. After a send it calls back too. */
  onGoalChange?: (goal: DraftGoal | undefined) => void;
  /**
   * The goal plugin check for the Agent this composer sends to (goal-plugin-gate.ts): while the
   * goal chip is engaged and the plugin is missing, a notice above the input offers to install
   * it and Send is held. Absent or null, nothing is checked and the server refuses instead.
   */
  goalPlugin?: GoalPluginGate | null;
  /**
   * The composer's switches (prompt-modes.ts): each one the Agent offers is a "+" menu entry, and
   * each one on is a chip. The caller owns which are on and sends them with every Task but a goal,
   * so a goal engaged here grays the entries out and hides the chips.
   */
  switches?: ComposerSwitches;
  /** Callback when selected skills change (check/prune; the clear after a successful send does not call back, same as onTextChange). */
  onSkillsChange?: (names: string[], steering?: string[]) => void;
  /**
   * Draft's initial text (restored on mount; paired with onTextChange for draft auto-caching).
   * Undefined when the draft is not stored: the box's own text of before counts then.
   */
  initialText?: string | undefined;
  /** What other devices and windows write into the same draft. */
  outsideWords?: OutsideWords;
  /**
   * A message still in the box that the conversation turned out to have (sent-draft.ts,
   * `arrivedHere`): it leaves, and `onAlreadySent` drops the host's stored copy.
   */
  alreadySent?: SendingMark | null;
  onAlreadySent?: (sent: SentDraft) => void;
  /**
   * Callback when the user edits the text body (including paths that rewrite the text such as
   * running a slash command); the clear after a successful send does **not** call back — at
   * that point the parent has already cleared the draft cache entirely, and calling back would
   * resurrect it.
   */
  onTextChange?: (text: string, editedAt?: number) => void;
  /**
   * This session's previous composer inputs (oldest → newest) for shell-style ↑/↓ recall
   * (see input-history.ts for what qualifies). Omitted in draft state — a draft has no
   * history to recall yet, and the arrows then keep their native meaning.
   */
  history?: string[];
  /** Draft restore: the agentId of the staged handoff target (resolved once agents are ready; discarded if stale). */
  initialHandoffTargetId?: string;
  /** Callback when the staged handoff target changes (picked/removed; the clear after a successful send does not call back, same as onTextChange). */
  onHandoffTargetChange?: (agentId: string | null) => void;
  /**
   * Draft restore: the staged `/model` switch target (resolved once models are ready; discarded
   * when that model is gone or is the one this session already runs). Cached for the same
   * reason as the handoff target — the composer text survives an unmount, so its chip must too,
   * or Enter would post the message to the current session on the old model.
   */
  initialPendingModelRef?: ModelRefDto;
  /** Callback when the staged model switch changes (picked/removed; the clear after a successful send does not call back, same as onTextChange). */
  onPendingModelChange?: (ref: ModelRefDto | null) => void;
  /**
   * Which surface this composer serves. `"session"` (default) is the main conversation with
   * every affordance. `"subagent"` drives one subagent child from the panel: the same body,
   * skills, slash skill commands, thinking level, approval mode, context ring and model badge
   * — minus what a child has no semantics for (goal mode, image/file attachments and the "+"
   * menu carrying them, paste/drop file intake; /compact and the follow-up queue are already
   * gated by their absent callbacks). The model badge is inert here: a child cannot switch
   * model or agent.
   */
  variant?: "session" | "subagent";
  /** The start page can give a long draft more writing space. */
  resizableDraft?: boolean;
  /**
   * Where the message goes, at the start of the row under the box (the kit's `PromptInputDetails`):
   * the Agent, the folder and the machine. The permission, the model and the context gauge follow.
   */
  details?: ReactNode;
  /** What the row says has been read, or will not be. Until then it keeps its room, empty. */
  detailsRead?: boolean;
  /**
   * Handle for the one thing a parent reaches in and does: the draft screen's example cards
   * fill this composer (see ComposerControl). A ref rather than a `fill` prop because it is a
   * one-shot action, not state — the same example clicked twice has to land twice, which a
   * prop can only express by carrying a nonce. Lifting the body text and the skill selection
   * out of here instead would drag every other writer of them (slash commands, the recall
   * restore, ↑/↓ history, the post-send clear) out with them.
   */
  controlRef?: RefObject<ComposerControl | null>;
  /**
   * What the input box shows in place of the editor while the conversation cannot be written to
   * (its machine is out of reach), given whether anything is staged in the editor under it; null
   * while it can. Everything typed, attached or picked stays as it was underneath.
   */
  cover?: ((drafted: boolean) => ReactNode) | null;
}) {
  const { locale } = useLocale();
  const avatarSrc = useAgentAvatarSrc();
  // Admin-settable, delivered on /api/me: the pre-flight checks below and the numbers in their
  // messages both come from here, so what the composer refuses is exactly what the server would.
  const { uploadLimits } = useAuth();
  const uiCtx = useSessionUiContext();
  const persistUi =
    variant === "session" &&
    uiCtx !== null &&
    sessionId !== undefined &&
    uiCtx.sessionId === sessionId
      ? uiCtx
      : null;
  const persistUiRef = useRef(persistUi);
  persistUiRef.current = persistUi;
  const mountReleaseGenRef = useRef<{ id: string | null; gen: number }>({
    id: persistUi?.sessionId ?? null,
    gen: persistUi ? getSessionReleaseGen(persistUi.sessionId) : 0,
  });
  if (mountReleaseGenRef.current.id !== (persistUi?.sessionId ?? null)) {
    mountReleaseGenRef.current = {
      id: persistUi?.sessionId ?? null,
      gen: persistUi ? getSessionReleaseGen(persistUi.sessionId) : 0,
    };
  }
  const savedComposer = persistUi
    ? readSessionUiSnapshot(persistUi.scopeKey, persistUi.sessionId)?.composer
    : undefined;
  const [text, setText] = useState(() => initialText ?? savedComposer?.text ?? "");
  /** Live text mirror for slash-command run() closures (the commands memo deliberately doesn't depend on text). */
  const textRef = useRef(text);
  textRef.current = text;
  // Staged images and files (the "+" menu, paste, drop): a draft keeps its tray while parked, so
  // its uploads carry on; a session composer stashes a non-empty tray in the in-memory UI state
  // store across unmount/eviction; any other composer owns one for its life and drops it on unmount.
  const [tray, setTray] = useState(
    () => draftUploads?.tray ?? savedComposer?.tray ?? new AttachmentTray(),
  );
  /** The tray that went to another conversation (handOver), which disposes of it; this one stays. */
  const trayGivenAway = useRef<AttachmentTray | null>(null);
  /** The tray went on with the conversation (sent-draft.ts `passOn`), which keeps it from then on. */
  const trayGone = useRef(false);
  /** Whether a recording is under way (clipRecording, below). */
  const recordsRef = useRef((): boolean => false);
  const takeTrayRef = useRef(onLeaveTray);
  takeTrayRef.current = onLeaveTray;
  useEffect(() => {
    if (draftUploads?.tray === tray) return undefined;
    return () => {
      if (trayGone.current) return;
      if (trayGivenAway.current !== tray && takeTrayRef.current?.(tray)) return;
      // Read the latest session id via ref so an in-place id heal never stashes/disposes the
      // live tray under the old id, and resolve healed ids on unmount so no orphan is created.
      const latestUi = persistUiRef.current;
      if (latestUi !== null) {
        const targetId = resolveHealedSessionUiId(latestUi.scopeKey, latestUi.sessionId);
        const released =
          targetId !== null && getSessionReleaseGen(targetId) !== mountReleaseGenRef.current.gen;
        const kept = !released && trayGivenAway.current !== tray;
        // A recording that ends as the page goes still comes to this tray.
        if (kept && targetId && (!tray.isEmpty || recordsRef.current())) {
          const uiSnap = ensureSessionUiSnapshot(latestUi.scopeKey, targetId);
          if (uiSnap && (uiSnap.composer.tray === undefined || uiSnap.composer.tray === tray)) {
            uiSnap.composer.tray = tray;
            return;
          }
        }
        if (targetId) {
          const uiSnap = readSessionUiSnapshot(latestUi.scopeKey, targetId);
          if (uiSnap && uiSnap.composer.tray === tray) uiSnap.composer.tray = undefined;
        }
      }
      if (trayGivenAway.current !== tray) tray.dispose();
    };
  }, [tray, draftUploads]);
  // A draft's files are kept by the store its tray comes from (draft-uploads.ts).
  useKeptFiles(tray, variant === "session" && !draftUploads ? sessionId : undefined);
  const {
    images,
    audio: clips,
    files: attachments,
  } = useSyncExternalStore(tray.subscribe, tray.getSnapshot);
  /**
   * Quotations staged from the Files panel. Preserved across in-session eviction in the in-memory
   * UI state store, or with the draft's files, and dropped on reload or send.
   */
  const [references, setReferences] = useState<ComposerReference[]>(() => [
    ...(savedComposer?.references ?? draftUploads?.references ?? []),
  ]);
  useEffect(() => {
    if (draftUploads) draftUploads.references = references;
  }, [draftUploads, references]);
  const [busy, setBusy] = useState(false);
  // A send that takes its time shows on the button; most are over before anyone could read it.
  const [slowSend, setSlowSend] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setSlowSend(true), SLOW_SEND_MS);
    return () => {
      window.clearTimeout(timer);
      setSlowSend(false);
    };
  }, [busy]);
  const onItsWay = sendWaiting || slowSend;
  const waitLabel = sendChecking ? S.chat.sendChecking : S.chat.sendWaiting;
  /** A message is about to leave the box: nothing is put in front of it, or sent, until it has. */
  const leaving = busy || sendWaiting;
  const [slashIndex, setSlashIndex] = useState(0);
  // Slash token start where Escape closed the menu: it stays shut for that one token.
  const [slashDismissed, setSlashDismissed] = useState<number | null>(null);
  // The command that was run before its list had arrived (`SlashCommand.list`).
  const [awaited, setAwaited] = useState<string | null>(null);
  // Switch pickers (opened by /model — session state, the model-picker dialog — and /agent, an
  // upward panel). Each command consumes its slash token immediately (same as /compact), so closing
  // a picker — Escape, click outside, or the picked-current-model no-op — can never re-open the
  // slash menu, and there is no stale token range to recompute at pick time; whatever text remains
  // is the draft (and becomes the new session's first message once the staged switch is sent).
  const [modelSwitchOpen, setModelSwitchOpen] = useState(false);
  const [agentSwitchOpen, setAgentSwitchOpen] = useState(false);
  // Staged handoff target from /agent (chip, fixed at the front of the input); only one allowed, picking again replaces it directly.
  const [target, setTarget] = useState<AgentSummary | null>(null);
  // Staged model switch from /model (chip too), cached in the draft exactly like the handoff
  // target: the composer's text is cached and this component is keyed by session id, so a chip
  // kept only in component state would disappear on a session switch while the text it belongs
  // to came back — and Enter would then post that text to the current session on the old model.
  const [pendingModel, setPendingModel] = useState<ModelInfo | null>(null);
  // Selected skills (dropdown checklist, multi-select): initial value comes from draft restore (quick-invoke pre-selection), cleared on successful send.
  const [selectedSkills, setSelectedSkills] = useState<string[]>(initialSkills ?? []);
  const [steeringSkills, setSteeringSkills] = useState<string[]>(initialSteeringSkills ?? []);
  // Cursor position (tracked via onChange/onSelect): the slash menu matches the token at the caret.
  const [caret, setCaret] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The box filling the conversation's room for long writing.
  const [expanded, setExpanded] = useState(false);
  const kitStrings = useKitStrings();
  // The composer, its notices and its send button are never under the corner's progress cards
  // and download window: the corner column stands above it where they would meet.
  const rootRef = useRef<HTMLDivElement>(null);
  useKeepCornerClear(rootRef);
  // Takes the keyboard each time the composer comes on screen, not only when it mounts: see
  // composer-autofocus.ts for why the textarea's own `autoFocus` never fired for a Session.
  useComposerAutoFocus(textareaRef, autoFocus === true);
  // What was typed for this conversation before its composer was on screen.
  const pageSession = usePageSession();
  const draftRef = useRef({ isEmpty: true, send: async () => {} });
  useTypeAhead(
    textareaRef,
    rootRef,
    sessionId ?? (autoFocus === true ? pageSession : null),
    (typed) => {
      if (typed === textRef.current) return;
      setText(typed);
      onTextChange?.(typed);
      setCaret(typed.length);
    },
    draftRef,
  );
  // Shell-style ↑/↓ history recall state (null = not navigating); ended by the text-mismatch effect below.
  const historyNavRef = useRef<HistoryStep["nav"]>(null);
  const running = status === "running";
  const compacting = status === "compacting";
  // The draft's "anything sendable at all" rule, shared by canSend / canFollowUp / the
  // steer-mode queue fallback and (negated) by the Stop face of the action button.
  const draftHasContent =
    text.trim().length > 0 ||
    images.length > 0 ||
    clips.length > 0 ||
    attachments.length > 0 ||
    references.length > 0 ||
    target !== null ||
    pendingModel !== null ||
    selectedSkills.length > 0;
  // Goal mode (engaged via the "+" menu or /goal): the text body becomes the objective. It is
  // exclusive with a staged /agent or /model switch (engaging either clears the other). Attached
  // images and selected skills ride the round-1 message exactly as in a normal send: the images
  // as image input (saved to the scratchpad and named by path lines, which is all a model
  // without vision gets), the skills as a [use_skills] block. Later rounds restate the objective text alone.
  const [goalOn, setGoalOn] = useState(() => savedComposer?.goalOn ?? initialGoal !== undefined);
  const [goalBudgetText, setGoalBudgetText] = useState(
    () =>
      savedComposer?.goalBudgetText ?? (typeof initialGoal === "object" ? initialGoal.budget : ""),
  );
  useEffect(() => {
    onGoalChange?.(!goalOn ? undefined : goalBudgetText === "" ? true : { budget: goalBudgetText });
  }, [onGoalChange, goalOn, goalBudgetText]);
  const [goalBudgetOpen, setGoalBudgetOpen] = useState(false);
  const [goalBudgetDraft, setGoalBudgetDraft] = useState("");
  const [goalBudgetShowError, setGoalBudgetShowError] = useState(false);
  const goalBudgetInputRef = useRef<HTMLInputElement>(null);
  const goalBudgetRefocusFrameRef = useRef<number | null>(null);
  /** The committed budget is always valid: the popover keeps invalid edits in its local draft. */
  const goalBudget = goalOn ? parseBudgetInput(goalBudgetText) : null;
  const goalBudgetDraftValue = parseBudgetInput(goalBudgetDraft);
  const goalBudgetDraftInvalid = goalBudgetDraftValue === null;

  const cancelGoalBudgetRefocus = useCallback(() => {
    if (goalBudgetRefocusFrameRef.current !== null) {
      cancelAnimationFrame(goalBudgetRefocusFrameRef.current);
      goalBudgetRefocusFrameRef.current = null;
    }
  }, []);
  const goalBudgetSummary =
    goalBudget !== null && goalBudget !== UNLIMITED_BUDGET
      ? S.chat.goalBudgetValue(humanizeTokens(goalBudget))
      : S.chat.goalBudgetUnlimited;
  /**
   * What the budget's button reads during a press that began with its field open. The press saves
   * the field as it goes down: a new text at once would move the x, and the other chips after it,
   * from under the pointer before the button is up.
   */
  const [heldBudgetSummary, setHeldBudgetSummary] = useState<string | null>(null);
  useEffect(() => {
    if (!goalBudgetOpen) return undefined;
    const hold = ({ pointerType }: PointerEvent) => {
      setHeldBudgetSummary(goalBudgetSummary);
      const press = new AbortController();
      const release = () => {
        press.abort();
        // The click follows the release at once, and a finger's a moment later.
        window.setTimeout(() => setHeldBudgetSummary(null), pointerType === "touch" ? 350 : 0);
      };
      const once = { capture: true, signal: press.signal };
      window.addEventListener("pointerup", release, once);
      window.addEventListener("pointercancel", release, once);
    };
    window.addEventListener("pointerdown", hold, true);
    return () => window.removeEventListener("pointerdown", hold, true);
  }, [goalBudgetOpen, goalBudgetSummary]);
  const goalGate = useGoalPluginGate(goalPlugin, goalOn);
  /** The switches on, as their chips show them; none while a goal is engaged, which takes none. */
  const switchesOn =
    switches === undefined || goalOn
      ? []
      : switches.modes.filter((mode) => switches.on.includes(mode.name));
  const flipSwitch = (name: string) => {
    if (switches) switches.onChange(toggled(switches.on, name));
  };
  /** The switches as of the latest render, for an install that answers after it. */
  const latestSwitches = useRef(switches);
  latestSwitches.current = switches;
  /**
   * A mode the Agent lacks, picked from its offer: installed on the Agent, then switched on, as
   * picking an installed one would. A refused install says why in a toast and turns nothing on.
   */
  const installSwitch = (name: string) => {
    void switches?.install?.(name).then((installed) => {
      const now = latestSwitches.current;
      if (installed && now && !now.on.includes(name)) now.onChange([...now.on, name]);
    });
  };
  /**
   * Where a send with a staged chip would go — and, for a `/model` fork, whether it may go at
   * all right now (see stagedSendRoute): a fork branches a NEW session off this session's
   * Trace, so it waits for the session to be idle. Both the eligibility below and the send path
   * read this one value, so the button and what the button does can't disagree.
   */
  const stagedRoute = stagedSendRoute({
    handoffTarget: target !== null,
    pendingModel: pendingModel !== null,
    canSwitchModel: onSwitchModel !== undefined,
    sessionBusy: running || compacting,
  });
  // Sending is also allowed with no text at all: attachments (images or files), a staged switch
  // chip (/agent or /model) and selected skills each carry a message on their own — a handoff's
  // first message may be just a [handoff_from] source block, and the empty-text fallbacks fill in
  // the rest (S.chat.skillsAutoMessage with skills selected, S.chat.modelSwitchAutoMessage for a
  // staged model switch — see sendNormal). Goal mode instead requires a text objective and a
  // parseable budget — and an open editor showing an invalid draft disables Send outright:
  // combined with the editor refusing to close over an invalid draft (below), no click sequence
  // can fire a goal with a stale committed budget.
  // Images may come along with a goal objective (they ride its round-1 message), but they don't
  // substitute for the text; file attachments cannot — the server refuses them on a goal. Nor
  // does a goal go out while its Agent lacks the goal plugin (the notice above says so).
  const canSend =
    !running &&
    !compacting &&
    !leaving &&
    (!onChangeModel || modelsPending || models?.some((m) => sameModelRef(m, modelRef))) &&
    (goalOn
      ? text.trim().length > 0 &&
        attachments.length === 0 &&
        goalBudget !== null &&
        !(goalBudgetOpen && goalBudgetDraftInvalid) &&
        !goalGate.holdsSend
      : draftHasContent);

  /**
   * Validate and commit the draft. Invalid drafts stay open until fixed or cancelled with Escape:
   * explicit save refocuses synchronously, while outside dismiss uses one animation frame so focus
   * returns after pointerdown. Valid outside dismiss leaves focus on the clicked target.
   */
  const commitGoalBudget = useCallback(
    (explicitSave: boolean) => {
      cancelGoalBudgetRefocus();
      if (parseBudgetInput(goalBudgetDraft) === null) {
        setGoalBudgetShowError(true);
        if (explicitSave) {
          goalBudgetInputRef.current?.focus();
        } else {
          goalBudgetRefocusFrameRef.current = requestAnimationFrame(() => {
            goalBudgetRefocusFrameRef.current = null;
            const input = goalBudgetInputRef.current;
            if (input?.isConnected) input.focus();
          });
        }
        return;
      }
      setGoalBudgetText(goalBudgetDraft.trim());
      setGoalBudgetShowError(false);
      setGoalBudgetOpen(false);
      if (explicitSave) textareaRef.current?.focus();
    },
    [goalBudgetDraft, cancelGoalBudgetRefocus],
  );

  const setGoalBudgetEditorOpen = useCallback(
    (open: boolean) => {
      if (open) {
        cancelGoalBudgetRefocus();
        setGoalBudgetDraft(goalBudgetText);
        setGoalBudgetShowError(false);
        setGoalBudgetOpen(true);
        return;
      }
      commitGoalBudget(false);
    },
    [goalBudgetText, cancelGoalBudgetRefocus, commitGoalBudget],
  );

  /** Close without committing, keeping the last committed budget. */
  const dropGoalBudgetDraft = useCallback(() => {
    cancelGoalBudgetRefocus();
    setGoalBudgetShowError(false);
    setGoalBudgetOpen(false);
  }, [cancelGoalBudgetRefocus]);

  /**
   * The limit that a press beside the emptied field took away, until the person's next press or
   * key: if that same press leaves the page, the limit stands again. Not once that press sent the
   * goal or ended goal mode.
   */
  const goalBudgetEmptiedRef = useRef<string | null>(null);
  useCloseWithPage(
    () => goalBudgetEmptiedRef.current !== null,
    () => {
      const budget = goalBudgetEmptiedRef.current ?? "";
      goalBudgetEmptiedRef.current = null;
      setGoalBudgetText(budget);
      // The page can be gone before it renders this.
      onGoalChange?.({ budget });
    },
  );
  const rememberEmptiedGoalBudget = () => {
    if (goalBudgetDraft.trim() !== "" || goalBudgetText === "") return;
    goalBudgetEmptiedRef.current = goalBudgetText;
    const forget = () => {
      goalBudgetEmptiedRef.current = null;
      window.removeEventListener("pointerdown", forget, true);
      window.removeEventListener("keydown", forget, true);
    };
    window.addEventListener("pointerdown", forget, true);
    window.addEventListener("keydown", forget, true);
  };

  /** Commit only valid input; Enter and the check button share this path. */
  const saveGoalBudget = useCallback(() => {
    commitGoalBudget(true);
  }, [commitGoalBudget]);

  /**
   * Engage/exit goal mode; engaging clears any staged switch chip and every file attachment
   * (genuinely exclusive: a handoff or a model switch opens another session, and the server
   * refuses file attachments on a goal). Attached images and selected skills stay — they ride
   * the round-1 message, like a normal send.
   */
  const toggleGoal = useCallback(
    (on: boolean) => {
      goalBudgetEmptiedRef.current = null;
      setGoalOn(on);
      setGoalBudgetOpen(false);
      setGoalBudgetDraft("");
      if (on) {
        setGoalBudgetText("");
        setTarget(null);
        onHandoffTargetChange?.(null);
        setPendingModel(null);
        onPendingModelChange?.(null);
        // Images ride a goal's round-1 message, file attachments do not — the server refuses
        // those, so clear them or canSend would stay silently false with the objective looking
        // ready.
        tray.removeFiles();
      }
    },
    [onHandoffTargetChange, onPendingModelChange, tray],
  );

  // Mid-run steering: while running, Enter/send queues the text **and the attached images
  // and files** for the running agent (delivered between turns as a [user_steering] user
  // message followed by its images; files ride the text as [attached file: <path>] lines) —
  // so an image or a file with no caption is a complete steering message on its own (#140).
  // Selected skills stay in the draft for a later normal send: a [use_skills] block is
  // task-level setup, not something to hand a turn already under way. A staged /agent or
  // /model chip also blocks steering: the text belongs to the conversation that switch is
  // about to open, not to the agent running here.
  // `!goalOn`: with the goal chip engaged the text is an OBJECTIVE — steering it into a run
  // that happens to be active (e.g. a schedule fired) would silently repurpose it.
  //
  // Mid-run send mode (owner directive): the user chooses between "steer" (delivered mid-run
  // as a [user_steering] input) and "follow-up" (held server-side and auto-sent as an ordinary
  // next task once this run finishes). Set from the "+" menu's settings row — available in
  // draft state and active sessions alike — and **remembered** across sessions, reloads and
  // browsers (a preference of the account, see steer-mode.ts).
  const [steerMode, setSteerModeState] = useState<SteerMode>(() => readSteerMode());
  const setSteerMode = (mode: SteerMode): void => {
    setSteerModeState(mode);
    writeSteerMode(mode);
  };
  // "Upload original images" (upload-original.ts): how the images picked from now on are sent,
  // a preference of the account switched in the same settings rows.
  const [uploadOriginal, setUploadOriginal] = useUploadOriginal();
  const followUpMode = steerMode === "followup" && onQueueFollowUp !== undefined;
  const interruptMode = steerMode === "interrupt" && onInterruptSend !== undefined;
  // Which of the two channels this draft can use, or Stop when neither will take it — the whole
  // decision lives in midRunAction so it can be reasoned about and tested on its own, and so
  // that Stop stays the fallthrough rather than a case somebody has to remember to widen. Only
  // meaningful while running: an idle Session is always Send (gated by canSend above) and a
  // compacting one is always Stop (see isStopAction).
  const midRun = midRunAction({
    sending: leaving,
    goalOn,
    canSteerChannel: onSteer !== undefined,
    canQueueChannel: onQueueFollowUp !== undefined,
    canInterruptChannel: onInterruptSend !== undefined,
    followUpMode,
    interruptMode,
    stagedRoute,
    hasHandoffTarget: target !== null,
    hasPendingModel: pendingModel !== null,
    hasText: text.trim().length > 0 || steeringSkills.some((name) => selectedSkills.includes(name)),
    hasImages: images.length > 0,
    hasFiles: attachments.length > 0 || clips.length > 0,
    hasContent: draftHasContent,
  });
  const steerAction = running && midRun === "steer";
  const queueAction = running && midRun === "queue";
  const interruptAction = running && midRun === "interrupt";
  const canMidRunSend = steerAction || queueAction || interruptAction;
  const midRunSendLabel =
    midRun === "queue"
      ? S.chat.followUpSend
      : midRun === "interrupt"
        ? S.chat.interruptSend
        : S.chat.steerSend;
  const stopAction = isStopAction(status, midRun);
  // Display-only model badge text (see the badge below): the catalog's display name when the
  // model is known, the raw id otherwise.
  const modelRow = models?.find((x) => sameModelRef(x, modelRef));
  const projectId = useProjectIfAny()?.currentProject?.projectId ?? null;
  const lockedModelLabel = modelRow ? modelLabel(modelRow) : (modelRef?.modelId ?? "…");
  // Read from the module set at every render, so a dismissal survives a trip away and back and
  // never suppresses another Session's or model's notice; a dismissal bumps the counter to render.
  const [, setDismissals] = useState(0);
  const raised = composerNotice({
    sessionId,
    model: modelRef,
    refusalHandoff,
    contextWindow,
    compactionLimit,
    dismissed: dismissedNotices,
  });
  // The notice about the model's window stands there when the conversation is shown, or follows a
  // change made on screen. When its facts are first learned behind the conversation's first frame,
  // opening it would push the text the reader has begun: it waits for the next visit or message.
  const windowKnown = contextWindow !== undefined && compactionLimit !== undefined;
  const windowKnownRef = useRef(windowKnown);
  windowKnownRef.current = windowKnown;
  const [learnedLate, setLearnedLate] = useState(false);
  useLayoutEffect(() => {
    // Runs each time the conversation comes on screen, its page kept alive or not.
    setLearnedLate(!windowKnownRef.current);
    return () => setLearnedLate(false);
  }, []);
  const [wasRunning, setWasRunning] = useState(running);
  if (running !== wasRunning) {
    setWasRunning(running);
    if (running) setLearnedLate(false);
  }
  const attention = raised?.kind === "window" && learnedLate ? null : raised;
  // The Agent the threshold confirmation is about to name. Its display name where it has one,
  // else the id, which is the same fallback the `/agent` picker draws rows with.
  const currentAgent = agents.find((a) => a.agentId === currentAgentId);
  const currentAgentName = currentAgent?.name || (currentAgentId ?? "");

  // The subagent panel's queued hint: shown after a successful steer until the message shows
  // up in the child's stream (steeringDeliveredCount increases past the baseline captured at
  // queue time) or the run stops being observable (task no longer running). The main
  // conversation lists the message itself in its queued tray instead.
  const [steerPending, setSteerPending] = useState(false);
  const steerBaseline = useRef(0);
  useEffect(() => {
    if (!steerPending) return;
    if (!running || (steeringDeliveredCount ?? 0) > steerBaseline.current) {
      setSteerPending(false);
    }
  }, [steerPending, running, steeringDeliveredCount]);

  // Recall a queued message back into the draft (#287): the server withdraws the entry and
  // returns its original content. One recall at a time; the id doubles as the busy flag so
  // every recall button disables while one is in flight.
  const [recallingId, setRecallingId] = useState<string | null>(null);
  /** Restores recalled content into the draft: its text goes in FRONT of whatever is currently typed (it was composed first) but below the words `above` that were sent before it, attachments likewise; caret parked at the end, applyHistory-style. */
  const applyRecalled = (r: RecalledMessageResponse, above?: string): string => {
    // The recall round-trip may have taken keystrokes: read the live value off the controlled
    // textarea rather than this closure's render-time `text`, or anything typed while the
    // DELETE was in flight would be overwritten by the merge.
    const { text: merged, dropGoal } = mergeRecalledDraft({
      recalledText: r.text,
      currentText: textareaRef.current?.value ?? text,
      above,
      recalledFiles: r.files.length,
      goalOn,
    });
    setText(merged);
    onTextChange?.(merged);
    setCaret(merged.length);
    // A goal draft cannot carry the restored files — release the staged chip rather than
    // strand them behind a dead Send (why: see mergeRecalledDraft).
    if (r.files.length > 0 && dropGoal) toggleGoal(false);
    tray.restore(r);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    });
    return merged;
  };
  const recallQueued = async (
    id: string,
    recall: (id: string) => Promise<RecalledMessageResponse | null>,
  ) => {
    // `busy` too: a send in flight is about to clear the draft, which would wipe the
    // restored content if the recall slid in between. Both conditions also disable the
    // buttons, so this guard is only the race backstop — the refusal is never silent.
    if (recallingId !== null || leaving) return;
    setRecallingId(id);
    try {
      const r = await recall(id);
      if (r && (textareaRef.current !== null || !persistUi)) applyRecalled(r);
      else if (r) keepRecalled(r, persistUi!);
    } finally {
      setRecallingId(null);
    }
  };

  /**
   * A recalled message whose conversation was left before it came: for the box that shows it by
   * now, or the next one to. The server no longer has it, so the stored draft does until then.
   */
  const keepRecalled = (
    r: RecalledMessageResponse,
    { scopeKey, sessionId }: SessionUiContextValue,
  ) => {
    const snap = ensureSessionUiSnapshot(scopeKey, resolveHealedSessionUiId(scopeKey, sessionId));
    if (!snap) return;
    const { recalled, composer } = snap;
    const { text } = mergeRecalledDraft({
      recalledText: r.text,
      currentText: recalled?.text ?? composer.text ?? "",
      recalledFiles: r.files.length,
      goalOn: false,
    });
    const first = recalled?.message;
    snap.recalled = {
      message: {
        ...r,
        text: [r.text, first?.text].filter(Boolean).join("\n"),
        images: [...r.images, ...(first?.images ?? [])],
        audio: [...(r.audio ?? []), ...(first?.audio ?? [])],
        files: [...r.files, ...(first?.files ?? [])],
      },
      text,
    };
    if (snap.takeRecalled) snap.takeRecalled();
    else onTextChange?.(text);
  };
  const applyRecalledRef = useRef(applyRecalled);
  applyRecalledRef.current = applyRecalled;
  useLayoutEffect(() => {
    // One that is leaving goes first: what is put in front of it would stay with it.
    if (persistUi === null || leaving) return undefined;
    const snap = ensureSessionUiSnapshot(persistUi.scopeKey, persistUi.sessionId);
    if (!snap) return undefined;
    const take = () => {
      const { recalled } = snap;
      if (!recalled) return;
      snap.recalled = undefined;
      // A box that began with the stored draft has its words already.
      const { message, text } = recalled;
      const there = textareaRef.current?.value === text;
      applyRecalledRef.current(there ? { ...message, text: "" } : message);
    };
    snap.takeRecalled = take;
    take();
    return () => {
      if (snap.takeRecalled === take) snap.takeRecalled = undefined;
    };
  }, [persistUi, leaving]);

  /**
   * A sent message put back for editing (ComposerControl.restoreMessage): the recall's own
   * merge, plus its Skills. Read through a ref so the handle stays stable while the merge reads
   * this render's draft and selection.
   */
  const restoreRef = useRef<(message: RestoredMessage) => boolean>(() => false);
  restoreRef.current = (message) => {
    if (leaving) return false;
    applyRecalled(message);
    const next = mergeRestoredSkills({
      selected: selectedSkills,
      restored: message.skills,
      installed: skills.map((s) => s.name),
    });
    if (next.length !== selectedSkills.length) {
      setSelectedSkills(next);
      onSkillsChange?.(next, steeringSkills);
    }
    return true;
  };
  const restoreMessage = useCallback((message: RestoredMessage) => restoreRef.current(message), []);

  /**
   * The Interrupt on a queued follow-up's line or a queued steer's row: the server stops the run
   * and sends that message as soon as the run settles. Shares the recall's one-at-a-time flag,
   * since both act on the same queue.
   */
  const interruptQueued = async (id: string, interrupt: (id: string) => Promise<boolean>) => {
    if (recallingId !== null || leaving) return;
    setRecallingId(id);
    try {
      await interrupt(id);
    } finally {
      setRecallingId(null);
    }
  };

  /**
   * A message no run delivered returns to the draft on its own. Interrupting while a tool is
   * still running is the ordinary way to produce one: core drops its queue as the run exits, so
   * without this the message — and the text the user had already typed into it — would simply
   * disappear. A server that stopped hands back everything it had queued the same way.
   *
   * The merge into the draft, the attachment restore and the one-at-a-time guard are those of a
   * queued row's Recall. The message stays on the server until this browser has all of it
   * (use-returned-messages.ts): a page that goes away meanwhile leaves it to the next one.
   * Ids are marked BEFORE the request, not after: one that another tab takes first is refused,
   * and a retry on the next render would spin. One that did not get through is asked for again with
   * the next list the server sends, or in some seconds and then every minute; the older ones do not
   * wait for it, and it finds its place below them. They do wait while another page is taking it
   * (nextReturned).
   */
  const asked = useRef({
    of: returnedSteering,
    ids: new Set<string>(),
    awaited: new Set<string>(),
  });
  /** Of these, the ones this box has been given, and the ones the server is done with. */
  const givenIds = useRef(new Set<string>());
  const doneIds = useRef(new Set<string>());
  /** All that were offered here, oldest first, each with its words once the box has them. */
  const offered = useRef(new Map<string, string>());
  /** The words in the box of those that were sent before `id`. */
  const wordsBefore = (id: string) => {
    const ids = [...offered.current.keys()];
    const older = ids.slice(0, ids.indexOf(id)).map((one) => offered.current.get(one));
    return older.filter(Boolean).join("\n");
  };
  const [minutes, askAgain] = useReducer((n: number) => n + 1, 0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;
  const outside = useOutsideWords(outsideWords, textareaRef, { leaving, show: setText });
  const askLater = (id: string, ms = ASK_AGAIN_MS) =>
    window.setTimeout(() => {
      if (!mounted.current || doneIds.current.has(id)) return;
      asked.current.ids.delete(id);
      asked.current.awaited.delete(id);
      askAgain();
    }, ms);
  /** Another page is taking it, and will take the older ones. */
  const awaitIt = (id: string) => {
    asked.current.awaited.add(id);
    askLater(id);
  };
  const takeReturned = async (
    id: string,
    { read, whereIs, putInDraft, letGo }: ReturnedMessages,
  ) => {
    if (doneIds.current.has(id)) return;
    const done = () => {
      doneIds.current.add(id);
      asked.current.ids.add(id);
    };
    if (!givenIds.current.has(id) && whereIs(id) !== "sent") {
      const message = await read(id);
      if (message === null) return done();
      if (message === "taken") return awaitIt(id);
      if (message === "soon") return void askLater(id, ASK_SOON_MS);
      if (message === "later") return void askLater(id);
      await filesSettled();
      if (!mounted.current) return;
      if (leavingRef.current) {
        // A message is on its way out of the box: this one is asked for again when that has ended.
        asked.current.ids.delete(id);
        return;
      }
      const missing = notInTray(message, tray.getSnapshot());
      if (whereIs(id) === null)
        putInDraft(id, applyRecalled({ ...message, ...missing }, wordsBefore(id)));
      // Read before, and the page went before the server heard so: its words came back with the draft,
      // and its files did unless they were still being written.
      else tray.restore(missing);
      offered.current.set(id, message.text);
      givenIds.current.add(id);
    }
    setRecallingId(null);
    await filesSettled();
    if (await letGo(id)) done();
    else askLater(id);
  };
  const takeReturnedRef = useRef(takeReturned);
  takeReturnedRef.current = takeReturned;
  useEffect(() => {
    if (!returned || leaving || recallingId !== null) return;
    for (const { id } of returnedSteering ?? [])
      if (!offered.current.has(id)) offered.current.set(id, "");
    if (asked.current.of !== returnedSteering)
      asked.current = {
        of: returnedSteering,
        ids: new Set(doneIds.current),
        awaited: new Set<string>(),
      };
    const next = nextReturned(returnedSteering, asked.current.ids, asked.current.awaited);
    if (!next) return;
    asked.current.ids.add(next.id);
    setRecallingId(next.id);
    void returned
      .alone(next.id, () => takeReturnedRef.current(next.id, returned))
      .then((ours) => ours || awaitIt(next.id))
      .finally(() => setRecallingId((id) => (id === next.id ? null : id)));
  }, [returnedSteering, returned, leaving, recallingId, minutes]);

  /** Toggle a skill on/off (shared by dropdown option clicks and the slash skill command); the change callback lets the parent write it into the draft. */
  const toggleSkill = useCallback(
    (name: string) => {
      const next = toggleSkillName(selectedSkills, name);
      setSelectedSkills(next);
      const steering = next.filter(
        (skill) => steeringSkills.includes(skill) || (running && skill === name),
      );
      setSteeringSkills(steering);
      onSkillsChange?.(next, steering);
    },
    [selectedSkills, steeringSkills, running, onSkillsChange],
  );

  /** The text the last fill put in the box, so a fill over it untouched does not ask (fillPrompt). */
  const lastFillRef = useRef<string | null>(null);
  /**
   * Fill from a surface that composed a prompt, without sending (see ComposerControl): the
   * prompt REPLACES the text body — any draft is cleared first — and the pinned installed
   * skills replace the selection, so switching examples cannot retain another task's skills.
   */
  const applyFill = useCallback(
    (prompt: string, pinnedSkills: readonly string[]) => {
      const fill = buildExampleFill({
        prompt,
        exampleSkills: pinnedSkills,
        installedSkills: skills.map((s) => s.name),
      });
      setText(fill.text);
      onTextChange?.(fill.text);
      lastFillRef.current = fill.text;
      setCaret(0);
      if (
        steeringSkills.length > 0 ||
        fill.skills.length !== selectedSkills.length ||
        fill.skills.some((name, i) => name !== selectedSkills[i])
      ) {
        setSteeringSkills([]);
        setSelectedSkills(fill.skills);
        onSkillsChange?.(fill.skills);
      }
      // After the commit: the textarea is controlled, so the value and its new height only
      // exist once React has rendered them (same rAF convention as applyRecalled/applyHistory).
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        // The prompt owns the box, so its first line is the top of it — a long prompt showing
        // only its last line reads as broken.
        el.setSelectionRange(0, 0);
        el.scrollTop = 0;
      });
    },
    [skills, selectedSkills, steeringSkills, onTextChange, onSkillsChange],
  );
  /**
   * Every fill passes here, whichever surface sent it (an example task, a saved shortcut, a
   * schedule's prompt, a reply's choice or form): replacing text the user typed asks first. A
   * fill over an empty box, over the same prompt, or over what an earlier fill put there
   * untouched (browsing the examples, or a pick before the choice's "Other…") goes straight in.
   * An empty fill is a clear, and its confirmation says so.
   */
  const [pendingFill, setPendingFill] = useState<{
    prompt: string;
    pinnedSkills: readonly string[];
  } | null>(null);
  const clearingFill = pendingFill?.prompt === "";
  const fillPrompt = useCallback(
    (prompt: string, pinnedSkills: readonly string[]) => {
      const typed = textRef.current;
      if (typed.trim() !== "" && typed !== prompt && typed !== lastFillRef.current) {
        setPendingFill({ prompt, pinnedSkills });
      } else applyFill(prompt, pinnedSkills);
    },
    [applyFill],
  );
  const addReference = useCallback((reference: ComposerReference) => {
    setReferences((prev) => [...prev, reference]);
    // The chip is above the text body, so the caret stays where it was; focus follows the
    // gesture back to the composer, which is where the sentence about it gets typed.
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);
  const focusBody = useCallback(() => textareaRef.current?.focus(), []);
  const handOver = useCallback((): HandedOver => {
    const given = {
      text: textRef.current,
      references,
      skills: selectedSkills,
      tray: tray.isEmpty && !recordsRef.current() ? null : tray,
    };
    if (given.tray !== null) {
      trayGivenAway.current = given.tray;
      setTray(new AttachmentTray());
    }
    setSelectedSkills([]);
    onSkillsChange?.([], []);
    setReferences([]);
    // The mirror too: the box may go in the very commit that empties it.
    composerUiMirrorRef.current.text = "";
    composerUiMirrorRef.current.references = [];
    setText("");
    onTextChange?.("");
    return given;
  }, [selectedSkills, references, tray, onTextChange, onSkillsChange]);
  // Set each render, below: it reads the box and what is staged as they are when it is called.
  const sentRef = useRef<Pick<ComposerControl, "sentBefore" | "clearSent">>(null!);
  /**
   * After a press on a button of the box that takes itself away (a cross, Retry) or turns itself
   * off (Stop): the keyboard goes on in the text. A tap leaves the on-screen keyboard down.
   */
  const backToText = useCallback(() => {
    if (!window.matchMedia?.(COARSE_POINTER_QUERY).matches) focusBody();
  }, [focusBody]);
  useImperativeHandle(
    controlRef,
    () => ({
      fillPrompt,
      addReference,
      focus: focusBody,
      restoreMessage,
      handOver,
      sentBefore: (mark) => sentRef.current.sentBefore(mark),
      clearSent: (sent) => sentRef.current.clearSent(sent),
    }),
    [fillPrompt, addReference, focusBody, restoreMessage, handOver],
  );

  /** The slash token currently under the caret (kept in a ref so command run() closures always remove the live token). */
  const slashMatchRef = useRef<ReturnType<typeof matchSlash>>(null);
  const commands = useMemo<SlashCommand[]>(() => {
    /** Removes just the slash token after a command runs (the rest of the text stays; the height re-measures itself off the new value, see the autoGrow layout effect). */
    const clearInput = () => {
      const match = slashMatchRef.current;
      const next = match ? removeSlashToken(textRef.current, match) : "";
      setText(next);
      onTextChange?.(next);
    };
    /** A command whose list is not there: it keeps its text and waits for the list. */
    const waitFor = (cmd: string, { state, again }: ListRead) => ({
      list: state,
      run: () => {
        if (state === "failed") again();
        setAwaited(cmd);
      },
    });
    const items: SlashCommand[] = [
      ...(!running && onCompact
        ? [
            {
              cmd: "/compact",
              desc: S.chat.compact,
              run: () => {
                clearInput();
                void onCompact();
              },
            },
          ]
        : []),
      // Goal mode is offered wherever a main conversation is composed, the draft included (its
      // first send starts the goal): only the subagent variant offers no way in.
      ...(!running && variant !== "subagent"
        ? [
            {
              cmd: "/goal",
              desc: S.chat.goalModeDesc,
              run: () => {
                clearInput();
                toggleGoal(!goalOn);
              },
            },
          ]
        : []),
      // Model switch (active idle session only — the parent passes onSwitchModel just there;
      // draft state has its own model picker). Running the command consumes the /model token (like
      // /compact) and opens the picker; the rest of the draft stays. Without the model list it
      // waits: the picker would open empty, and a command left out until then would go to the
      // model as a message. Not offered where the read brought none.
      ...(!running && onSwitchModel && (models?.length || modelsRead)
        ? [
            {
              cmd: "/model",
              desc: S.chat.switchModel,
              ...(models?.length
                ? {
                    run: () => {
                      clearInput();
                      setModelSwitchOpen(true);
                    },
                  }
                : waitFor("/model", modelsRead!)),
            },
          ]
        : []),
      // Agent handoff: same shape as /model — the command consumes its token and opens the
      // agent picker, whose pick is staged as a chip and only acted on at send time. Gated the
      // same way too: the parent passes onHandoff for an active Session only, because a draft
      // has nothing to hand over (and already picks its Agent in the draft page's own
      // selector).
      ...(!running && onHandoff && (agents.length > 0 || agentsRead)
        ? [
            {
              cmd: "/agent",
              desc: S.chat.switchAgent,
              ...(agents.length > 0
                ? {
                    run: () => {
                      clearInput();
                      setAgentSwitchOpen(true);
                    },
                  }
                : waitFor("/agent", agentsRead!)),
            },
          ]
        : []),
      // Each installed skill gets its own entry: `/<skill_name>` toggles that skill's selection (without sending), description follows the UI language.
      ...skillSlashItems(skills, locale).map((s) => ({
        cmd: s.cmd,
        desc: s.desc,
        run: () => {
          clearInput();
          toggleSkill(s.name);
        },
      })),
    ];
    if (!running && !goalOn && switches && variant !== "subagent") {
      // An installed mode cannot take over a built-in command or an Agent's skill.
      const taken = new Set([
        "/compact",
        "/goal",
        "/model",
        "/agent",
        ...items.map((item) => item.cmd),
      ]);
      for (const mode of switches.modes) {
        if (!mode.composerCommand) continue;
        const cmd = "/" + mode.composerCommand;
        if (taken.has(cmd)) continue;
        taken.add(cmd);
        items.push({
          cmd,
          desc: mode.description || mode.title,
          modeName: mode.name,
          run: () => {
            clearInput();
            switches.onChange(toggled(switches.on, mode.name));
          },
        });
      }
    }
    return items;
  }, [
    running,
    switches,
    variant,
    onCompact,
    onSwitchModel,
    onHandoff,
    models,
    modelsRead,
    agents,
    agentsRead,
    onTextChange,
    skills,
    locale,
    toggleSkill,
    toggleGoal,
    goalOn,
  ]);
  // Positional matching: a slash opens the menu from any caret position; running a command
  // removes just the token, leaving the rest of the text intact. Doesn't reopen after Escape
  // until the caret sits on a different token; suppressed while a switch picker is open (the
  // picker took over the interaction, and its own search box owns the keyboard).
  const slashTok =
    (!running || onSteer !== undefined) &&
    !busy &&
    !compacting &&
    !modelSwitchOpen &&
    !agentSwitchOpen
      ? matchSlash(text, caret)
      : null;
  slashMatchRef.current = slashTok;
  const slashMatches =
    slashTok && slashTok.start !== slashDismissed
      ? commands.filter((c) => c.cmd.startsWith(`/${slashTok.query}`))
      : [];
  const slashOpen = slashMatches.length > 0;
  const activeSlash = slashMatches[Math.min(slashIndex, slashMatches.length - 1)];
  // A command that was run too early runs once its list is there. The wait ends when the read
  // fails, and when writing on or Escape takes the command out of the menu.
  const waiting = awaited === null ? undefined : slashMatches.find((c) => c.cmd === awaited);
  useEffect(() => {
    if (awaited === null || waiting?.list === "loading") return;
    setAwaited(null);
    if (waiting?.list === undefined) waiting?.run();
  }, [awaited, waiting]);

  /** Stage a model as the /model chip (null = drop it), keeping the draft cache in step. */
  const stageModel = (m: ModelInfo | null) => {
    setPendingModel(m);
    onPendingModelChange?.(m ? { provider: m.provider, modelId: m.modelId } : null);
  };

  /**
   * /model pick: **stages** the model as a chip instead of switching on the spot — the user
   * keeps typing and Enter/Send performs the fork (see sendNormal), so the message that opens
   * the new session is the one they meant to write. Picking the CURRENT model **clears** the
   * staging: forking a session onto the model it already runs is nothing but a lost
   * conversation, so that pick can only mean "never mind, stay here" — leaving an earlier pick
   * armed would fork onto it on the next Enter, the opposite of what was just asked for.
   * Exclusive with a staged handoff target and with goal mode (the latest pick wins).
   */
  const pickSwitchModel = (m: ModelInfo) => {
    setModelSwitchOpen(false);
    textareaRef.current?.focus();
    if (sameModelRef(m, modelRef)) {
      stageModel(null);
      return;
    }
    stageModel(m);
    setTarget(null);
    onHandoffTargetChange?.(null);
    setGoalOn(false);
  };

  /**
   * /agent pick: stages the target agent as the handoff chip — nothing is sent yet, and the
   * draft text is left alone (Enter/Send hands it to the new chat; an empty body still opens
   * one, carrying just the [handoff_from] block). Exclusive with a staged model switch and with
   * goal mode, exactly like the model pick above; the target is cached in the draft so the chip
   * survives a reload.
   */
  const pickHandoffTarget = (agent: AgentSummary) => {
    setAgentSwitchOpen(false);
    setTarget(agent);
    onHandoffTargetChange?.(agent.agentId);
    stageModel(null);
    setGoalOn(false);
    textareaRef.current?.focus();
  };

  /** Drop whichever switch chip is staged (the chips' x buttons, and Backspace at the start of the text). */
  const clearSwitchTarget = () => {
    if (target !== null) {
      setTarget(null);
      onHandoffTargetChange?.(null);
    }
    stageModel(null);
  };

  // History navigation ends the moment the composer text no longer matches the recalled
  // entry — one rule covering user edits, slash-command rewrites and the post-send clear
  // alike (applyHistory updates the text and `recalled` in the same commit, so stepping
  // itself never trips this).
  useEffect(() => {
    const nav = historyNavRef.current;
    if (nav && text !== nav.recalled) historyNavRef.current = null;
  }, [text]);

  // Cursor placement on mount: restore saved selection range across session unmount, or move the
  // cursor to the end of a restored draft (by default the browser places the cursor at the start
  // when focusing a textarea that already has content), so typing continues naturally. Once: a page
  // that was only hidden runs its effects again when it comes back, and its text kept its caret.
  const initialSelectionRef = useRef(savedComposer?.selection);
  const caretPlacedRef = useRef(false);
  useEffect(() => {
    const el = textareaRef.current;
    if (!el || caretPlacedRef.current) return;
    caretPlacedRef.current = true;
    const { length } = el.value;
    if (length === 0) return;
    const saved = initialSelectionRef.current;
    const end = Math.min(saved?.end ?? length, length);
    el.setSelectionRange(Math.min(saved?.start ?? length, length), end, saved?.direction);
    el.scrollTop = saved?.top ?? el.scrollHeight;
    setCaret(end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist live composer UI state (text, references, goal toggle & budget, selection) into the
  // in-memory session UI store on cleanup/unmount so evicting a background session loses nothing.
  const composerUiMirrorRef = useRef({ text, references, goalOn, goalBudgetText, selectedSkills });
  composerUiMirrorRef.current = { text, references, goalOn, goalBudgetText, selectedSkills };
  useLayoutEffect(() => {
    if (persistUi === null) return undefined;
    const { scopeKey, sessionId: sid } = persistUi;
    const mountGen = getSessionReleaseGen(sid);
    const mountedEl = textareaRef.current;
    return () => {
      // On session id heal, write to the healed target id rather than recreating an orphan under `sid`.
      const healed = isSessionUiHealed(scopeKey, sid);
      const targetId = healed ? resolveHealedSessionUiId(scopeKey, sid) : sid;
      if (!targetId) return;
      if (
        getSessionReleaseGen(sid) !== mountGen ||
        (healed && getSessionReleaseGen(targetId) !== mountReleaseGenRef.current.gen)
      ) {
        return;
      }
      const cur = composerUiMirrorRef.current;
      const el = textareaRef.current ?? mountedEl;
      const hasAny =
        cur.text !== "" || cur.references.length > 0 || cur.goalOn || cur.goalBudgetText !== "";
      if (!hasAny) {
        const existing = readSessionUiSnapshot(scopeKey, targetId);
        if (existing) {
          existing.composer.text = undefined;
          existing.composer.references = undefined;
          existing.composer.goalOn = undefined;
          existing.composer.goalBudgetText = undefined;
          existing.composer.selection = undefined;
        }
        return;
      }
      const snap = ensureSessionUiSnapshot(scopeKey, targetId);
      if (!snap) return;
      snap.composer.text = cur.text;
      snap.composer.references = cur.references.length > 0 ? [...cur.references] : undefined;
      snap.composer.goalOn = cur.goalOn || undefined;
      snap.composer.goalBudgetText = cur.goalBudgetText || undefined;
      if (el) {
        snap.composer.selection = {
          start: el.selectionStart ?? cur.text.length,
          end: el.selectionEnd ?? cur.text.length,
          direction: el.selectionDirection,
          top: el.scrollTop,
        };
      }
    };
  }, [persistUi]);

  // A picked Skill the list does not name is dropped only by an answer that landed after this box
  // opened. The list a box opens with is kept from an earlier conversation, and the Skill may be
  // newer: a pick must not vanish by it, so the box has it asked for again, once. In a draft that
  // moves to another Agent the picks were the last Agent's: only what the new one is known to have
  // stays, nothing while that is unknown.
  const [openedAt] = useState(() => Date.now());
  const skillsDoubted = useRef(false);
  /** The Agent whose Skills this box has offered. */
  const skillsOffered = useRef<string | null>(null);
  useEffect(() => {
    if (!skillsAnswer || skillsAnswer.agent === null) return;
    const { agent, at, doubt } = skillsAnswer;
    const moved = skillsOffered.current !== null && skillsOffered.current !== agent;
    if (moved || skills.length > 0) skillsOffered.current = agent;
    const next = selectedSkills.filter((n) => skills.some((s) => s.name === n));
    if (next.length === selectedSkills.length) return;
    if (!moved && (at === null || at <= openedAt)) {
      if (!skillsDoubted.current) doubt();
      skillsDoubted.current = true;
      return;
    }
    setSelectedSkills(next);
    const steering = steeringSkills.filter((name) => next.includes(name));
    setSteeringSkills(steering);
    onSkillsChange?.(next, steering);
  }, [skills, skillsAnswer, openedAt, selectedSkills, steeringSkills, onSkillsChange]);

  /**
   * The two chips are restored from the draft cache by two effects that fire whenever their own
   * list finishes loading — and `agents` and `models` are separate fetches, so either can land
   * first, possibly after the user has already staged something by hand. `staged` is what keeps
   * that from painting two chips at once (which sendNormal would silently resolve in favour of
   * the handoff): a restore only fills an EMPTY slot. When the user has staged a chip or turned
   * goal mode on in the meantime, that live intent is newer than the cached one and wins — the
   * restore is dropped, not merely deferred, exactly as one pick drops the other.
   *
   * Only one of the two can be cached at a time anyway (each pick clears the other's cache
   * entry), so in the ordinary case this changes nothing.
   */
  const staged = target !== null || pendingModel !== null || goalOn;

  // Restore the cached handoff target: resolved once by id when agents becomes ready for
  // the first time (discarded if stale); a chip the user manually removes afterward is not restored again.
  const handoffRestored = useRef(false);
  useEffect(() => {
    if (handoffRestored.current || !initialHandoffTargetId || agents.length === 0) return;
    handoffRestored.current = true;
    if (staged) return;
    const restored = agents.find((a) => a.agentId === initialHandoffTargetId);
    if (restored) setTarget(restored);
  }, [agents, initialHandoffTargetId, staged]);

  // Restore the cached /model switch target, mirroring the handoff restore above: resolved once
  // against the model list when it first becomes ready. Dropped when that model is no longer
  // configured, or when it is the model this session already runs on (the cache outlived a
  // fork), since staging either would leave a chip that can only lose the conversation.
  const pendingModelRestored = useRef(false);
  useEffect(() => {
    if (pendingModelRestored.current || !initialPendingModelRef || !models || models.length === 0) {
      return;
    }
    pendingModelRestored.current = true;
    if (staged || !onSwitchModel) return;
    const restored = models.find(
      (m) => m.chatEligible !== false && sameModelRef(m, initialPendingModelRef),
    );
    if (restored && !sameModelRef(restored, modelRef)) setPendingModel(restored);
  }, [models, initialPendingModelRef, modelRef, onSwitchModel, staged]);

  const lastSent = useRef<SentDraft | null>(null);
  // Whoever changes the words of a message on its way writes the next one: seen here, so that it
  // holds for every box, and from the moment of sending on. A key that changes nothing (Backspace
  // at the start) is no `input`; words pasted over the same words are.
  const editedAt = useRef<number | undefined>(undefined);
  useEffect(() => {
    const editor = editorRef.current;
    const onEdit = ({ type, target }: Event) => {
      const box = textareaRef.current;
      if (box === null || target !== box) return;
      if (type === "beforeinput") editedAt.current = box.selectionStart;
      else if (lastSent.current !== null) noteEdit(lastSent.current, box.value, editedAt.current);
    };
    editor?.addEventListener("beforeinput", onEdit);
    editor?.addEventListener("input", onEdit);
    return () => {
      editor?.removeEventListener("beforeinput", onEdit);
      editor?.removeEventListener("input", onEdit);
    };
  }, []);
  useLayoutEffect(() => {
    if (lastSent.current !== null) noteEdit(lastSent.current, text);
  }, [text]);
  /** What a message takes from the composer (sent-draft.ts), `quoted` included. */
  const sentDraft = (
    took: Pick<SentDraft, "text" | "skills" | "goal" | "sentAt" | "attachments">,
    quoted: readonly ComposerReference[],
  ): SentDraft => {
    let handedOver = false;
    const left: SentDraft["left"] = (kept) => {
      if (handedOver) return { text: "", references: [], skills: [] };
      const now = composerUiMirrorRef.current;
      const { text = "", references = [] } = kept ?? now;
      return {
        text: textAfterSend(text, took),
        references: references.filter((r) => !quoted.includes(r)),
        skills: now.selectedSkills.filter((name) => !took.skills.includes(name)),
      };
    };
    return {
      ...took,
      box: textareaRef.current,
      left,
      handOver: () => {
        const rest = left();
        handedOver = true;
        if (draftUploads?.tray === tray) return rest;
        tray.clearSent(took.attachments, machineId);
        trayGone.current = true;
        return { ...rest, tray };
      },
    };
  };
  /** What a message sent now takes, with these of the selected skills. */
  const takeDraft = (skills: readonly string[]): SentDraft =>
    (lastSent.current = sentDraft(
      {
        text,
        skills,
        ...(goalOn ? { goal: true } : {}),
        sentAt: new Date().toISOString(),
        attachments: tray.ids,
      },
      references,
    ));
  const sentBefore = (mark: SendingMark): SentDraft => {
    const { sentAt, text: gone, skills = [], attachments = [], goal } = mark;
    return sentDraft({ sentAt, text: gone, skills, attachments, ...(goal && { goal }) }, []);
  };
  /** An accepted message leaves the composer, whose stored copies follow; the rest stays. */
  const clearSent = (sent: Pick<SentDraft, "left" | "attachments">, consumedOn: string | null) => {
    const left = sent.left();
    setText(left.text);
    // Someone who types on in the expanded box keeps it.
    if (left.text === "") setExpanded(false);
    setReferences(left.references);
    setSelectedSkills(left.skills);
    // The page can be gone before this is drawn, and keeps what the mirror says.
    composerUiMirrorRef.current = {
      ...composerUiMirrorRef.current,
      text: left.text,
      references: left.references,
      selectedSkills: left.skills,
    };
    tray.clearSent(sent.attachments, consumedOn);
    // The host dropped its cached copy with the message: what stayed is written again, unless
    // the conversation is no longer the one on screen, whose cache is another's by now.
    if (left.text !== "" && textareaRef.current !== null) onTextChange?.(left.text);
    if (!persistUi) return;
    const { scopeKey, sessionId } = persistUi;
    // Off the page, the snapshot may be one that another page of the conversation left since.
    const kept = textareaRef.current ? undefined : readSessionUiSnapshot(scopeKey, sessionId);
    clearComposerUiSnapshot(scopeKey, sessionId, kept ? sent.left(kept.composer) : left);
  };
  sentRef.current = { sentBefore, clearSent: (sent) => clearSent(sent, machineId) };

  // A message whose answer never came, found in the conversation: its own `sent` when this page
  // sent it, else what the draft says it took. Before the box is drawn, so a page loaded again
  // never shows the text beside the message.
  useLayoutEffect(() => {
    if (alreadySent === null) return;
    const own = lastSent.current?.sentAt === alreadySent.sentAt ? lastSent.current : null;
    const sent = own ?? sentBefore(alreadySent);
    onAlreadySent?.(sent);
    if (alreadySent.goal) toggleGoal(false);
    clearSent(sent, machineId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alreadySent]);

  /**
   * The full normal send path (task / handoff / model switch), also the follow-up queue path
   * and the fallback target when a steer hits the completion race: assembles the [use_skills]
   * block, the attachments (images and files) and the staged switch from the whole draft; `post`
   * decides where a message that switches nothing goes (default: onSend; follow-up mode:
   * onQueueFollowUp). Deliberately not gated on `running` — the caller decides (send() gates the
   * normal path; the steering fallback calls this directly after the server said 409
   * not_running, when the local `status` may still lag behind).
   */
  // `post` never gets a goal: those go out through onSend itself, above.
  const sendNormal = async (
    post: (input: TaskInputPart[], goal: null, sent: SentDraft) => Promise<boolean> = onSend,
    first?: SentDraft,
  ) => {
    const t = text.trim();
    const sent = takeDraft(selectedSkills);
    if (first !== undefined) noteResent(first, sent);
    // Goal mode: the trimmed text is the objective (no file attachments, no staged switch —
    // both are cleared when the chip goes on). Selected skills prefix the round-1 message as a
    // [use_skills] block, exactly like a normal send — the server strips leading marker blocks
    // when recording the objective, and rounds after the first re-inject the objective alone.
    if (goalOn) {
      // No file attachments: they were already cleared when goal mode engaged (and blocked
      // from being added since), so there is nothing to carry here.
      setBusy(true);
      try {
        // Attached images and clips ride the round-1 message (see the goalOn declaration above).
        const goalInput: TaskInputPart[] = [
          { type: "text", text: buildSkillsMessage(selectedSkills, t) },
        ];
        await appendAttachmentParts(goalInput, tray, machineId);
        goalBudgetEmptiedRef.current = null;
        const ok = await onSend(goalInput, { budget: goalBudget! }, sent);
        if (ok) {
          rememberRecentModel(projectId, modelRef);
          setSteeringSkills([]);
          toggleGoal(false);
          clearSent(sent, machineId);
        }
      } finally {
        setBusy(false);
        focusAfterSend(textareaRef.current);
      }
      return;
    }
    // A staged switch chip (from /agent or /model) redirects the send away from the current
    // Session: an agent target hands the draft to a NEW chat for that agent, a model target
    // forks this conversation onto that model. The two are mutually exclusive by construction
    // (picking either clears the other); the model chip only exists where onSwitchModel does.
    // "blocked" = a staged fork while this Session is running or compacting: canSend/canFollowUp
    // already refuse, but this path is deliberately not gated on run state (the steering
    // completion race calls it directly), so refuse here too rather than fall through to `post`
    // — that would deliver the message to the very Session the user was switching away from.
    if (stagedRoute === "blocked") return;
    const switchModel = stagedRoute === "model" ? pendingModel : null;
    // Empty text body: fall back to an auto-line rather than sending nothing — the localized
    // skills invocation when skills are selected, otherwise the model-switch line for a staged
    // switch. A handoff needs no fallback: its first message may legitimately be nothing but
    // the [handoff_from] source block.
    // Staged quotations go in front of what was typed: they are what the message is about, and
    // the sentence after them reads as being about them.
    const quoted = withReferences(references, t);
    const bodyText =
      quoted !== ""
        ? quoted
        : selectedSkills.length > 0
          ? S.chat.skillsAutoMessage(selectedSkills)
          : switchModel
            ? S.chat.modelSwitchAutoMessage
            : quoted;
    // With non-empty selected skills: the text body is replaced with a [use_skills] block + the text (every branch wraps its body the same way).
    const body = buildSkillsMessage(selectedSkills, bodyText);
    const input: TaskInputPart[] = [];
    if (body) input.push({ type: "text", text: body });
    // A hand-off goes to this server's Agents wherever this conversation runs; everything else
    // goes where it runs.
    const destination = target ? null : machineId;
    setBusy(true);
    try {
      await appendAttachmentParts(input, tray, destination);
      const ok = target
        ? await onHandoff!(target, input, sent)
        : switchModel
          ? await onSwitchModel!(
              { provider: switchModel.provider, modelId: switchModel.modelId },
              input,
              sent,
            )
          : await post(input, null, sent);
      // Only clear the draft after a successful send: on failure (network / conflict / server error) keep the user's input and attachments.
      if (ok) {
        // A hand-off goes to another Agent, on a model of its own.
        if (!target) rememberRecentModel(projectId, switchModel ?? modelRef);
        setTarget(null);
        setPendingModel(null);
        setSteeringSkills([]);
        clearSent(sent, destination);
      }
    } finally {
      setBusy(false);
      focusAfterSend(textareaRef.current);
    }
  };

  const isPageLeft = useIsPageLeft();
  const send = async () => {
    // Another conversation was asked for and this one is only still drawn: the message was meant
    // for that one, and stays here unsent.
    if (leaving || isPageLeft()) return;
    // A command of the open list and nothing else: the button does what Enter does. Escape closes
    // the list, and then the words go out as they are.
    const command = slashMatches.find((item) => item.cmd === text.trim());
    if (command) {
      // The button may be off a moment later: the keyboard goes back to the text, or on to the
      // list the command opens.
      focusAfterSend(textareaRef.current);
      command.run();
      return;
    }
    // A message names its attachments once they are uploaded: one still on its way, or one that
    // failed, is said out loud rather than sent without.
    if (tray.busy > 0) {
      toastInfo(S.chat.attachmentsPending);
      return;
    }
    if (tray.failed > 0) {
      toastError(S.chat.attachmentsFailed);
      return;
    }
    if (running) {
      // Interrupt branch: the whole draft goes out through the normal composition path, posted
      // with `interrupt` — the server stops this run and sends it right after the turn it cut.
      if (interruptAction) {
        await sendNormal(onInterruptSend!);
        return;
      }
      // Queue branch: the whole draft goes out through the normal composition path, posted
      // with queueIfBusy — the server holds it and auto-sends once this run finishes (a staged
      // switch still opens its new chat directly: neither the handoff target nor the model fork
      // is the session that is running). One branch for both ways of getting here — follow-up
      // mode, and steer mode meeting a draft steering cannot carry — since the message sent is
      // the same either way.
      if (queueAction) {
        await sendNormal(onQueueFollowUp!);
        return;
      }
      // Steering branch: queue the trimmed text, the attached images and the attached files
      // for the running agent; all are sent and cleared together — selected skills stay for
      // a normal send (a staged switch chip blocks this branch outright, see midRunAction).
      if (!steerAction) return;
      const invoked = selectedSkills.filter((name) => steeringSkills.includes(name));
      const typed = withReferences(references, text.trim());
      const steerText = buildSkillsMessage(
        invoked,
        typed || (invoked.length ? S.chat.skillsAutoMessage(invoked) : ""),
      );
      const sent = takeDraft(invoked);
      setBusy(true);
      let res: "queued" | "not_running" | "failed" = "failed";
      try {
        const [imageParts, steerClips, steerFiles] = await Promise.all([
          tray.imageParts(machineId),
          tray.audioParts(),
          tray.fileParts(machineId),
        ]);
        const steerImages = imageParts.map((p) =>
          "uploadId" in p ? { uploadId: p.uploadId } : p.imageUrl,
        );
        res = await onSteer!(steerText, steerImages, steerFiles, sent, steerClips);
        if (res === "queued") {
          // The subagent panel shows the "queued" hint until the steering message shows up in
          // the child's stream (steeringDeliveredCount increases) — see the effect above.
          if (steeringDeliveredCount !== undefined) {
            steerBaseline.current = steeringDeliveredCount;
            setSteerPending(true);
          }
          setSteeringSkills([]);
          clearSent(sent, machineId);
        }
      } finally {
        setBusy(false);
        focusAfterSend(textareaRef.current);
      }
      // Completion race: the SSE snapshot can still say running after /steer reports that the
      // core run has ended. Deliver the untouched whole draft — skills and all — through the
      // queue-if-busy path. That endpoint is safe on both sides of the server's own completion
      // seam: it starts immediately when idle, or queues behind the last sliver of the old run.
      // A plain Task POST could race the manager's idle flip and return 409, stranding the draft
      // on a reloaded page (#89).
      if (res === "not_running") await sendNormal(onQueueFollowUp ?? onSend, sent);
      return;
    }
    if (!canSend) return;
    const mode = commands.find((item) => item.modeName && item.cmd === text.trim());
    if (mode) {
      mode.run();
      return;
    }
    await sendNormal();
  };
  draftRef.current = { isEmpty: !draftHasContent, send };

  /**
   * Applies a history step: the recalled text goes through the normal draft path
   * (onTextChange keeps the draft cache in step) with the caret parked at the end — set
   * after React commits the new value (setSelectionRange now would act on the old text).
   */
  const applyHistory = (step: HistoryStep) => {
    historyNavRef.current = step.nav;
    setText(step.text);
    onTextChange?.(step.text);
    setCaret(step.text.length);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    });
  };

  const clipRecording = useClipRecording({
    onClip: () => (file) => tray.addAudio(file, "audio/wav"),
    onEnd: backToText,
  });
  recordsRef.current = clipRecording.running;
  const dictation = useDictation({
    disabled: busy || clipRecording.active,
    insert: (spoken) => {
      const el = textareaRef.current;
      const current = el?.value ?? text;
      const at = el?.selectionStart ?? current.length;
      const end = el?.selectionEnd ?? at;
      const separator =
        at > 0 &&
        /[\p{Script=Latin}\d]/u.test(current[at - 1]!) &&
        /^[\p{Script=Latin}\d]/u.test(spoken)
          ? " "
          : "";
      const after =
        end < current.length &&
        /[\p{Script=Latin}\d]$/u.test(spoken) &&
        /^[\p{Script=Latin}\d]/u.test(current.slice(end))
          ? " "
          : "";
      const next = current.slice(0, at) + separator + spoken + after + current.slice(end);
      const pos = at + separator.length + spoken.length + after.length;
      setText(next);
      onTextChange?.(next);
      setCaret(pos);
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(pos, pos);
      });
    },
  });

  /** The microphone is on, or what it heard is on its way into the message: Send waits. */
  const capturing = dictation.active || clipRecording.active;

  const { tall: tallDraft, onResizeKey } = useDraftHeight(textareaRef, text, resizableDraft);
  const sendShortcut = useSendShortcut();
  const sends = (e: KeyboardEvent<HTMLTextAreaElement>) =>
    isSendShortcut(e.nativeEvent, sendShortcut, currentPlatform());
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (onResizeKey(e)) return;
    if (capturing && sends(e)) {
      e.preventDefault();
      return;
    }
    if (slashOpen) {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashMatches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        activeSlash?.run();
        return;
      }
      if (e.key === "Escape") {
        // Only closes the popup, doesn't clear the input: with positional matching the `/token`
        // is part of the text body like any other word, and wiping a controlled textarea is not
        // undoable with Ctrl+Z. Reopens if the user keeps typing on another token.
        e.preventDefault();
        e.stopPropagation();
        setSlashDismissed(slashTok?.start ?? null);
        return;
      }
    }
    // Shell-style history recall on the arrows (the slash-menu navigation above wins while
    // that menu is open; IME composition keeps the arrows for candidate-list navigation).
    // ↑ steps back only from the first line — from an empty draft, or within an unedited
    // recalled entry once the caret has walked up to line 1 — and ↓ mirrors that on the
    // last line, so caret movement inside a multi-line text is never hijacked.
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.nativeEvent.isComposing) {
      const caretStart = e.currentTarget.selectionStart ?? 0;
      const caretEnd = e.currentTarget.selectionEnd ?? caretStart;
      const step =
        e.key === "ArrowUp"
          ? caretOnFirstLine(text, caretStart)
            ? historyStepBack(history, historyNavRef.current, text)
            : null
          : caretOnLastLine(text, caretEnd)
            ? historyStepForward(history, historyNavRef.current, text)
            : null;
      if (step) {
        e.preventDefault();
        applyHistory(step);
        return;
      }
    }
    // Backspace at the start of the text: removes the staged switch chip (consistent with common chip-input interaction).
    if (
      e.key === "Backspace" &&
      (target !== null || pendingModel !== null) &&
      e.currentTarget.selectionStart === 0 &&
      e.currentTarget.selectionEnd === 0
    ) {
      e.preventDefault();
      clearSwitchTarget();
      return;
    }
    if (sends(e)) {
      e.preventDefault();
      // Held since it opened this conversation from its row, it was never meant for the draft here.
      if (!e.repeat) void send();
    }
  };

  /**
   * What the tray needs from this composer at intake: where it uploads, the limits, the toast,
   * and how the images are sent ("Upload original images" as it stands now).
   */
  const intake = () => ({
    server: machineId,
    limits: uploadLimits,
    refuse: (refusal: IntakeRefusal) => toastError(refusalText(refusal)),
    quality: imageQualityOf(uploadOriginal),
  });

  const addFiles = (files: Iterable<File>) => {
    // Every picked image becomes a tile at once; decoding, normalizing (long edge, bytes) and the
    // upload happen off the main thread and one image at a time per slot, so a batch of photos
    // never stalls typing (lib/attachment-tray).
    const imageFiles: File[] = [];
    for (const file of files) if (isImageFile(file)) imageFiles.push(file);
    if (imageFiles.length > 0) tray.addImages(imageFiles, intake());
  };

  // Copied files go the way dropped ones do (addDroppedFiles); which of the clipboard's forms is
  // the copy, and what is only its icon or its picture, is lib/paste-files.ts.
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const paste = readPaste(e.clipboardData);
    if (paste.kind === "files") {
      e.preventDefault();
      if (variant !== "session") {
        TEXT_ONLY_BOX.onFilesRejected();
        return;
      }
      if (paste.refused.length > 0) toastError(S.chat.pasteRefused([...paste.refused]));
      if (paste.files.length > 0) addDroppedFiles([...paste.files]);
      return;
    }
    // The subagent variant has nowhere to attach a long text: it goes in as it is.
    if (variant !== "session") return;
    // A paste too long for the text box (a whole log) is attached as a text file instead:
    // inserted, it makes every later keystroke re-render the whole text and the tab hangs.
    // Goal mode takes no file attachments, so there the text goes in as it always did.
    const text = e.clipboardData.getData("text/plain");
    if (!goalOn && isLongPaste(text)) {
      e.preventDefault();
      const name = longPasteFileName(new Date());
      addAttachments([new File([text], name, { type: "text/plain" })]);
      toastInfo(S.chat.longPasteAttached(name));
    }
  };

  const onPickFiles = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addFiles(e.target.files);
    e.target.value = "";
  };

  /**
   * File attachments (any type, no `accept` filter): each uploads on its own, as raw bytes, to
   * the server this conversation runs on. The name and size come from the File itself and only
   * feed the chip; the server decides the on-disk name. Oversize files are refused from
   * `File.size` before anything is read; the chips — and the `[attached file: …]` lines the
   * message ends up with — follow the order the files were picked in.
   *
   * What the model hears stays here instead, as a clip, and rides a goal's first message as images do.
   */
  const addAttachments = (files: File[]) => {
    const { clips: heard, rest } = audio ? splitAudioClips(files) : { clips: [], rest: files };
    for (const { file, mime } of heard) tray.addAudio(file, mime);
    if (rest.length === 0) return;
    if (goalOn) toastInfo(S.chat.dropFilesGoalHint);
    else tray.addFiles(rest, intake());
  };

  const onPickAttachments = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      // A photo picked here (on a phone this entry opens the camera too) joins the images: it
      // is prepared before it leaves the device, as a dropped one is (isPhotoFile).
      const picked = [...e.target.files];
      const photos = picked.filter((f) => isPhotoFile(f));
      if (photos.length > 0) addFiles(photos);
      const files = picked.filter((f) => !isPhotoFile(f));
      if (files.length > 0) addAttachments(files);
    }
    e.target.value = "";
  };

  /**
   * Files dropped onto the chat area (see FileDropZone): one batch, routed into the SAME two
   * intakes the "+" menu and paste use — images join the pasted-image pipeline, everything
   * else joins the file-attachment pipeline (each with its own cap and the same rejection toast,
   * see uploadLimits). Goal mode takes
   * images but not files (nothing folds a file into the re-injected objective — the "+" menu
   * grays its file entry out for the same reason); a drop has no disabled affordance to gray,
   * so the refusal is said out loud instead of silently swallowing the files.
   */
  const addDroppedFiles = (dropped: File[]) => {
    if (variant !== "session") return; // Text-only surface: drops have nowhere to go.
    const batch = splitDroppedFiles(dropped);
    if (batch.images.length > 0) addFiles(batch.images);
    if (batch.files.length > 0) addAttachments(batch.files);
  };
  /**
   * The image picker moved into the "+" menu, so the file input can no longer be a `<label>`
   * wrapper: the menu unmounts its items on select. It lives outside the menu instead and the
   * entry clicks it — still inside the click's user-activation window, so the dialog opens.
   * The file-attachment picker below works the same way.
   */
  const imageInputRef = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const coverNode =
    cover?.(
      text.trim() !== "" ||
        images.length > 0 ||
        clips.length > 0 ||
        attachments.length > 0 ||
        references.length > 0 ||
        selectedSkills.length > 0 ||
        target !== null ||
        pendingModel !== null,
    ) ?? null;
  const covered = coverNode !== undefined && coverNode !== null && coverNode !== false;
  const editorRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (covered) setExpanded(false);
  }, [covered]);
  // A search needs the conversation the expanded box lies over: the box folds back, then the
  // find bar takes the command and finds the conversation on the screen.
  useEffect(() => {
    if (!expanded) return;
    const fold = () => {
      flushSync(() => setExpanded(false));
      return false;
    };
    const offs = [onCommand("find.open", fold), onCommand("find.all", fold)];
    return () => offs.forEach((off) => off());
  }, [expanded]);
  // Focus in the editor when a cover comes moves to the cover; focus in the cover when it goes
  // returns to the text body.
  const coverFocus = useCoverFocus(covered, editorRef, coverRef, () => textareaRef.current);

  /**
   * The staged chips the chip row lists: the /agent handoff target (the Agent avatar — the
   * identity tile used everywhere Agents are picked — and its id, so the chip reads as "this
   * goes to that Agent" without spelling the sentence out), the /model switch (the model's mark and
   * name, matching the composer's own model display; sending forks the conversation onto
   * it), and the selected skills. Their ×: the switch chips hand the caret back to the text, a
   * skill just drops.
   */
  const switchChips: StagedChip[] = [
    ...(target !== null
      ? [
          {
            key: "target",
            label: target.agentId,
            mono: true,
            icon: (
              <AgentAvatar
                id={target.agentId}
                size={14}
                className="shrink-0 rounded-sm"
                src={avatarSrc(target.agentId, agentsMachineId)}
              />
            ),
            tooltip: S.chat.handoffTargetTitle(agentDisplayName(target)),
            removeLabel: S.chat.handoffRemove,
            onRemove: () => {
              setTarget(null);
              onHandoffTargetChange?.(null);
              backToText();
            },
          },
        ]
      : []),
    ...(pendingModel !== null
      ? [
          {
            key: "model",
            label: modelLabel(pendingModel),
            icon: (
              <ModelMark
                provider={pendingModel.provider}
                modelId={pendingModel.modelId}
                name={modelLabel(pendingModel)}
                className="size-3.5 shrink-0"
              />
            ),
            tooltip: S.chat.modelSwitchTargetTitle(modelLabel(pendingModel)),
            removeLabel: S.chat.modelSwitchRemove,
            onRemove: () => {
              stageModel(null);
              backToText();
            },
          },
        ]
      : []),
    ...selectedSkills.map((name) => {
      const meta = skills.find((sk) => sk.name === name);
      return {
        key: `skill:${name}`,
        label: name,
        mono: true,
        icon: <SkillIcon icon={meta?.icon} size={14} className="shrink-0" />,
        ...(meta ? { tooltip: localizedShortText(locale, meta) } : {}),
        removeLabel: `${S.chat.skillRemove} ${name}`,
        onRemove: () => {
          toggleSkill(name);
          backToText();
        },
      };
    }),
  ];

  /** A composer mode's mark: the plugin's own icon, or the hook mark when it brings none. */
  const modeIcon = (icon: IconRef | undefined, size = 14) =>
    icon !== undefined ? (
      <SkillIcon icon={icon} size={size} className="shrink-0" />
    ) : (
      <AnchorIcon />
    );

  /**
   * The goal chip's budget: a value button whose editor opens as an upward popover, so it never
   * covers the objective typed below. A press outside saves a valid draft (an invalid one keeps
   * the editor open); Escape cancels it, and so does leaving the page.
   */
  const goalBudgetPicker = goalOn ? (
    <Popover
      open={goalBudgetOpen}
      onOpenChange={(next, details) => {
        if (next) return setGoalBudgetEditorOpen(true);
        // "imperative-action": the kit closes it because the page is left, which saves nothing.
        if (details.reason === "imperative-action") return dropGoalBudgetDraft();
        if (details.reason === "escape-key") {
          dropGoalBudgetDraft();
          textareaRef.current?.focus();
          return;
        }
        // A press in the command palette over the page is none beside the field: what it leads to closes it.
        const target = details.event?.target;
        if (target instanceof Element && target.closest('[data-slot="dialog-content"]')) return;
        rememberEmptiedGoalBudget();
        setGoalBudgetEditorOpen(false);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            aria-label={goalBudgetSummary}
            className="h-5 min-w-0 gap-1 rounded-full px-1.5 text-xs text-muted-foreground hover:text-foreground"
          />
        }
      >
        <span className="truncate">{heldBudgetSummary ?? goalBudgetSummary}</span>
        <ChevronDownIcon className="size-3" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-64">
        <Field data-invalid={goalBudgetShowError || undefined}>
          <FieldLabel htmlFor="goal-budget-input">{S.chat.goalBudgetLabel}</FieldLabel>
          <div className="flex items-center gap-1.5">
            <Input
              ref={goalBudgetInputRef}
              id="goal-budget-input"
              autoFocus
              value={goalBudgetDraft}
              onChange={(e) => {
                const next = e.target.value;
                setGoalBudgetDraft(next);
                if (parseBudgetInput(next) !== null) setGoalBudgetShowError(false);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  saveGoalBudget();
                }
              }}
              placeholder={S.chat.goalBudgetPlaceholder}
              aria-invalid={goalBudgetShowError}
              aria-describedby="goal-budget-hint"
              autoComplete="off"
              spellCheck={false}
              className="h-8 font-mono text-xs"
            />
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    aria-label={S.chat.goalBudgetSave}
                    onClick={saveGoalBudget}
                  />
                }
              >
                <CheckIcon />
              </TooltipTrigger>
              <TooltipContent>{S.chat.goalBudgetSave}</TooltipContent>
            </Tooltip>
          </div>
          {goalBudgetShowError ? (
            <FieldError id="goal-budget-hint">{S.chat.goalBudgetInvalid}</FieldError>
          ) : (
            <FieldDescription id="goal-budget-hint">{S.chat.goalBudgetHint}</FieldDescription>
          )}
        </Field>
      </PopoverContent>
    </Popover>
  ) : null;

  const direction = models && onChangeModel ? "down" : "up";
  const chipRowShown =
    target !== null ||
    pendingModel !== null ||
    selectedSkills.length > 0 ||
    references.length > 0 ||
    goalOn ||
    switchesOn.length > 0;
  const actionLabel = stopAction
    ? S.chat.stop
    : running
      ? midRunSendLabel
      : onItsWay
        ? waitLabel
        : S.chat.send;

  // The slash list or the Agent switch list, inline in a band of the composer over the text
  // body: the composer's foot stays put and it grows upward, on the home as in a conversation.
  const commandLists = (slashOpen || agentSwitchOpen) && (
    <PromptInputHeader data-composer-list="">
      {agentSwitchOpen ? (
        <div className="flex w-full flex-col gap-1">
          <span className="px-2 text-xs font-medium text-muted-foreground">
            {S.chat.switchAgentTitle}
          </span>
          <AgentMenuList
            agents={agents}
            {...(currentAgentId !== undefined ? { currentAgentId } : {})}
            onPick={pickHandoffTarget}
            avatarSrc={(agentId) => avatarSrc(agentId, agentsMachineId)}
            onDismiss={() => {
              setAgentSwitchOpen(false);
              textareaRef.current?.focus();
            }}
          />
        </div>
      ) : (
        <div className="w-full">
          <SlashList
            items={slashMatches.map((c) => ({
              command: c.cmd,
              description: c.desc,
              busy: c.list === "loading" && c.cmd === awaited,
              failed: c.list === "failed",
            }))}
            active={Math.min(slashIndex, slashMatches.length - 1)}
            onActiveChange={setSlashIndex}
            onRun={(i) => slashMatches[i]?.run()}
          />
        </div>
      )}
    </PromptInputHeader>
  );

  // The hints, longest first: the box shows the first that fits its line whole. None names the keys
  // (Enter, Shift+Enter): they are the Send button's tooltip.
  const mode =
    running && interruptMode
      ? [S.chat.interruptPlaceholder, S.chat.interruptPlaceholderShort]
      : running && followUpMode
        ? [S.chat.followUpPlaceholder, S.chat.followUpPlaceholderShort]
        : running && onSteer
          ? [S.chat.steerPlaceholder, S.chat.steerPlaceholderShort]
          : [S.chat.inputPlaceholder];
  const hints = [...mode, S.chat.inputPlaceholderShort];

  const liveRef = useRef({
    addDroppedFiles,
    pickSwitchModel,
    onOpenAgentSettings,
    onShowRefusal,
    installGoal: () => void goalGate.install(),
    recallQueued,
    interruptQueued,
    onRecallSteering,
    onInterruptSteering,
    onRecallFollowUp,
    onInterruptFollowUp,
    toggleGoal,
    flipSwitch,
    installSwitch,
    setSteerMode,
    setUploadOriginal,
    onChangePermission,
    toggleSkill,
    onChangeCompactionLimit,
    onChangeThinkingLevel,
    onChangeTurnThinkingLevel,
    onChangeModel,
    onPickSessionModel,
    onStop,
    send,
    record: clipRecording.start,
    applyFill,
  });
  liveRef.current = {
    addDroppedFiles,
    pickSwitchModel,
    onOpenAgentSettings,
    onShowRefusal,
    installGoal: () => void goalGate.install(),
    recallQueued,
    interruptQueued,
    onRecallSteering,
    onInterruptSteering,
    onRecallFollowUp,
    onInterruptFollowUp,
    toggleGoal,
    flipSwitch,
    installSwitch,
    setSteerMode,
    setUploadOriginal,
    onChangePermission,
    toggleSkill,
    onChangeCompactionLimit,
    onChangeThinkingLevel,
    onChangeTurnThinkingLevel,
    onChangeModel,
    onPickSessionModel,
    onStop,
    send,
    record: clipRecording.start,
    applyFill,
  };

  const dropZoneNode = useMemo(
    () =>
      variant === "session" ? (
        <FileDropZone onFiles={(files) => liveRef.current.addDroppedFiles(files)} />
      ) : null,
    [variant],
  );

  const modelPickerNode = useMemo(
    () =>
      models ? (
        <ModelPickerModal
          open={modelSwitchOpen}
          onClose={() => setModelSwitchOpen(false)}
          title={S.chat.switchModelTitle}
          models={models}
          value={modelRef}
          {...(defaultModel !== undefined ? { defaultModel } : {})}
          onPick={(m) => liveRef.current.pickSwitchModel(m)}
        />
      ) : null,
    [models, modelSwitchOpen, modelRef, defaultModel],
  );

  const hasImages = images.length > 0;
  const hasAttachments = attachments.length > 0 || clips.length > 0;
  /** A sound this model cannot hear: it goes as a file, which the Agent opens by path. */
  const soundAsFile =
    !audio && (clips.length > 0 || attachments.some((file) => isAudioFileName(file.name)));
  const hasOpenAgentSettings = onOpenAgentSettings !== undefined;
  const hasRecallSteering = onRecallSteering !== undefined;
  const hasInterruptSteering = onInterruptSteering !== undefined;
  const hasRecallFollowUp = onRecallFollowUp !== undefined;
  const hasInterruptFollowUp = onInterruptFollowUp !== undefined;

  const alertsBandNode = useMemo(
    () => (
      <>
        <Presence show={attention !== null} className="flow-root">
          {attention !== null && (
            <Alert variant="warning" className="mb-2">
              <TriangleAlertIcon />
              <AlertTitle>
                {attention.kind === "refused"
                  ? S.chat.contextRefusedHandoff.title
                  : S.chat.contextWindowUnderThresholdTitle}
              </AlertTitle>
              <AlertDescription className="break-keep">
                {attention.kind === "refused" ? (
                  <RefusedHandoffNotice />
                ) : (
                  S.chat.contextWindowUnderThreshold(
                    humanizeTokens(attention.window),
                    humanizeTokens(attention.threshold),
                    humanizeTokens(attention.startsAt),
                  )
                )}
              </AlertDescription>
              <AlertAction>
                {attention.kind === "window" && (
                  <Button
                    size="sm"
                    variant="outline"
                    // A failure says so itself, and the notice stays. Someone who went on
                    // elsewhere before the answer keeps the keyboard there.
                    onClick={({ currentTarget }) =>
                      liveRef.current.onChangeCompactionLimit?.(attention.startsAt).then(
                        () => {
                          const at = document.activeElement;
                          if (at === currentTarget || at === document.body) backToText();
                        },
                        () => {},
                      )
                    }
                  >
                    {S.chat.contextWindowUnderThresholdFix(humanizeTokens(attention.startsAt))}
                  </Button>
                )}
                {attention.kind === "refused" && hasOpenAgentSettings && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => liveRef.current.onOpenAgentSettings?.()}
                  >
                    {S.chat.contextWindowUnderThresholdAction}
                  </Button>
                )}
                {attention.kind === "refused" && (
                  <RefusedHandoffDetails onDetails={liveRef.current.onShowRefusal} />
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    dismissedNotices.add(attention.key);
                    setDismissals((n) => n + 1);
                    backToText();
                  }}
                >
                  {S.chat.contextWindowUnderThresholdDismiss}
                </Button>
              </AlertAction>
            </Alert>
          )}
        </Presence>

        <Presence
          show={goalOn && (goalGate.status === "missing" || goalGate.status === "installing")}
          className="flow-root"
        >
          <Alert variant="warning" role="status" className="mb-2">
            <GoalIcon />
            <AlertDescription>{S.chat.goalPluginMissing}</AlertDescription>
            <AlertAction>
              <Button
                size="sm"
                variant="outline"
                disabled={goalGate.status === "installing"}
                onClick={() => liveRef.current.installGoal()}
              >
                {goalGate.status === "installing" && <Spinner />}
                {S.chat.goalPluginInstall}
              </Button>
            </AlertAction>
          </Alert>
        </Presence>

        <Presence show={!vision && hasImages} className="flow-root">
          <BoxHint>{S.chat.imagesAsPathHint}</BoxHint>
        </Presence>

        <Presence show={soundAsFile} className="flow-root">
          <BoxHint>{S.chat.audioAsFileHint}</BoxHint>
        </Presence>

        <Presence show={stagedRoute === "blocked"} className="flow-root">
          <BoxHint>{S.chat.modelSwitchBusyHint}</BoxHint>
        </Presence>

        {/* Steering not delivered yet: one row per message with Interrupt, Recall and Copy in
            view. Its rows come from the stream controller, which removes a row in the same
            update that adds its delivered bubble to the transcript. */}
        <Presence show={pendingSteering.length + pendingFollowUps.length > 0} className="flow-root">
          <QueuedMessages ids={[...pendingSteering, ...pendingFollowUps].map((p) => p.id)}>
            <QueuedSteering
              items={pendingSteering}
              disabled={recallingId !== null || leaving}
              {...(hasRecallSteering
                ? {
                    onRecall: (id: string) => {
                      const fn = liveRef.current.onRecallSteering;
                      if (fn) void liveRef.current.recallQueued(id, fn);
                    },
                  }
                : {})}
              {...(hasInterruptSteering
                ? {
                    onInterrupt: (id: string) => {
                      const fn = liveRef.current.onInterruptSteering;
                      if (fn) void liveRef.current.interruptQueued(id, fn);
                    },
                  }
                : {})}
            />
            <QueuedList
              className={cn(pendingSteering.length > 0 && pendingFollowUps.length > 0 && "mt-1")}
            >
              {pendingFollowUps.map((p) => (
                <MotionItem key={p.id} render={<li />}>
                  <QueuedMessageLine
                    status={
                      p.interrupt ? S.chat.interruptQueuedStatus : S.chat.followUpQueuedStatus
                    }
                    {...queuedWords(p)}
                    disabled={recallingId !== null || leaving || p.starting === true}
                    {...(hasRecallFollowUp
                      ? {
                          onRecall: () => {
                            const fn = liveRef.current.onRecallFollowUp;
                            if (fn) void liveRef.current.recallQueued(p.id, fn);
                          },
                        }
                      : {})}
                    {...(hasInterruptFollowUp && !p.interrupt
                      ? {
                          onInterrupt: () => {
                            const fn = liveRef.current.onInterruptFollowUp;
                            if (fn) void liveRef.current.interruptQueued(p.id, fn);
                          },
                        }
                      : {})}
                  />
                </MotionItem>
              ))}
            </QueuedList>
          </QueuedMessages>
        </Presence>
        {/* The subagent panel's steer, queued until the child's stream shows it (the main
            conversation lists its queued steering in the rows above). */}
        <Presence show={steerPending} className="flow-root">
          <BoxHint>{S.chat.steerQueuedIndicator}</BoxHint>
        </Presence>

        <Presence show={pendingFollowUps.length === 0 && queuedFollowUps > 0} className="flow-root">
          <BoxHint>{S.chat.followUpQueuedChip(queuedFollowUps)}</BoxHint>
        </Presence>
      </>
    ),
    [
      attention,
      hasOpenAgentSettings,
      goalOn,
      goalGate.status,
      vision,
      hasImages,
      soundAsFile,
      stagedRoute,
      pendingSteering,
      recallingId,
      leaving,
      hasRecallSteering,
      hasInterruptSteering,
      steerPending,
      pendingFollowUps,
      hasRecallFollowUp,
      hasInterruptFollowUp,
      queuedFollowUps,
    ],
  );

  const attached = hasImages || hasAttachments;
  const headerChipsNode = useMemo(
    () => (
      // Empty, it is no part of the box, which is one line again. Its rows come and go at once,
      // fading in: the box's top edge travels, and nothing is laid out again on the way.
      <PromptInputHeader className="gap-0 py-0">
        {attached && (
          <AttachmentGroup showNewest className="mt-1.5 w-full animate-in pt-2 fade-in-0">
            {images.map((image) => (
              <StagedTile
                key={image.id}
                status={trayStatus(image, uploadLimits.imageMaxMb, () => {
                  tray.retry(image.id);
                  backToText();
                })}
                media={
                  image.thumbUrl !== null ? (
                    image.fullUrl !== null ? (
                      // The tile opens the picture as it will be sent, at full size.
                      <AttachmentMedia variant="image" className={pictureClass}>
                        <ImageLightbox>
                          <ImageLightboxTrigger className="size-full">
                            <img src={image.thumbUrl} alt={S.chat.imageAlt} />
                          </ImageLightboxTrigger>
                          <ImageLightboxContent src={image.fullUrl} alt={S.chat.imageAlt} />
                        </ImageLightbox>
                      </AttachmentMedia>
                    ) : (
                      <AttachmentMedia variant="image" className={pictureClass}>
                        <img src={image.thumbUrl} alt={S.chat.imageAlt} />
                      </AttachmentMedia>
                    )
                  ) : (
                    <AttachmentMedia variant="icon" className={pictureClass}>
                      <Spinner />
                    </AttachmentMedia>
                  )
                }
                removeLabel={S.chat.removeImage}
                onRemove={() => {
                  tray.remove(image.id);
                  backToText();
                }}
              />
            ))}
            {clips.map((clip) => (
              <AudioTile
                key={clip.id}
                name={clip.name}
                src={clip.src}
                size={formatBytes(clip.size)}
                className="rounded-lg"
                onRemove={() => {
                  tray.remove(clip.id);
                  backToText();
                }}
              />
            ))}
            {attachments.map((file) => (
              <StagedTile
                key={file.id}
                status={trayStatus(file, uploadLimits.attachmentMaxMb, () => {
                  tray.retry(file.id);
                  backToText();
                })}
                media={
                  <AttachmentMedia variant="icon">
                    <FileTextIcon />
                  </AttachmentMedia>
                }
                title={file.name}
                size={formatBytes(file.size)}
                removeLabel={`${S.chat.removeFile} ${file.name}`}
                onRemove={() => {
                  tray.remove(file.id);
                  backToText();
                }}
              />
            ))}
          </AttachmentGroup>
        )}
        {chipRowShown && (
          <div className="mt-2.5 flex w-full min-w-0 animate-in flex-wrap items-center gap-1.5 fade-in-0">
            {goalOn ? (
              <ComposerChip
                chip={{
                  key: "goal",
                  label: S.chat.goalMode,
                  icon: <GoalIcon />,
                  tooltip: S.chat.goalModeDesc,
                  removeLabel: S.chat.goalRemove,
                  onRemove: () => {
                    liveRef.current.toggleGoal(false);
                    backToText();
                  },
                  control: goalBudgetPicker,
                }}
              />
            ) : (
              switchesOn.map((mode) => (
                <ComposerChip
                  key={mode.name}
                  chip={{
                    key: mode.name,
                    label: mode.title,
                    icon: modeIcon(mode.icon),
                    tooltip: mode.description,
                    removeLabel: S.chat.switchOff(mode.title),
                    onRemove: () => {
                      liveRef.current.flipSwitch(mode.name);
                      backToText();
                    },
                  }}
                />
              ))
            )}
            {switchChips.map((chip) => (
              <ComposerChip key={chip.key} chip={chip} />
            ))}
            {references.map((reference, i) => (
              <ReferenceChip
                key={i}
                reference={reference}
                onRemove={() => {
                  setReferences((prev) => prev.filter((_, j) => j !== i));
                  backToText();
                }}
              />
            ))}
          </div>
        )}
      </PromptInputHeader>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- switchChips & switchesOn are derived directly from the listed state deps
    [
      attached,
      images,
      clips,
      attachments,
      tray,
      uploadLimits,
      chipRowShown,
      goalOn,
      goalBudgetPicker,
      switches?.modes,
      switches?.on,
      target,
      pendingModel,
      selectedSkills,
      skills,
      locale,
      agentsMachineId,
      references,
    ],
  );

  const actionDisabled = (!stopAction && capturing) || (running ? !canMidRunSend : !canSend);
  const hasChangeCompactionLimit = onChangeCompactionLimit !== undefined;
  const hasChangeModel = onChangeModel !== undefined;
  const hasChangeThinkingLevel = onChangeThinkingLevel !== undefined;
  const hasChangeTurnThinkingLevel = onChangeTurnThinkingLevel !== undefined;
  const hasPickSessionModel = onPickSessionModel !== undefined;
  const stableChangeModel = useCallback((ref: ModelRefDto) => {
    liveRef.current.onChangeModel?.(ref);
  }, []);
  const stablePickSessionModel = useCallback((ref: ModelRefDto) => {
    liveRef.current.onPickSessionModel?.(ref);
  }, []);

  // The context gauge closes the row under the box: it reads the whole conversation, not the message
  // being written. Session and subagent composers only; the draft has no context yet.
  const gaugeNode = useMemo(
    () =>
      !hasChangeModel && (
        <ContextGauge
          now={contextNow}
          unknown={contextStale}
          {...(contextWindow !== undefined ? { window: contextWindow } : {})}
          {...(compactionLimit !== undefined ? { compactionLimit } : {})}
          {...(sessionId !== undefined ? { sessionId } : {})}
          agentName={currentAgentName}
          {...(hasChangeCompactionLimit
            ? {
                onChangeCompactionLimit: (limit: number) =>
                  liveRef.current.onChangeCompactionLimit?.(limit) ?? Promise.resolve(),
              }
            : {})}
        />
      ),
    [
      hasChangeModel,
      contextNow,
      contextStale,
      contextWindow,
      compactionLimit,
      sessionId,
      currentAgentName,
      hasChangeCompactionLimit,
    ],
  );

  // The thinking level, as the model label's muted suffix and the row heading its menu: the
  // draft's (written to the Agent) or the conversation's (pinned on the Session).
  const effort = useMemo(
    () =>
      models && hasChangeModel && hasChangeThinkingLevel
        ? {
            value: thinkingLevel ?? null,
            onChange: (level: string) => liveRef.current.onChangeThinkingLevel?.(level),
          }
        : !hasChangeModel && hasChangeTurnThinkingLevel
          ? {
              value: turnThinkingLevel ?? "",
              onChange: (level: string, sameUpstream?: boolean) =>
                liveRef.current.onChangeTurnThinkingLevel?.(level, sameUpstream),
            }
          : null,
    [
      models,
      hasChangeModel,
      hasChangeThinkingLevel,
      thinkingLevel,
      hasChangeTurnThinkingLevel,
      turnThinkingLevel,
    ],
  );
  const effortSuffix = effort ? thinkingLevelSuffix(modelRow, effort.value) : undefined;
  const lockedModelWords = effortSuffix ? `${lockedModelLabel} ${effortSuffix}` : lockedModelLabel;
  const lockedModel = (
    <ModelWords
      provider={modelRef?.provider ?? "custom"}
      modelId={modelRef?.modelId ?? ""}
      label={lockedModelLabel}
      {...(effortSuffix !== undefined ? { level: effortSuffix } : {})}
    />
  );
  const effortChoices = useMemo(
    () =>
      effort && effortSuffix !== undefined
        ? (close: () => void) => (
            <ThinkingLevelChoices
              value={effort.value}
              row={modelRow}
              disabled={busy}
              onChange={(level, sameUpstream) => {
                // A mid-chat change may ask to confirm first: the menu closes before that dialog.
                close();
                effort.onChange(level, sameUpstream);
              }}
            />
          )
        : null,
    [effort, effortSuffix, modelRow, busy],
  );

  // The skills list stands on the "+" button, or on the subagent's own.
  const plusRef = useRef<HTMLButtonElement>(null);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const strip = clipRecording.strip ?? dictation.strip;
  const trigger = clipRecording.trigger ?? dictation.trigger;
  const footerNode = useMemo(
    () => (
      <PromptInputFooter>
        <PromptInputTools className={cn("overflow-x-visible", strip ? "shrink-0" : "flex-none")}>
          {strip ??
            (variant === "session" ? (
              <PlusMenu
                items={[
                  {
                    key: "image",
                    icon: <ImageIcon />,
                    label: S.chat.uploadImage,
                    ...(vision ? {} : { desc: S.chat.imagesAsPathHint }),
                    active: hasImages,
                    onSelect: () => imageInputRef.current?.click(),
                  },
                  {
                    key: "file",
                    icon: <PaperclipIcon />,
                    label: S.chat.uploadFile,
                    ...(audio ? { desc: S.chat.uploadFileAudioDesc } : {}),
                    active: hasAttachments,
                    disabled: goalOn,
                    onSelect: () => attachmentInputRef.current?.click(),
                  },
                  {
                    key: "record",
                    icon: <AudioLinesIcon />,
                    label: S.chat.recordAudio,
                    ...(audio ? {} : { desc: S.chat.recordAudioUnsupported }),
                    active: false,
                    disabled: !audio || busy || capturing,
                    onSelect: () => void liveRef.current.record(),
                  },
                  {
                    key: "skills",
                    icon: <BookOpenIcon />,
                    label: S.chat.skillsSelect,
                    active: selectedSkills.length > 0,
                    disabled: running || compacting || busy,
                    opens: true,
                    onSelect: () => setSkillsOpen(true),
                  },
                  {
                    key: "goal",
                    icon: <GoalIcon />,
                    label: S.chat.goalMode,
                    desc: S.chat.goalModeDesc,
                    active: goalOn,
                    disabled: running || compacting || busy,
                    onSelect: () => liveRef.current.toggleGoal(!goalOn),
                  },
                  ...(switches?.modes ?? []).map((mode) => ({
                    key: `switch:${mode.name}`,
                    icon: modeIcon(mode.icon, 16),
                    label: mode.title,
                    desc: mode.description,
                    active: switches?.on.includes(mode.name) === true,
                    disabled: goalOn,
                    onSelect: () => liveRef.current.flipSwitch(mode.name),
                  })),
                  ...(switches?.install !== undefined ? (switches.offers ?? []) : []).map(
                    (mode) => ({
                      key: `offer:${mode.name}`,
                      icon: modeIcon(mode.icon, 16),
                      label: mode.title,
                      desc: mode.description,
                      active: false,
                      offer: true,
                      trailing: mode.installing ? (
                        <span className="text-muted-foreground">{S.chat.switchInstalling}</span>
                      ) : (
                        <span className="font-medium text-foreground underline underline-offset-2">
                          {S.chat.switchInstall}
                        </span>
                      ),
                      disabled: goalOn || mode.installing,
                      onSelect: () => liveRef.current.installSwitch(mode.name),
                    }),
                  ),
                ]}
                footer={
                  <>
                    <SteerModeMenu
                      steerMode={steerMode}
                      onChangeSteerMode={(m) => liveRef.current.setSteerMode(m)}
                    />
                    <UploadOriginalRow
                      on={uploadOriginal}
                      onChange={(on) => liveRef.current.setUploadOriginal(on)}
                    />
                  </>
                }
                direction={direction}
                triggerRef={plusRef}
                returnFocus={textareaRef}
              />
            ) : (
              // A subagent takes text and skills: the one entry of the menu is a button of its own.
              <ToolbarTip label={S.chat.skillsSelect}>
                <PromptInputButton
                  ref={plusRef}
                  size="icon-sm"
                  aria-label={S.chat.skillsSelect}
                  aria-haspopup="dialog"
                  aria-expanded={skillsOpen}
                  disabled={running || compacting || busy}
                  onClick={() => setSkillsOpen((open) => !open)}
                >
                  <BookOpenIcon />
                </PromptInputButton>
              </ToolbarTip>
            ))}
        </PromptInputTools>
        <div className="relative ms-auto flex items-center gap-1">
          {trigger}
          <span role="status" data-slot="send-wait" className="sr-only">
            {onItsWay ? waitLabel : ""}
          </span>
          <ToolbarTip
            label={actionLabel}
            {...(stopAction || onItsWay ? {} : { keys: sendShortcutLabel(sendShortcut) })}
          >
            <PromptInputSubmit
              status={stopAction ? "streaming" : "ready"}
              onStop={() => {
                void liveRef.current.onStop();
                backToText();
              }}
              aria-label={actionLabel}
              {...(onItsWay ? { "aria-busy": true } : {})}
              disabled={actionDisabled && !onItsWay}
              onClick={(e) => {
                if (stopAction) return;
                e.preventDefault();
                void liveRef.current.send();
              }}
            >
              <FadeSwap swapKey={onItsWay ? "wait" : stopAction} className="flex">
                {stopAction ? (
                  <SquareIcon className="fill-current" />
                ) : onItsWay ? (
                  <Spinner />
                ) : (
                  <ArrowUpIcon />
                )}
              </FadeSwap>
            </PromptInputSubmit>
          </ToolbarTip>
        </div>
      </PromptInputFooter>
    ),
    [
      strip,
      trigger,
      capturing,
      variant,
      vision,
      audio,
      hasImages,
      hasAttachments,
      goalOn,
      running,
      compacting,
      busy,
      switches,
      steerMode,
      uploadOriginal,
      direction,
      onItsWay,
      waitLabel,
      selectedSkills,
      actionLabel,
      stopAction,
      actionDisabled,
      sendShortcut,
      skillsOpen,
    ],
  );

  // What answers the message, at the end of the row under the box: the model with its thinking
  // level, in one menu that holds both, then the context gauge.
  const answersNode = useMemo(
    () =>
      models && (hasChangeModel || (hasPickSessionModel && variant === "session")) ? (
        <ModelCatalogSelect
          variant="plain"
          models={models}
          value={modelRef}
          {...(defaultModel !== undefined ? { defaultModel } : {})}
          onChange={hasChangeModel ? stableChangeModel : stablePickSessionModel}
          disabled={busy}
          // The level can change while the Agent works, so the menu opens; the model cannot.
          {...(!hasChangeModel && sessionModelPickerDisabled(status)
            ? { held: S.chat.modelSwitchInSessionHeld }
            : {})}
          {...(hasChangeModel ? { emptyLabel: S.chat.chooseModel } : {})}
          {...(effortSuffix !== undefined ? { suffix: effortSuffix } : {})}
          {...(effortChoices !== null ? { foot: effortChoices } : {})}
        />
      ) : effortChoices !== null ? (
        <Popover>
          <DetailTip name={lockedModelWords} does={S.chat.thinkingLevel}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  data-shorten="6"
                  aria-label={`${lockedModelWords}, ${S.chat.thinkingLevel}`}
                  className="ms-auto max-w-96"
                />
              }
            >
              {lockedModel}
            </PopoverTrigger>
          </DetailTip>
          <PopoverContent side="top" align="end" className="w-auto p-1.5">
            {effortChoices(() => undefined)}
          </PopoverContent>
        </Popover>
      ) : (
        <DetailTip name={lockedModelWords}>
          <span data-shorten="6" className="ms-auto max-w-96">
            {lockedModel}
          </span>
        </DetailTip>
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lockedModel is drawn from the label, the provider and the level listed
    [
      hasChangeModel,
      hasPickSessionModel,
      models,
      variant,
      modelRef,
      defaultModel,
      stableChangeModel,
      stablePickSessionModel,
      busy,
      status,
      effortSuffix,
      effortChoices,
      lockedModelLabel,
    ],
  );

  const rowStands = useRowStands(detailsRead);
  // What gives way as the row narrows, one step each (`data-leave`, `data-shorten`): the machine's
  // word, the Agent's, the permission's, the thinking level, the model's family; the folder is then
  // cut to some eight letters and after that left to its icon. The model's own name goes after
  // that, then the word for a machine out of reach; the gauge never does.
  const detailsNode = useMemo(
    () => (
      <PromptInputDetails
        aria-busy={!rowStands || undefined}
        className={cn(
          "transition-[opacity,visibility] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
          !rowStands && "invisible opacity-0",
        )}
      >
        {details}
        <PermissionSelect
          approvalMode={approvalMode}
          approvalModes={approvalModes}
          sandbox={sandbox}
          onChange={(mode) => liveRef.current.onChangePermission(mode)}
          disabled={modeSaving}
          direction={direction}
          machineId={machineId}
          {...(onReadPermission ? { onReadAgain: onReadPermission } : {})}
        />
        {answersNode}
        {gaugeNode}
      </PromptInputDetails>
    ),
    [
      rowStands,
      details,
      approvalMode,
      approvalModes,
      sandbox,
      modeSaving,
      direction,
      machineId,
      onReadPermission,
      answersNode,
      gaugeNode,
    ],
  );

  const skillPickerNode = useMemo(
    () => (
      <SkillPicker
        open={skillsOpen}
        onOpenChange={(open, details) => {
          // A press on the subagent's own button closes the list by itself, not once more here: as
          // a press outside it, or as the focus going there.
          const { event } = details;
          const to = event instanceof FocusEvent ? event.relatedTarget : event.target;
          if (!open && variant !== "session" && plusRef.current?.contains(to as Node | null))
            return;
          setSkillsOpen(open);
        }}
        anchor={plusRef}
        returnFocus={textareaRef}
        skills={skills}
        selected={selectedSkills}
        onToggle={(name) => liveRef.current.toggleSkill(name)}
        direction={direction}
      />
    ),
    [skillsOpen, variant, skills, selectedSkills, direction],
  );

  const expandNode = useMemo(
    () => (
      <ToolbarTip
        label={expanded ? kitStrings.collapseInput : kitStrings.expandInput}
        {...(expanded ? { keys: "Esc" } : {})}
      >
        <PromptInputExpand />
      </ToolbarTip>
    ),
    [expanded, kitStrings],
  );

  const pendingFillDialog = useMemo(
    () => (
      <AlertDialog
        open={pendingFill !== null}
        onOpenChange={(open) => {
          if (!open) setPendingFill(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {clearingFill ? S.chat.clearTypedTitle : S.chat.replaceTypedTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {clearingFill ? S.chat.clearTypedBody : S.chat.replaceTypedBody}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingFill !== null)
                  liveRef.current.applyFill(pendingFill.prompt, pendingFill.pinnedSkills);
                setPendingFill(null);
              }}
            >
              {clearingFill ? S.chat.clearTyped : S.chat.replaceTyped}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
    [pendingFill, clearingFill],
  );

  return (
    <div ref={rootRef} className="relative">
      {dropZoneNode}
      {modelPickerNode}
      {alertsBandNode}

      {/* The hidden inputs behind the "+" menu's upload entries: kept mounted here (outside the
          menu, which unmounts its items on select) and clicked by those entries. The file picker
          has no `accept` — an attachment can be any type, the model reads it from disk. A FileUpload
          root here would claim the drops the chat column's drop zone handles. */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={onPickFiles}
      />
      <input
        ref={attachmentInputRef}
        type="file"
        multiple
        disabled={goalOn}
        className="hidden"
        onChange={onPickAttachments}
      />

      {/* The box: the kit's PromptInput, one line until its content needs more (see the head of
          this file). The editor and the cover share one grid cell, so the box keeps the editor's
          size under a cover; the editor stays mounted (laid out, not drawn, inert), keeping what
          was typed, staged or picked. */}
      <div className="@container/composer">
        <div data-slot="composer" {...(covered ? { "data-covered": "" } : {})} className="grid">
          <div
            ref={editorRef}
            inert={covered}
            className={cn("col-start-1 row-start-1 min-w-0", covered && "invisible")}
          >
            <PromptInput
              // Files are this composer's own (images and attachments above); the kit's staging
              // takes none, so a paste or drop it sees adds nothing twice. A subagent's box, which
              // takes text only, says so when a file is dropped on it.
              accept={TEXT_ONLY_BOX.accept}
              onFilesRejected={variant === "session" ? undefined : TEXT_ONLY_BOX.onFilesRejected}
              onSubmit={() => {}}
              variant="raised"
              // Dictation needs the row under the text for its meter and its words.
              inline={!dictation.active && !tallDraft}
              expanded={expanded}
              onExpandedChange={setExpanded}
              defaultHasText={text.trim() !== ""}
            >
              {commandLists}
              {headerChipsNode}
              <PromptInputBody>
                <PromptInputTextarea
                  ref={textareaRef}
                  value={text}
                  hints={hints}
                  {...(resizableDraft
                    ? {
                        "aria-keyshortcuts": "Alt+Shift+ArrowUp Alt+Shift+ArrowDown",
                        "aria-description": S.chat.resizeDraft,
                      }
                    : {})}
                  className="text-base"
                  onChange={(e) => {
                    let value = e.target.value;
                    let caretNow = e.target.selectionStart ?? value.length;
                    // Typing the separator or pasting a complete command selects the mode and
                    // leaves its body editable. Other slash commands and running-task steering
                    // keep their input.
                    const prefix = /^(\/[a-z][a-z0-9-]*)(\s+)/.exec(value);
                    const mode =
                      prefix && commands.find((item) => item.cmd === prefix[1])?.modeName;
                    if (mode && switches && prefix) {
                      if (!switches.on.includes(mode)) switches.onChange([...switches.on, mode]);
                      value = value.slice(prefix[0].length);
                      caretNow = Math.max(0, caretNow - prefix[0].length);
                    }
                    setText(value);
                    onTextChange?.(value, editedAt.current);
                    editedAt.current = undefined;
                    // Caret state only drives slash matching: skip state updates when no `/` is present.
                    if (value.includes("/")) {
                      setCaret(caretNow);
                      setSlashIndex(0);
                      setSlashDismissed((d) => {
                        if (d === null) return null;
                        const m = matchSlash(value, caretNow);
                        return m && m.start === d ? d : null;
                      });
                    } else {
                      setCaret((prev) => (prev === 0 ? prev : 0));
                      setSlashDismissed((d) => (d === null ? null : null));
                    }
                  }}
                  // Cursor movement (arrow keys/click) syncs to caret only when `/` is present.
                  onSelect={(e) => {
                    if (textRef.current.includes("/"))
                      setCaret(e.currentTarget.selectionStart ?? 0);
                  }}
                  {...outside.composition}
                  onKeyDown={onKeyDown}
                  sends={sends}
                  onPaste={onPaste}
                />
              </PromptInputBody>
              {/* A list over the text takes the corner's room, and closes before the box does. */}
              {!commandLists && expandNode}
              {footerNode}
            </PromptInput>
          </div>
          <div
            ref={coverRef}
            data-slot="cover"
            role="status"
            onFocus={coverFocus.onFocus}
            onBlur={coverFocus.onBlur}
            tabIndex={covered ? -1 : undefined}
            className={cn(
              "col-start-1 row-start-1 flex min-w-0 items-center justify-center rounded-3xl focus:outline-none",
              covered ? "bg-muted px-4 py-3" : "pointer-events-none",
            )}
          >
            {covered && coverNode}
          </div>
        </div>
        {detailsNode}
      </div>
      {skillPickerNode}
      {pendingFillDialog}
    </div>
  );
}
