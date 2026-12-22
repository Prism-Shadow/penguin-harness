/**
 * What a right-click in the conversation offers, as data (stream-selection-menu.tsx finds the
 * thing under the pointer and draws the entries). The nearest thing is the one it acts on:
 *
 * - a web link: open it, copy its address; with text selected, the text's entries too;
 * - a file (a link to one, a row of the files card): open it, show it in its folder (the desktop
 *   window), copy its path, download it;
 * - a picture: open it, copy it, download it;
 * - else the text: copy it, quote it in the message box, and on a reply fork the conversation
 *   there. The text is what the reader selected, else the code block's, else the whole message's,
 *   so the same letters do the same on all three. A reply is copied as its footer copies it, in
 *   Markdown; one with marks in it can also be copied as the words the page shows.
 */
import {
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon,
  FolderOpenIcon,
  GitBranchIcon,
  LinkIcon,
  MaximizeIcon,
  QuoteIcon,
  TypeIcon,
} from "lucide-react";
import { toast } from "@prismshadow/penguin-kit";
import type { LinkRow } from "@prismshadow/penguin-web-plugin";
import {
  MENU_KEY,
  S,
  canCopyImage,
  excerptReference,
  startDownload,
  writeClipboard,
  writeClipboardImage,
  writeSelectionCopy,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem, ComposerReference, RowActionItem } from "@prismshadow/penguin-web/internal";

import type { ForkTarget } from "./task-stats-line";

/** The text Copy and Quote take, and what it is of. */
export interface StreamText {
  of: "selection" | "code" | "message";
  value: string;
  /** A reply's words as the page shows them, without the marks its Markdown has. */
  plain?: () => string;
}

/** What Markdown writes and the page draws: emphasis, code, a table, a link, a heading, a list. */
const MARKDOWN = /[*`~|]|\b__|\]\(|^\s*(?:#{1,6}|>|[-+]|\d+[.)])\s/m;

/** The thing a gesture landed on: one of a link, a file and a picture, or the text. */
export interface StreamTarget {
  /** A web link's address (menuLinkHref). */
  linkHref?: string;
  /** A file of the Workspace, by its relative path. */
  file?: string;
  /** A picture this page can read; `open` shows it larger, where it has a press for that. */
  image?: { src: string; name: string; open?: () => void };
  text?: StreamText;
  /** Where the conversation forks, or why it can't yet. */
  fork?: ForkTarget | { blocked: string };
}

/** What this conversation can do with it; what is left out is not offered. */
export interface StreamActs {
  /** The contributed rows for the link now (link-actions.ts), in order. */
  linkRows?: readonly LinkRow[];
  /** This page is the desktop app's own window: a new window is the system browser, and a file has a folder to show. */
  desktopShell: boolean;
  onOpenFile?: (path: string) => void;
  /** A file's address, to download it from. */
  fileUrl?: (path: string) => string;
  revealFile?: (path: string) => void;
  /** Stages an excerpt in this conversation's message box. */
  onQuote?: (reference: ComposerReference) => void;
  onFork?: (target: ForkTarget) => void;
}

const copied = (ok: boolean) => void (ok && toast.success(S.common.copied));

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** A contributed row's glyph: a 24×24 line path, as the plugin slot hands it over. */
function PathGlyph({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

function linkEntries(href: string, acts: StreamActs): RowActionItem[] {
  return [
    ...(acts.linkRows ?? []).map((row, i): RowActionItem => ({
      id: `link-${row.label}`,
      label: row.label,
      icon: <PathGlyph d={row.glyph} />,
      group: "open",
      ...(i === 0 ? { hotkey: MENU_KEY.open } : {}),
      onSelect: row.onSelect,
    })),
    {
      id: "open-external",
      // The desktop app's window hands every other site's new window to the system browser.
      label: acts.desktopShell ? S.chat.linkMenu.openExternal : S.chat.linkMenu.openInNewTab,
      icon: <ExternalLinkIcon />,
      group: "open",
      hotkey: MENU_KEY.newWindow,
      onSelect: () => void window.open(href, "_blank", "noopener,noreferrer"),
    },
    {
      id: "copy-link",
      label: S.chat.linkMenu.copyLink,
      icon: <LinkIcon />,
      group: "copy",
      hotkey: MENU_KEY.copyLink,
      onSelect: () => void writeClipboard(href).then(copied),
    },
  ];
}

function fileEntries(path: string, acts: StreamActs): RowActionItem[] {
  const { onOpenFile, revealFile, fileUrl } = acts;
  const entries: RowActionItem[] = [];
  if (onOpenFile)
    entries.push({
      id: "open-file",
      label: S.common.open,
      icon: <FileIcon />,
      group: "open",
      hotkey: MENU_KEY.open,
      onSelect: () => onOpenFile(path),
    });
  if (revealFile && acts.desktopShell)
    entries.push({
      id: "reveal-file",
      label: S.files.revealInFolder,
      icon: <FolderOpenIcon />,
      group: "open",
      hotkey: MENU_KEY.browse,
      onSelect: () => revealFile(path),
    });
  entries.push({
    id: "copy-path",
    label: S.files.copyPath,
    icon: <CopyIcon />,
    group: "copy",
    hotkey: MENU_KEY.copy,
    onSelect: () => void writeClipboard(path).then(copied),
  });
  if (fileUrl)
    entries.push({
      id: "download",
      label: S.files.download,
      icon: <DownloadIcon />,
      group: "copy",
      hotkey: MENU_KEY.download,
      onSelect: () => void startDownload({ url: fileUrl(path), name: baseName(path) }),
    });
  return entries;
}

function imageEntries({ src, name, open }: NonNullable<StreamTarget["image"]>): RowActionItem[] {
  const entries: RowActionItem[] = [];
  if (open)
    entries.push({
      id: "open-image",
      label: S.common.open,
      icon: <MaximizeIcon />,
      group: "open",
      hotkey: MENU_KEY.open,
      onSelect: open,
    });
  if (canCopyImage())
    entries.push({
      id: "copy-image",
      label: S.chat.copyImage,
      icon: <CopyIcon />,
      group: "copy",
      hotkey: MENU_KEY.copy,
      onSelect: () =>
        void writeClipboardImage(src).then((ok) =>
          ok ? toast.success(S.common.copied) : toast.error(S.chat.copyImageFailed),
        ),
    });
  // The desktop app downloads from an address, which a picture inside the message has not.
  if (!src.startsWith("data:"))
    entries.push({
      id: "download",
      label: S.files.download,
      icon: <DownloadIcon />,
      group: "copy",
      hotkey: MENU_KEY.download,
      onSelect: () => void startDownload({ url: src, name }),
    });
  return entries;
}

function textEntries(text: StreamText, acts: StreamActs): RowActionItem[] {
  const { onQuote } = acts;
  const { plain } = text;
  return [
    {
      id: "copy",
      label: text.of === "code" ? S.chat.copyCode : S.common.copy,
      icon: <CopyIcon />,
      group: "copy",
      hotkey: MENU_KEY.copy,
      // A selection is written as ⌘C writes it (lib/selection-copy.ts).
      onSelect: () =>
        void (text.of === "selection" ? writeSelectionCopy : writeClipboard)(text.value).then(
          copied,
        ),
    },
    ...(plain !== undefined && MARKDOWN.test(text.value)
      ? [
          {
            id: "copy-plain",
            label: S.chat.copyPlain,
            icon: <TypeIcon />,
            group: "copy" as const,
            hotkey: MENU_KEY.copyPlain,
            onSelect: () => void writeClipboard(plain()).then(copied),
          },
        ]
      : []),
    ...(onQuote
      ? [
          {
            id: "quote",
            label: S.chat.quote,
            icon: <QuoteIcon />,
            group: "copy" as const,
            hotkey: MENU_KEY.quote,
            onSelect: () => onQuote(excerptReference(text.value)),
          },
        ]
      : []),
  ];
}

/** The entries for what a gesture landed on. */
export function streamMenu(target: StreamTarget, acts: StreamActs): RowActionItem[] {
  if (target.image !== undefined) return imageEntries(target.image);
  if (target.file !== undefined) return fileEntries(target.file, acts);
  const { text, fork } = target;
  const { onFork } = acts;
  return [
    ...(target.linkHref !== undefined ? linkEntries(target.linkHref, acts) : []),
    ...(text !== undefined ? textEntries(text, acts) : []),
    ...(fork !== undefined && onFork
      ? [
          {
            id: "fork",
            label: S.chat.forkSession,
            icon: <GitBranchIcon />,
            group: "copy" as const,
            hotkey: MENU_KEY.fork,
            ...("blocked" in fork ? { disabled: fork.blocked } : {}),
            onSelect: () => {
              if (!("blocked" in fork)) onFork(fork);
            },
          },
        ]
      : []),
  ];
}

/**
 * The reply a turn's block of the stream holds (`data-stream-block`, message-stream.tsx): the
 * whole turn's text, as its footer copies it, and where the conversation forks there. A turn
 * still being written has no footer: its words so far are its text, and it says why it can't be
 * forked yet. Null for a block that is no turn, and for a turn with no words.
 */
export function replyOfBlock(
  items: readonly ChatItem[],
  block: string,
  running: boolean,
): Pick<StreamTarget, "text" | "fork"> | null {
  if (!block.startsWith("turn-")) return null;
  const id = Number(block.slice("turn-".length));
  const at = items.findIndex((item) => item.id === id);
  if (at < 0) return null;
  const written: string[] = [];
  let open = running;
  for (const item of items.slice(at)) {
    if (item.kind === "user_text" || item.kind === "user_image" || item.kind === "user_steering") {
      // A steer cuts a turn in two, and the part after it has the footer.
      open = false;
      break;
    }
    if (item.kind === "assistant_text") written.push(item.text);
    if (item.kind !== "task_stats") continue;
    const { assistantText, atMs, forkPosition } = item;
    if (assistantText.trim() === "") return null;
    return {
      text: { of: "message", value: assistantText },
      ...(item.forkable === true
        ? {
            fork: {
              assistantText,
              ...(atMs !== undefined ? { atMs } : {}),
              ...(forkPosition !== undefined ? { position: forkPosition } : {}),
            },
          }
        : {}),
    };
  }
  const value = written.join("\n\n");
  if (value.trim() === "") return null;
  return {
    text: { of: "message", value },
    ...(open ? { fork: { blocked: S.chat.statusRunning } } : {}),
  };
}
