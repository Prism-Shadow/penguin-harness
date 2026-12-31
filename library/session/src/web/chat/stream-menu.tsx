/**
 * What a right-click in the conversation offers, by the nearest thing under it: a web link, a file,
 * a picture, or else text: what is selected, the code block or the message. A reply is copied as
 * its footer does it, in Markdown, and also as plain words where it has marks.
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
  RegistryIcon,
  S,
  canCopyImage,
  copyAndSay,
  excerptReference,
  startDownload,
  writeClipboardImage,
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

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The drawing an older plugin hands over with its row: a 24×24 line path. */
function PathGlyph({ d }: { d: string }) {
  return (
    // ui-allow hand-svg: a plugin hands over the path of its glyph, not a component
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
      icon: row.glyph ? <PathGlyph d={row.glyph} /> : <RegistryIcon name={row.icon} />,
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
      onSelect: () => void copyAndSay(href),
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
    onSelect: () => void copyAndSay(path),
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
      onSelect: () => void copyAndSay(text.value),
    },
    ...(plain !== undefined && MARKDOWN.test(text.value)
      ? [
          {
            id: "copy-plain",
            label: S.chat.copyPlain,
            icon: <TypeIcon />,
            group: "copy" as const,
            hotkey: MENU_KEY.copyPlain,
            onSelect: () => void copyAndSay(plain()),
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

const isFromPerson = ({ kind }: ChatItem): boolean =>
  kind === "user_text" || kind === "user_image" || kind === "user_steering";
const endsTurn = (item: ChatItem): boolean => isFromPerson(item) || item.kind === "task_stats";

/**
 * The whole turn that a block of the stream belongs to, and where the conversation forks there. A
 * turn still being written says why it can't be forked yet. Null for no turn, and for one with no
 * words.
 */
export function replyOfBlock(
  items: readonly ChatItem[],
  block: string,
  running: boolean,
): Pick<StreamTarget, "text" | "fork"> | null {
  if (!block.startsWith("turn-")) return null;
  const id = Number(block.slice("turn-".length));
  let at = items.findIndex((item) => item.id === id);
  if (at < 0) return null;
  // A turn whose beginning joined later goes by an item in its middle (`lastingId`).
  while (at > 0 && !endsTurn(items[at - 1]!)) at -= 1;
  const written: string[] = [];
  let open = running;
  for (const item of items.slice(at)) {
    if (isFromPerson(item)) {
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
