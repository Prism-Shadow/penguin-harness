/**
 * A reference staged in the composer, drawn as the UI package's `Chip`: what it points at — a
 * Workspace file, a directory, a quoted range of a file, or an excerpt of the conversation —
 * never the text the message will carry. The composer draws one per staged reference, above its
 * text body.
 */
import { useRef, type ReactNode } from "react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentMedia,
  AttachmentTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { FileIcon, FolderIcon, QuoteIcon, XIcon } from "lucide-react";
import { S, excerptLabel, lineSuffix } from "@prismshadow/penguin-web/internal";
import type { ComposerReference } from "@prismshadow/penguin-web/internal";

/**
 * A staged reference, split for display: its name, and the quoted lines as a `:from-to` suffix.
 * The `file:line` form rather than a worded one — it is the shape every editor and stack trace
 * already uses, it needs no translating, and a chip has no room for a sentence.
 *
 * Returned in two pieces because the chip draws them differently: a long name ellipsizes, and the
 * line numbers must not go with it. They are the smaller half and the half the name does not
 * already say. An excerpt has no path and no lines, so its name is the excerpt's own start.
 */
function referenceParts(reference: ComposerReference): { name: string; lines: string } {
  if (reference.kind === "excerpt") return { name: excerptLabel(reference.excerpt), lines: "" };
  const name = reference.path.split("/").pop() ?? reference.path;
  const lines =
    reference.fromLine === undefined || reference.toLine === undefined
      ? ""
      : lineSuffix(reference.fromLine, reference.toLine);
  return { name, lines };
}

/** The whole of what a chip stands for, for its tooltip: path and lines, or the whole excerpt. */
function referenceTitle(reference: ComposerReference): string {
  if (reference.kind === "excerpt") return reference.excerpt;
  return `${reference.path}${referenceParts(reference).lines}`;
}

/**
 * A directory, a file, or a passage carried in — each says what the chip stands for. An excerpt
 * of the conversation is a quotation too, only carried in from the conversation above rather
 * than from a file.
 */
const REFERENCE_ICON: Record<ComposerReference["kind"], ReactNode> = {
  dir: <FolderIcon />,
  file: <FileIcon />,
  quote: <QuoteIcon />,
  excerpt: <QuoteIcon />,
};

/** Whether the name is ellipsized: read on hover only, never during render. */
function nameCutOff(el: HTMLElement | null): boolean {
  return el !== null && el.scrollWidth > el.clientWidth;
}

export function ReferenceChip({
  reference,
  onRemove,
}: {
  reference: ComposerReference;
  /** The chip's ×: unstages the reference. */
  onRemove: () => void;
}) {
  const { name, lines } = referenceParts(reference);
  const title = referenceTitle(reference);
  const repeatsChip = title === `${name}${lines}`;
  const titleRef = useRef<HTMLSpanElement>(null);
  // The name gives way, the line numbers do not: they are four characters, and they are the half
  // the truncated name cannot tell you. The tooltip carries the whole path and the range together.
  return (
    <Attachment size="xs" className="max-w-64">
      <AttachmentMedia>{REFERENCE_ICON[reference.kind]}</AttachmentMedia>
      <Tooltip
        onOpenChange={(open, details) => {
          // A top-level file's path is its name, and a short excerpt is its label: the hint then
          // repeats the chip, so it shows only while the name is cut off.
          if (open && repeatsChip && !nameCutOff(titleRef.current)) details.cancel();
        }}
      >
        <TooltipTrigger
          render={<span className="flex min-w-0 flex-1 items-baseline font-mono text-xs" />}
        >
          <AttachmentTitle ref={titleRef} className="min-w-0">
            {name}
          </AttachmentTitle>
          {lines !== "" && <span className="shrink-0 text-muted-foreground">{lines}</span>}
        </TooltipTrigger>
        <TooltipContent className="max-w-md font-mono wrap-anywhere">{title}</TooltipContent>
      </Tooltip>
      <AttachmentActions>
        {/* An excerpt is named by its label here: its tooltip is the whole passage, which is far
            too long to announce as the name of a remove button. */}
        <AttachmentAction
          type="button"
          aria-label={`${S.files.removeReference} ${reference.kind === "excerpt" ? name : title}`}
          onClick={onRemove}
        >
          <XIcon />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  );
}
