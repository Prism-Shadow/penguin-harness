/**
 * Agent settings page "Memory" tab, composed as a settings page: the switch as a settings row
 * (FeatureSwitch) and the template Alert; then one Section per scope — user memory first (read
 * by every Session), then one per Workspace (its `.workspace` path as the description, newest
 * activity first) — whose title folds it (Collapsible), whose header action is Add with a menu
 * of Export and Import, and whose content is an ItemGroup of memories: each Item its title,
 * description and a MetaLine of facts, with View beside a row DropdownMenu (Edit, Delete). The
 * prompts close the tab as a FieldSet. A memory or a kept file opens in a Sheet (a bottom Drawer
 * on a phone): its facts as a MetaLine, the Markdown or the CodeBlock, and the files it keeps.
 *
 * A memory's content is the model's document, so per-file editing stays out of the tab: both
 * "edit" and each scope header's "add" open a bridge modal first — a text field and a live
 * preview of the generated prompt, the same shape as the skill import modal — and then jump to
 * a new chat with this Agent and the prompt as the prefilled draft (the same draft-cache
 * route). For a Workspace scope the draft also pins that Workspace, so the Session is injected
 * with the very index it is about to change. Deleting confirms first and also drops the file's
 * MEMORY.md index lines (server-side).
 *
 * A memory may keep files — the scripts it describes — in a folder of its name. Its row counts
 * them, and its view shows them under the Markdown, each opening read-only as code with line
 * numbers and deletable on its own; deleting the memory deletes its folder. A file is the Agent's
 * code, so it has no edit bridge: the Agent changes it in a chat like any other file. Files in a
 * folder no memory keeps are listed apart, under a note, so nothing on disk is hidden.
 *
 * A whole group moves in one piece, though: each header's menu carries export and import (and
 * the owner may drop an exported zip on the group, through the kit's FileUpload), following
 * the Agent State snapshot's split — any member may download a group, only the owner may write
 * one back. Import defaults to the mode that loses nothing, and the two that do not are held
 * behind a confirmation naming the memories at stake.
 *
 * The switch writes immediately rather than joining a tab-level Save, so turning Memory off
 * never drags an unrelated half-finished edit along with it. Off keeps every file and this tab
 * fully usable; it only stops Memory from entering the context and from preparing directories
 * for new Sessions.
 *
 * The two prompts are one typed form (the settings commit model): Save is live only while one
 * of them differs from the stored text, Reset puts the stored text back, and leaving the tab
 * with unsaved edits asks first. A reload of the tab's data moves what they are compared with
 * and keeps what is being typed.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
  type ReactNode,
} from "react";

import type {
  MemoryFileInfo,
  MemoryFolderFile,
  MemoryImportMode,
  MemoryScopeInfo,
} from "@prismshadow/penguin-library-agent/types";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CopyButton,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DropdownMenuItem,
  Empty,
  EmptyDescription,
  EmptyHeader,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FileUpload,
  FileUploadOverlay,
  InfoPopover,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Markdown,
  MetaLine,
  MetaLineItem,
  RadioGroup,
  RadioGroupItem,
  Section,
  SectionAction,
  SectionContent,
  SectionDescription,
  SectionHeader,
  SectionTitle,
  Separator,
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
  cn,
  useFileUpload,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  EyeIcon,
  FileCodeIcon,
  PaperclipIcon,
  PenLineIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UploadIcon,
} from "lucide-react";
import { toastError, toastSuccess, useFormDraft } from "@prismshadow/penguin-ui";

import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  formatBytes,
  formatRelativeDate,
  useAuth,
  useLocale,
  useProject,
  agentKey,
  useAgentLocation,
  toastApiError,
  downloadArchive,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import { ConfirmDialog, HelpFold, IconAction, Loading } from "./kit-parts";
import {
  FeatureSwitch,
  PlaceholderList,
  PromptActions,
  PromptField,
  PromptFieldSet,
  TemplateNotice,
} from "./prompt-injection-controls";
import { RowMenu } from "./row-menu";
import { buildMemoryAddPrompt, buildMemoryEditPrompt } from "./memory-chat-prompts";
import {
  MemoryDocumentError,
  importConfirmPlan,
  memoryUploadOf,
  type MemoryImportPlan,
  type MemoryUpload,
} from "./memory-transfer";

/** A Markdown file's body without its YAML frontmatter, which the row already says. */
function bodyWithoutFrontmatter(text: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return match === null ? text : text.slice(match[0].length);
}

/**
 * A file name's extension, which the kit's highlighter takes as a language (`ts`, `md`, `py`,
 * `json`…); one it does not know renders as plain text.
 */
function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1) : "text";
}

/** One kept file as code, highlighted by its extension's language, with line numbers, wrapped. */
function KeptFileCode({ path, code }: { path: string; code: string }) {
  const lines = useHighlightedCode(code, extensionOf(path));
  return (
    <CodeBlock>
      <CodeBlockContent wrap lineNumbers className="text-xs">
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** The bottom sheet's two heights on a phone: browsing (half), reading (full). */
const SNAP_POINTS = [0.5, 1] as const;
type SheetSnap = (typeof SNAP_POINTS)[number];

/** Same breakpoint as the chat page's panels: \u22651024px the view opens as a side Drawer, below it as a bottom Sheet. */
const DESKTOP_QUERY = "(min-width: 1024px)";

/**
 * Collapsed scope keys, persisted per user \u00d7 Project \u00d7 Agent (localStorage, same conventions as
 * the chat draft cache: userId in the key against cross-account leaks, tolerant reads, silent
 * best-effort writes). Only collapsed keys are stored, so new scopes start expanded.
 */
const collapsedStoreKey = (userId: string, projectId: string, agentId: string): string =>
  `penguin.memoryCollapsed.${userId}.${projectId}.${agentId}`;

function readCollapsedScopes(key: string | null): Set<string> {
  if (!key) return new Set();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((s): s is string => typeof s === "string"));
  } catch {
    return new Set();
  }
}

function writeCollapsedScopes(key: string | null, collapsed: ReadonlySet<string>): void {
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify([...collapsed]));
  } catch {
    // Quota / private browsing: the collapse state just won't survive the visit.
  }
}

/** One scope group as the tab renders it: the overview entry plus its listed files. */
interface ScopeGroup {
  scope: MemoryScopeInfo;
  files: MemoryFileInfo[];
  /** Files in folders no memory keeps. */
  orphanFiles: MemoryFolderFile[];
}

/** The two memory prompts as one draft: the always-injected half and the Workspace addendum. */
interface MemoryPrompts {
  prompt: string;
  workspace: string;
}

/** The prompts' baseline until the stored ones arrive. */
const NO_PROMPTS: MemoryPrompts = { prompt: "", workspace: "" };

/** A memory selected for an action (edit modal). */
interface Selected {
  scope: MemoryScopeInfo;
  file: MemoryFileInfo;
}

/** A file kept in a folder, with the memory that keeps it (null for a folder no memory keeps). */
interface SelectedFile {
  scope: MemoryScopeInfo;
  file: MemoryFolderFile;
  topic: MemoryFileInfo | null;
}

/** What the view panel shows, and what a delete confirmation is about: a memory, or one kept file. */
type Target = ({ kind: "topic" } & Selected) | ({ kind: "file" } & SelectedFile);

export function MemoryTab({
  agentId,
  onConfigChanged,
}: {
  agentId: string;
  /** Config writes happen here directly, so the settings page must refetch its own copy — otherwise a later Prompt-tab save from stale data would silently revert them (e.g. the inserted placeholder). */
  onConfigChanged?: () => void;
}) {
  const { openAiChat } = useAiBridge();
  const { locale } = useLocale();
  const userId = useAuth().user?.userId ?? null;
  const { currentProject, reloadAgents: reloadHere } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** The machine the Agent lives on, where its memory is; null for this server. */
  const machineId = useAgentLocation();
  /** This server's Agent list carries the counts a write here moves; a machine's is read where it is shown. */
  const reloadAgents = () => (machineId === null ? reloadHere() : Promise.resolve());
  // Import writes a whole group at once, so it follows the Agent State snapshot's owner gate;
  // the server enforces it either way, this only keeps the control out of a member's reach.
  const isOwner = currentProject?.role === "owner";

  const [enabled, setEnabled] = useState(true);
  const [templateHasMemory, setTemplateHasMemory] = useState(true);
  const [memoryDir, setMemoryDir] = useState("");
  const [groups, setGroups] = useState<ScopeGroup[] | null>(null);
  // Tab-level error is the initial load failure only; actions report via toast.
  const [error, setError] = useState<ReactNode>(null);
  const [switchBusy, setSwitchBusy] = useState(false);
  const collapseKey =
    userId && projectId ? collapsedStoreKey(userId, projectId, agentKey(machineId, agentId)) : null;
  const [collapsed, setCollapsed] = useState<Set<string>>(() => readCollapsedScopes(collapseKey));
  /** The prompts as last loaded or saved: what the draft below is compared with. */
  const [storedPrompts, setStoredPrompts] = useState<MemoryPrompts | null>(null);
  // Compared exactly: whitespace is part of a prompt.
  const prompts = useFormDraft(storedPrompts ?? NO_PROMPTS);
  const [savingPrompts, setSavingPrompts] = useState(false);
  const formId = useId();
  const mainPromptRef = useRef<HTMLTextAreaElement>(null);
  const workspacePromptRef = useRef<HTMLTextAreaElement>(null);
  // Chip clicks steal focus, so track the last-focused prompt field instead of the current one.
  const [lastPromptField, setLastPromptField] = useState<"main" | "workspace">("main");
  // Open flag and content are separate: the Sheet animates out on close, and nulling the
  // content with it would empty the panel mid-exit. The stale content is simply kept.
  const [viewOpen, setViewOpen] = useState(false);
  const [viewing, setViewing] = useState<(Target & { content: string }) | null>(null);
  const [editing, setEditing] = useState<Selected | null>(null);
  const [editRequirement, setEditRequirement] = useState("");
  const [adding, setAdding] = useState<MemoryScopeInfo | null>(null);
  const [addContent, setAddContent] = useState("");
  /** Open chat was pressed with nothing to remember; cleared as soon as something is typed. */
  const [addMissing, setAddMissing] = useState(false);
  // A picked document waiting for its mode, then the plan the user is being asked to confirm.
  const [importing, setImporting] = useState<{
    scope: MemoryScopeInfo;
    fileName: string;
    upload: MemoryUpload;
  } | null>(null);
  const [importMode, setImportMode] = useState<MemoryImportMode>("skip");
  const [importPlan, setImportPlan] = useState<MemoryImportPlan | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [removing, setRemoving] = useState<Target | null>(null);
  // ≥1024px the view opens as a right Drawer, below as a bottom Sheet — same live-updating
  // breakpoint as the chat page's panels; the two are mounted mutually exclusively.
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>(0.5);

  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // The collapse state follows its storage slot (login/project switches swap the key in place).
  useEffect(() => {
    setCollapsed(readCollapsedScopes(collapseKey));
  }, [collapseKey]);

  const toggleCollapsed = (scopeKey: string) => {
    const next = new Set(collapsed);
    if (!next.delete(scopeKey)) next.add(scopeKey);
    writeCollapsedScopes(collapseKey, next);
    setCollapsed(next);
  };

  // A read after a change refreshes in place: the groups on screen stay until the answer
  // replaces them, so a delete or an import never drops the tab back to its wait.
  const load = useCallback(async () => {
    if (!projectId || !agentId) return;
    setError(null);
    try {
      const [overview, configView] = await Promise.all([
        api.getMemoryOverview(projectId, agentId, machineId),
        api.getAgentConfig(projectId, agentId, machineId),
      ]);
      // A clean draft follows the stored prompts; one being typed keeps its text.
      setStoredPrompts({
        prompt: configView.config.memory.prompt,
        workspace: configView.config.memory.workspacePrompt,
      });
      setEnabled(overview.enabled);
      setTemplateHasMemory(overview.templateHasMemory);
      setMemoryDir(overview.memoryDir);
      // Stored collapse keys for scopes that no longer exist are pruned on sight, so the
      // entry doesn't linger forever in localStorage.
      const live = new Set(overview.scopes.map((s) => s.scopeKey));
      setCollapsed((prev) => {
        const next = new Set([...prev].filter((k) => live.has(k)));
        if (next.size === prev.size) return prev;
        writeCollapsedScopes(collapseKey, next);
        return next;
      });
      // Files are the source of truth and each scope is one request; fetch them in parallel.
      setGroups(
        await Promise.all(
          overview.scopes.map(async (scope) => {
            try {
              const listed = await api.getMemoryFiles(
                projectId,
                agentId,
                scope.scopeKey,
                machineId,
              );
              return { scope, files: listed.files, orphanFiles: listed.orphanFiles };
            } catch {
              // One unreadable scope (bad hand-made directory name, raced delete) must not
              // blank the whole tab; it lists as an empty group instead.
              return { scope, files: [], orphanFiles: [] };
            }
          }),
        ),
      );
    } catch (e) {
      setError(failureNode(e, { what: "an Agent's memory could not be loaded" }));
    }
  }, [projectId, agentId, machineId, collapseKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleEnabled = async (next: boolean) => {
    if (!projectId) return;
    setSwitchBusy(true);
    try {
      const res = await api.putAgentConfig(
        projectId,
        agentId,
        { config: { memory: { enabled: next } } },
        machineId,
      );
      setEnabled(res.config.memory.enabled);
      toastSuccess(S.agent.savedTakesEffect);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    } finally {
      setSwitchBusy(false);
    }
  };

  /** The explicit adoption path for an agent whose template predates Memory: one idempotent config write. */
  const insertPlaceholder = async () => {
    if (!projectId) return;
    try {
      const overview = await api.insertMemoryPlaceholder(projectId, agentId, machineId);
      setTemplateHasMemory(overview.templateHasMemory);
      toastSuccess(S.memory.insertPlaceholderDone);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Same contract as the Prompt tab's inserter: execCommand keeps the textarea's native undo stack, with a state-splice fallback. */
  const insertPromptToken = (
    ref: RefObject<HTMLTextAreaElement | null>,
    value: string,
    setValue: (next: string) => void,
    token: string,
  ) => {
    const el = ref.current;
    if (el) {
      el.focus();
      const inserted = document.execCommand?.("insertText", false, token);
      if (inserted) return; // onChange updates state from e.target.value
    }
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    setValue(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const caret = start + token.length;
      el.setSelectionRange(caret, caret);
    });
  };

  /** Saves both memory prompts through the ordinary config write; a refusal keeps them as typed. */
  const savePrompts = async () => {
    if (!projectId || !prompts.dirty || savingPrompts) return;
    setSavingPrompts(true);
    try {
      const res = await api.putAgentConfig(
        projectId,
        agentId,
        {
          config: {
            memory: { prompt: prompts.draft.prompt, workspacePrompt: prompts.draft.workspace },
          },
        },
        machineId,
      );
      const stored = {
        prompt: res.config.memory.prompt,
        workspace: res.config.memory.workspacePrompt,
      };
      setStoredPrompts(stored);
      prompts.adopt(stored);
      toastSuccess(S.agent.savedTakesEffect);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    } finally {
      setSavingPrompts(false);
    }
  };

  const openView = async (scope: MemoryScopeInfo, file: MemoryFileInfo) => {
    if (!projectId) return;
    try {
      const res = await api.getMemoryFile(projectId, agentId, scope.scopeKey, file.name, machineId);
      setSheetSnap(0.5); // Every mobile open starts at the browsing height, like the chat panels.
      setViewing({ kind: "topic", scope, file: res.file, content: res.content });
      setViewOpen(true);
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Opens one kept file as code, in the same panel; from a memory's view, Back returns to it. */
  const openFileView = async (
    scope: MemoryScopeInfo,
    file: MemoryFolderFile,
    topic: MemoryFileInfo | null,
  ) => {
    if (!projectId) return;
    try {
      // The one file route answers a kept file's path as well as a topic's name.
      const res = await api.getMemoryFile(projectId, agentId, scope.scopeKey, file.path, machineId);
      if (!viewOpen) setSheetSnap(0.5);
      const read = { path: file.path, size: res.file.size, modifiedAt: res.file.modifiedAt };
      setViewing({ kind: "file", scope, file: read, topic, content: res.content });
      setViewOpen(true);
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Absolute path of a memory or of a file it keeps: `name` for a memory, `path` for a kept file. */
  const memoryFilePath = (scope: MemoryScopeInfo, scopePath: string) =>
    `${memoryDir}/${scope.scopeKey}/${scopePath}`;

  /** Opens the edit modal (closing the view panel if it is up): requirement field + prompt preview, then the chat jump. */
  const openEditor = (scope: MemoryScopeInfo, file: MemoryFileInfo) => {
    setViewOpen(false);
    setEditRequirement("");
    setEditing({ scope, file });
  };

  const editPrompt = editing ? buildMemoryEditPrompt(editing.file.title, editRequirement) : "";

  /**
   * The bridge-to-chat jump shared by edit and add: the AI bridge prefills the draft with the
   * prompt and pins this Agent — and for a Workspace scope pins that Workspace too, so the
   * Session reads the very index it is about to change.
   */
  const openChatWithDraft = (text: string, workspacePath: string | undefined) => {
    openAiChat({
      agentId,
      text,
      ...(workspacePath !== undefined ? { workspace: workspacePath } : {}),
      machineId,
    });
  };

  const openEditChat = () => {
    if (editing) openChatWithDraft(editPrompt, editing.scope.workspacePath);
  };

  /** Opens the add modal for one scope: content empty; Copy waits for it, Open chat checks it. */
  const openAdd = (scope: MemoryScopeInfo) => {
    setAddContent("");
    setAddMissing(false);
    setAdding(scope);
  };

  const addPrompt = adding ? buildMemoryAddPrompt(adding.kind, addContent) : "";

  const addError = addMissing && addContent.trim() === "";
  const openAddChat = () => {
    if (!adding) return;
    if (addContent.trim() === "") {
      // Checked on the press (the kit's Forms pattern): said under the field, caret in it.
      setAddMissing(true);
      document.getElementById(`${formId}-add`)?.focus();
      return;
    }
    openChatWithDraft(addPrompt, adding.workspacePath);
  };

  /** Downloads one group's folder as a zip (the shared archive download: a failure is a toast, never a saved error body). */
  const exportScope = async (scope: MemoryScopeInfo) => {
    if (!projectId) return;
    try {
      await downloadArchive(
        api.memoryScopeArchiveUrl(projectId, agentId, scope.scopeKey, machineId),
        `${agentId}-${scope.scopeKey}-memory`,
      );
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Reads the picked file and opens the import modal; a file that is neither a zip nor a document never gets that far. */
  const pickImport = async (scope: MemoryScopeInfo, file: File) => {
    try {
      const upload = memoryUploadOf(new Uint8Array(await file.arrayBuffer()));
      setImportMode("skip");
      setImporting({ scope, fileName: file.name, upload });
    } catch (e) {
      toastError(e instanceof MemoryDocumentError ? e.message : S.memory.importInvalidFile);
    }
  };

  /**
   * Sends the import. Without `confirm`, one that would destroy something comes back refused,
   * naming what is at stake: that opens the confirmation, whose button sends it again confirmed.
   */
  const runImport = async (confirm: boolean) => {
    if (!projectId || !importing) return;
    setImportBusy(true);
    try {
      const res = await api.importMemoryScope(
        projectId,
        agentId,
        importing.scope.scopeKey,
        { mode: importMode, confirm, ...importing.upload },
        machineId,
      );
      const touched = res.added.length + res.overwritten.length + res.removed.length;
      if (touched === 0) toastSuccess(S.memory.importNothingNew);
      else
        toastSuccess(
          S.memory.importDone(res.added.length, res.overwritten.length, res.removed.length),
        );
      setImportPlan(null);
      setImporting(null);
      await load();
      // The agent card's memory count changed; refresh the list provider too.
      void reloadAgents();
    } catch (e) {
      const plan = confirm ? null : importConfirmPlan(e);
      if (plan !== null) setImportPlan(plan);
      else toastApiError(e);
    } finally {
      setImportBusy(false);
    }
  };

  const confirmRemove = async () => {
    if (!projectId || !removing) return;
    const target = removing;
    setRemoving(null);
    try {
      if (target.kind === "topic") {
        await api.deleteMemoryFile(
          projectId,
          agentId,
          target.scope.scopeKey,
          target.file.name,
          machineId,
        );
      } else {
        await api.deleteMemoryFile(
          projectId,
          agentId,
          target.scope.scopeKey,
          target.file.path,
          machineId,
        );
      }
      toastSuccess(S.memory.deleteDone);
      if (viewing !== null && viewOpen) {
        if (target.kind === "topic") {
          // The memory took its folder along: neither it nor a file it kept is left to show.
          const shown = viewing.kind === "topic" ? viewing.file : viewing.topic;
          if (shown?.name === target.file.name) setViewOpen(false);
        } else if (viewing.kind === "file" && viewing.file.path === target.file.path) {
          // Back to the memory that kept it, whose file list just lost a row.
          if (viewing.topic) void openView(viewing.scope, viewing.topic);
          else setViewOpen(false);
        } else if (viewing.kind === "topic" && target.topic?.name === viewing.file.name) {
          void openView(viewing.scope, viewing.file);
        }
      }
      await load();
      // The agent card's memory count changed; refresh the list provider too.
      void reloadAgents();
    } catch (e) {
      toastApiError(e);
    }
  };

  if (error)
    return (
      <Alert variant="destructive">
        <TriangleAlertIcon aria-hidden />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );

  const scopeTitle = (scope: MemoryScopeInfo): string =>
    scope.kind === "user"
      ? S.memory.userScope
      : (scope.workspacePath?.split(/[\\/]/).filter(Boolean).at(-1) ?? scope.scopeKey);

  /** Rows of a list, ruled between them, in the kit's bordered list frame. */
  const ruled = (rows: ReactNode[], label: string) => (
    <ItemGroup className="rounded-xl border" aria-label={label}>
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <ItemSeparator />}
          {row}
        </Fragment>
      ))}
    </ItemGroup>
  );

  // A memory's title is its file's identifier, so it keeps the code face. Its facts — when it
  // changed, and how many files it keeps — are one MetaLine under the description. View is the
  // row's own action; Edit and Delete wait in its menu.
  const fileRow = (scope: MemoryScopeInfo, file: MemoryFileInfo) => (
    <Item key={file.name} size="sm">
      <ItemContent className="min-w-0">
        <ItemTitle className="font-mono text-xs break-all">{file.title}</ItemTitle>
        {file.description ? <ItemDescription>{file.description}</ItemDescription> : null}
        <MetaLine className="text-xs text-muted-foreground">
          <MetaLineItem className="tabular-nums">
            {file.updatedAt ?? formatRelativeDate(file.modifiedAt, locale)}
          </MetaLineItem>
          {file.files.length > 0 && (
            <MetaLineItem className="gap-1 tabular-nums">
              <PaperclipIcon aria-hidden className="size-3.5" />
              {S.memory.fileCount(file.files.length)}
            </MetaLineItem>
          )}
        </MetaLine>
      </ItemContent>
      <ItemActions className="gap-1">
        <IconAction
          icon={EyeIcon}
          label={`${S.memory.view} ${file.title}`}
          onClick={() => void openView(scope, file)}
        />
        <RowMenu label={S.memory.rowActions(file.title)}>
          <DropdownMenuItem onClick={() => openEditor(scope, file)}>
            <PenLineIcon aria-hidden />
            {S.memory.edit}
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setRemoving({ kind: "topic", scope, file })}
          >
            <Trash2Icon aria-hidden />
            {S.memory.delete}
          </DropdownMenuItem>
        </RowMenu>
      </ItemActions>
    </Item>
  );

  /** One kept file's row: its path, size and date, then View, and Delete in the menu — no Edit, it is the Agent's code. */
  const keptRow = (
    scope: MemoryScopeInfo,
    file: MemoryFolderFile,
    topic: MemoryFileInfo | null,
  ) => (
    <Item key={file.path} size="sm">
      <ItemMedia variant="icon" className="text-muted-foreground">
        <FileCodeIcon aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="font-mono text-xs break-all">{file.path}</ItemTitle>
        <MetaLine className="text-xs text-muted-foreground tabular-nums">
          <MetaLineItem>{formatBytes(file.size)}</MetaLineItem>
          <MetaLineItem>{formatRelativeDate(file.modifiedAt, locale)}</MetaLineItem>
        </MetaLine>
      </ItemContent>
      <ItemActions className="gap-1">
        <IconAction
          icon={EyeIcon}
          label={`${S.memory.view} ${file.path}`}
          onClick={() => void openFileView(scope, file, topic)}
        />
        <RowMenu label={S.memory.rowActions(file.path)}>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setRemoving({ kind: "file", scope, file, topic })}
          >
            <Trash2Icon aria-hidden />
            {S.memory.delete}
          </DropdownMenuItem>
        </RowMenu>
      </ItemActions>
    </Item>
  );

  /** A titled run of kept files: the title with its "?" (and a count), then the files' list. */
  const fileSection = (
    title: string,
    hint: string,
    rows: ReactNode[],
    count?: number,
  ) => (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />} className="gap-1.5 text-sm">
          {title}
          <InfoPopover subject={title}>{hint}</InfoPopover>
          {count !== undefined && (
            <Badge variant="secondary" className="tabular-nums">
              {count}
            </Badge>
          )}
        </SectionTitle>
      </SectionHeader>
      <SectionContent>{ruled(rows, title)}</SectionContent>
    </Section>
  );

  /** One scope as a section: a folding title with the count, the group's actions, then its memories. */
  const scopeSection = ({ scope, files, orphanFiles }: ScopeGroup) => {
    const open = !collapsed.has(scope.scopeKey);
    const title = scopeTitle(scope);
    const section = (
      <Collapsible
        open={open}
        onOpenChange={() => toggleCollapsed(scope.scopeKey)}
        render={<Section />}
      >
        <SectionHeader>
          <SectionTitle render={<h2 />} className="min-w-0">
            {/* The title folds the group; the group's own actions sit beside it, outside the
                toggle, since a button cannot hold another. */}
            <CollapsibleTrigger
              render={<Button variant="ghost" size="sm" className="-ms-2 min-w-0 max-w-full" />}
            >
              <ChevronRightIcon
                aria-hidden
                className={cn("motion-chevron text-muted-foreground", open && "rotate-90")}
              />
              <span className="min-w-0 truncate">{title}</span>
              <Badge variant="secondary" className="tabular-nums">
                <span aria-hidden>{files.length}</span>
                <span className="sr-only">{S.memory.itemCount(files.length)}</span>
              </Badge>
            </CollapsibleTrigger>
          </SectionTitle>
          {scope.kind === "workspace" && scope.workspacePath !== undefined && (
            <SectionDescription className="font-mono text-xs break-all">
              {scope.workspacePath}
            </SectionDescription>
          )}
          <SectionAction className="gap-1">
            <Button
              size="sm"
              variant="outline"
              aria-label={S.memory.addScopeLabel(title)}
              onClick={() => openAdd(scope)}
            >
              <PlusIcon aria-hidden />
              {S.memory.add}
            </Button>
            {/* Whole-group transfer: export for any member, import for the owner. */}
            <RowMenu label={S.memory.rowActions(title)}>
              <DropdownMenuItem
                aria-label={S.memory.exportScopeLabel(title)}
                aria-description={S.memory.exportScopeHint}
                className="items-start"
                onClick={() => void exportScope(scope)}
              >
                <DownloadIcon aria-hidden className="mt-0.5" />
                <MenuItemText label={S.memory.exportScope} hint={S.memory.exportScopeHint} />
              </DropdownMenuItem>
              {isOwner && <ImportMenuItem label={S.memory.importScopeLabel(title)} />}
            </RowMenu>
          </SectionAction>
        </SectionHeader>
        <CollapsibleContent render={<SectionContent />} className="flex flex-col gap-4">
          {files.length === 0 && orphanFiles.length === 0 ? (
            <Empty className="rounded-xl border p-6">
              <EmptyHeader>
                <EmptyDescription>
                  {scope.kind === "user" ? S.memory.emptyUserScope : S.memory.emptyScope}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              {files.length > 0 &&
                ruled(
                  files.map((file) => fileRow(scope, file)),
                  title,
                )}
              {orphanFiles.length > 0 &&
                fileSection(
                  S.memory.orphanFiles,
                  S.memory.orphanFilesHint,
                  orphanFiles.map((file) => keptRow(scope, file, null)),
                )}
            </>
          )}
        </CollapsibleContent>
      </Collapsible>
    );
    // The owner may drop an exported zip on the group to import it; the menu's Import browses
    // for one. Either way the import dialog asks what to do with names the group already has.
    return isOwner ? (
      <FileUpload
        key={scope.scopeKey}
        accept=".zip,application/zip,.json,application/json"
        value={[]}
        onValueChange={(picked) => {
          const file = picked[0];
          if (file !== undefined) void pickImport(scope, file);
        }}
        onFileReject={() => toastError(S.memory.importInvalidFile)}
      >
        {section}
        <FileUploadOverlay variant="frame" title={S.memory.importScopeLabel(title)} />
      </FileUpload>
    ) : (
      <Fragment key={scope.scopeKey}>{section}</Fragment>
    );
  };

  /**
   * Metadata + body of what is in view, shared by the side sheet and the bottom drawer: a
   * memory's facts and Markdown with its frontmatter stripped, then the files it keeps; or one
   * kept file's facts, its absolute path, and its code with line numbers.
   */
  const viewMeta =
    viewing &&
    (viewing.kind === "topic" ? (
      <>
        <MetaLine className="text-xs text-muted-foreground tabular-nums">
          <MetaLineItem>
            {viewing.file.updatedAt ?? formatRelativeDate(viewing.file.modifiedAt, locale)}
          </MetaLineItem>
          {viewing.file.files.length > 0 && (
            <MetaLineItem>{S.memory.fileCount(viewing.file.files.length)}</MetaLineItem>
          )}
        </MetaLine>
        {viewing.file.description && (
          <p className="text-sm text-muted-foreground">{viewing.file.description}</p>
        )}
        <Separator />
        <Markdown className="text-sm">{bodyWithoutFrontmatter(viewing.content)}</Markdown>
        {viewing.file.files.length > 0 &&
          fileSection(
            S.memory.keptFiles,
            S.memory.keptFilesHint,
            viewing.file.files.map((file) => keptRow(viewing.scope, file, viewing.file)),
            viewing.file.files.length,
          )}
      </>
    ) : (
      <>
        <MetaLine className="text-xs text-muted-foreground tabular-nums">
          <MetaLineItem>{formatBytes(viewing.file.size)}</MetaLineItem>
          <MetaLineItem>{formatRelativeDate(viewing.file.modifiedAt, locale)}</MetaLineItem>
        </MetaLine>
        <p className="font-mono text-xs break-all text-muted-foreground">
          {memoryFilePath(viewing.scope, viewing.file.path)}
        </p>
        <KeptFileCode path={viewing.file.path} code={viewing.content} />
      </>
    ));

  const viewActions = viewing && (
    <>
      {viewing.kind === "topic" ? (
        <Button variant="outline" onClick={() => openEditor(viewing.scope, viewing.file)}>
          <PenLineIcon aria-hidden />
          {S.memory.edit}
        </Button>
      ) : (
        viewing.topic && (
          <Button
            variant="outline"
            className="sm:mr-auto"
            onClick={() => viewing.topic && void openView(viewing.scope, viewing.topic)}
          >
            <ArrowLeftIcon aria-hidden />
            {S.memory.backToMemory(viewing.topic.title)}
          </Button>
        )
      )}
      <Button variant="destructive" onClick={() => setRemoving(viewing)}>
        <Trash2Icon aria-hidden />
        {S.memory.delete}
      </Button>
    </>
  );

  /** The view panel's title: a memory's frontmatter name, or a kept file's path. */
  const viewTitle =
    viewing === null ? "" : viewing.kind === "topic" ? viewing.file.title : viewing.file.path;

  return (
    <div className="flex flex-col gap-6">
      {/* Tab-level description: the tab bar carries the title, so there is none to anchor a "?" to. */}
      <HelpFold label={S.agent.tabMemory}>{S.memory.desc}</HelpFold>

      {/* The switch, the notice, the groups and the prompts come from one read and arrive
          together; until then the tab's one wait stands under the description, so no switch
          flips and no prompt fills in after it is drawn. */}
      {groups === null ? (
        <Loading rows={4} />
      ) : (
        <>
          <FeatureSwitch
            label={S.memory.enable}
            checked={enabled}
            onCheckedChange={(v) => void toggleEnabled(v)}
            disabled={switchBusy}
          />

          {!templateHasMemory && (
            <TemplateNotice
              action={{
                label: S.memory.insertPlaceholder,
                onClick: () => void insertPlaceholder(),
              }}
            >
              {S.memory.templateMissing}
            </TemplateNotice>
          )}

          {/* One section per scope: user memory first, then each Workspace. */}
          {groups.map(scopeSection)}

          <PromptFieldSet
            legend={S.memory.promptSection}
            info={S.memory.promptSectionHint}
            actions={
              <PromptActions
                dirty={prompts.dirty}
                saving={savingPrompts}
                saveDisabled={storedPrompts === null}
                onReset={prompts.reset}
                onSave={() => void savePrompts()}
              />
            }
          >
            <PromptField label={S.memory.promptLabel} id={`${formId}-main`}>
              <Textarea
                id={`${formId}-main`}
                ref={mainPromptRef}
                rows={12}
                value={prompts.draft.prompt}
                onFocus={() => setLastPromptField("main")}
                onChange={(e) => prompts.patch({ prompt: e.target.value })}
                className="font-mono text-xs"
              />
            </PromptField>
            <PromptField label={S.memory.workspacePromptLabel} id={`${formId}-workspace`}>
              <Textarea
                id={`${formId}-workspace`}
                ref={workspacePromptRef}
                rows={6}
                value={prompts.draft.workspace}
                onFocus={() => setLastPromptField("workspace")}
                onChange={(e) => prompts.patch({ workspace: e.target.value })}
                className="font-mono text-xs"
              />
            </PromptField>
            {/* Placeholder reference, the Prompt tab's convention — a token inserts into whichever
                field was focused last. */}
            <PlaceholderList
              placeholders={S.memory.promptPlaceholders}
              onInsert={(token) =>
                lastPromptField === "main"
                  ? insertPromptToken(
                      mainPromptRef,
                      prompts.draft.prompt,
                      (prompt) => prompts.patch({ prompt }),
                      token,
                    )
                  : insertPromptToken(
                      workspacePromptRef,
                      prompts.draft.workspace,
                      (workspace) => prompts.patch({ workspace }),
                      token,
                    )
              }
            />
          </PromptFieldSet>
        </>
      )}

      {/* The view: a right sheet on desktop, a bottom drawer below the breakpoint (the same split
          as the chat page's panels — the drawer brings the swipe handle, two snap heights and
          swipe-down). Mounted mutually exclusively; the metadata and body are shared. */}
      {isDesktop ? (
        <Sheet open={viewOpen} onOpenChange={(open) => !open && setViewOpen(false)}>
          <SheetContent side="right" className="w-full sm:max-w-lg">
            <SheetHeader>
              <SheetTitle className="font-mono text-sm break-all">{viewTitle}</SheetTitle>
            </SheetHeader>
            {viewing && (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-1">
                {viewMeta}
              </div>
            )}
            {viewing && <SheetFooter className="sm:flex-row sm:justify-end">{viewActions}</SheetFooter>}
          </SheetContent>
        </Sheet>
      ) : (
        <Drawer
          open={viewOpen}
          onOpenChange={(open) => !open && setViewOpen(false)}
          snapPoints={[...SNAP_POINTS]}
          snapPoint={sheetSnap}
          onSnapPointChange={(snap) => {
            if (snap === 0.5 || snap === 1) setSheetSnap(snap);
          }}
          showSwipeHandle
        >
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle className="font-mono text-sm break-all">{viewTitle}</DrawerTitle>
            </DrawerHeader>
            {viewing && (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-1">
                {viewMeta}
              </div>
            )}
            {viewing && <DrawerFooter>{viewActions}</DrawerFooter>}
          </DrawerContent>
        </Drawer>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{S.memory.editTitle}</DialogTitle>
            <DialogDescription>{S.memory.editWhy}</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="flex flex-col gap-3">
              <p className="font-mono text-xs break-all text-muted-foreground">
                {memoryFilePath(editing.scope, editing.file.name)}
              </p>
              <Field>
                <FieldLabel htmlFor={`${formId}-edit`}>{S.memory.editRequirementLabel}</FieldLabel>
                <Textarea
                  id={`${formId}-edit`}
                  rows={2}
                  value={editRequirement}
                  onChange={(e) => setEditRequirement(e.target.value)}
                  placeholder={S.memory.editRequirementPlaceholder}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${formId}-edit-prompt`}>{S.memory.editPromptLabel}</FieldLabel>
                <Textarea
                  id={`${formId}-edit-prompt`}
                  rows={6}
                  readOnly
                  value={editPrompt}
                  className="text-muted-foreground"
                />
              </Field>
            </div>
          )}
          <DialogFooter>
            <CopyButton variant="outline" size="default" value={editPrompt}>
              {S.memory.editCopyPrompt}
            </CopyButton>
            <Button onClick={openEditChat}>{S.memory.editOpenChat}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add bridge dialog: the edit dialog's shape, but the content field is required — the
          prompt is meaningless without it, so both actions stay off until it is filled. */}
      <Dialog open={adding !== null} onOpenChange={(open) => !open && setAdding(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{S.memory.addTitle}</DialogTitle>
            <DialogDescription>{S.memory.addWhy}</DialogDescription>
          </DialogHeader>
          {adding && (
            <div className="flex flex-col gap-3">
              <p className="font-mono text-xs break-all text-muted-foreground">
                {`${memoryDir}/${adding.scopeKey}`}
              </p>
              <Field data-invalid={addError || undefined}>
                <FieldLabel htmlFor={`${formId}-add`}>{S.memory.addContentLabel}</FieldLabel>
                <Textarea
                  id={`${formId}-add`}
                  required
                  aria-invalid={addError || undefined}
                  rows={4}
                  value={addContent}
                  onChange={(e) => setAddContent(e.target.value)}
                  placeholder={S.memory.addContentPlaceholder}
                />
                {addError && <FieldError>{S.memory.addContentRequired}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor={`${formId}-add-prompt`}>{S.memory.editPromptLabel}</FieldLabel>
                <Textarea
                  id={`${formId}-add-prompt`}
                  rows={6}
                  readOnly
                  value={addPrompt}
                  className="text-muted-foreground"
                />
              </Field>
            </div>
          )}
          <DialogFooter>
            <CopyButton
              variant="outline"
              size="default"
              value={addPrompt}
              disabled={addContent.trim() === ""}
            >
              {S.memory.editCopyPrompt}
            </CopyButton>
            <Button onClick={openAddChat}>
              {S.memory.editOpenChat}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import dialog: the file that was picked, then the one consequential choice — what to do
          with a name this group already has. The default loses nothing; the other two are held
          behind the confirmation below. */}
      <Dialog open={importing !== null} onOpenChange={(open) => !open && setImporting(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{S.memory.importTitle}</DialogTitle>
            <DialogDescription>{S.memory.importWhy}</DialogDescription>
          </DialogHeader>
          {importing && (
            <div className="flex flex-col gap-4">
              <p className="font-mono text-xs break-all text-muted-foreground">
                {importing.fileName}
              </p>
              <FieldSet>
                <FieldLegend variant="label">{S.memory.importModeLabel}</FieldLegend>
                <RadioGroup
                  name="memory-import-mode"
                  value={importMode}
                  onValueChange={(value) => setImportMode(value as MemoryImportMode)}
                >
                  {(
                    [
                      ["skip", S.memory.importModeSkip, S.memory.importModeSkipHint],
                      ["overwrite", S.memory.importModeOverwrite, S.memory.importModeOverwriteHint],
                      ["replace", S.memory.importModeReplace, S.memory.importModeReplaceHint],
                    ] as const
                  ).map(([value, label, hint]) => (
                    <Field key={value} orientation="horizontal">
                      <RadioGroupItem value={value} id={`${formId}-mode-${value}`} />
                      <FieldContent>
                        <FieldLabel htmlFor={`${formId}-mode-${value}`}>{label}</FieldLabel>
                        <FieldDescription>{hint}</FieldDescription>
                      </FieldContent>
                    </Field>
                  ))}
                </RadioGroup>
              </FieldSet>
            </div>
          )}
          <DialogFooter>
            <Button disabled={importBusy} onClick={() => void runImport(false)}>
              {S.memory.importAction}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* What the chosen mode costs, memory by memory, before it runs. The import dialog stays
          underneath, so cancelling comes back to the mode choice rather than to an empty tab. */}
      <ConfirmDialog
        open={importPlan !== null}
        tone="danger"
        title={S.memory.importConfirmTitle}
        confirmLabel={S.memory.importAction}
        busy={importBusy}
        onClose={() => setImportPlan(null)}
        onConfirm={() => void runImport(true)}
      >
        <div className="flex flex-col gap-1.5">
          {importPlan && importPlan.overwritten.length > 0 && (
            <p className="wrap-break-word">{S.memory.importWillOverwrite(importPlan.overwritten)}</p>
          )}
          {importPlan && importPlan.removed.length > 0 && (
            <p className="wrap-break-word">{S.memory.importWillRemove(importPlan.removed)}</p>
          )}
          {importPlan?.replacesIndex && <p>{S.memory.importWillReplaceIndex}</p>}
          <p>{S.memory.importIrreversible}</p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        title={removing?.kind === "file" ? S.memory.deleteFileTitle : S.memory.deleteTitle}
        confirmLabel={S.memory.delete}
        onClose={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
      >
        {removing === null
          ? ""
          : removing.kind === "file"
            ? S.memory.deleteFileConfirm(removing.file.path)
            : removing.file.files.length > 0
              ? S.memory.deleteWithFilesConfirm(removing.file.title, removing.file.files.length)
              : S.memory.deleteConfirm(removing.file.title)}
      </ConfirmDialog>
    </div>
  );
}

/**
 * A group's Import, in its menu: browses for an exported file through the FileUpload around the
 * group, which also takes one dropped on it. Only the owner gets the FileUpload and this item.
 */
function ImportMenuItem({ label }: { label: string }) {
  const upload = useFileUpload();
  return (
    <DropdownMenuItem
      aria-label={label}
      aria-description={S.memory.importScopeHint}
      className="items-start"
      onClick={upload.open}
    >
      <UploadIcon aria-hidden className="mt-0.5" />
      <MenuItemText label={S.memory.importScope} hint={S.memory.importScopeHint} />
    </DropdownMenuItem>
  );
}

/** A group menu item's two lines: what it does, and under it what that means for the files. */
function MenuItemText({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="flex max-w-64 min-w-0 flex-col gap-px">
      <span>{label}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </span>
  );
}
