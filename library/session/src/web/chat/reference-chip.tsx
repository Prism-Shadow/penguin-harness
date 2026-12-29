/**
 * A reference staged in the composer, drawn as the UI package's `Chip`: what it points at — a
 * Workspace file, a directory, a quoted range of a file, or an excerpt of the conversation —
 * never the text the message will carry. The composer draws one per staged reference, above its
 * text body.
 */
import { Chip, GlyphIcon, ICONS } from "@prismshadow/penguin-ui";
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
  if (reference.kind === "quote" && reference.anchor) return { name, lines: reference.anchor };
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
const REFERENCE_ICON: Record<ComposerReference["kind"], string> = {
  dir: ICONS.folder,
  file: ICONS.file,
  quote: ICONS.quote,
  excerpt: ICONS.quote,
};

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
  // The name gives way, the line numbers do not: they are four characters, and they are the half
  // the truncated name cannot tell you. The tooltip carries the whole path and the range together.
  return (
    <Chip
      label={name}
      suffix={lines}
      glyph={
        <GlyphIcon
          d={REFERENCE_ICON[reference.kind]}
          size={13}
          className="shrink-0 text-fg-muted"
        />
      }
      tooltip={title}
      // A top-level file's path is its name, and a short excerpt is its label: the hint then
      // repeats the chip and is left unmarked, so it shows only while the name is cut off.
      tooltipExtra={title !== `${name}${lines}`}
      mono
      // An excerpt is named by its label here: its tooltip is the whole passage, which is far too
      // long to announce as the name of a remove button.
      removeLabel={`${S.files.removeReference} ${reference.kind === "excerpt" ? name : title}`}
      onRemove={onRemove}
    />
  );
}
