/** The shapes every part of the scanner shares. */
import type { Source } from "./read/source.js";

/**
 * Where the scanned UI lives, which decides what a rule asks for and what a page can use:
 *
 * - `product`: PenguinHarness's own screens and the web halves of the plugins it ships, written
 *   on the component kit (`@prismshadow/penguin-kit`) in the app's own document.
 * - `app-tsx`: a workbench page in TSX, a document of its own with `@prismshadow/penguin-ui`
 *   and the app's `--ui-*` variables.
 * - `app-plain`: a workbench page in plain HTML, CSS and JS, with `/workbench-ui.css` and its
 *   `--wb-*` variables.
 * - `standalone`: a web page of the user's own, outside the app. Only what is wrong in any page
 *   applies; its look is nobody's business but its author's.
 */
export type Surface = "product" | "app-tsx" | "app-plain" | "standalone";

export const SURFACES: readonly Surface[] = ["product", "app-tsx", "app-plain", "standalone"];

/** A `problem` fails a check; `advice` asks for a look and never fails anything. */
export type Level = "problem" | "advice";

/** A file as the caller read it: `path` is what a message names, forward slashes. */
export interface ScanFile {
  readonly path: string;
  readonly text: string;
}

/** Replaces `text.slice(at, end)`. */
export interface Edit {
  readonly at: number;
  readonly end: number;
  readonly text: string;
}

/** What a rule reports at one place of one file. */
export interface Hit {
  /** Offset of the place in the file. */
  readonly at: number;
  /** The code that breaks the rule, short enough for a message. */
  readonly found: string;
  /** What is wrong here, where the rule's own words do not fit. */
  readonly says?: string;
  /** This place's own correction, when the rule can name one: `0.8125rem` for `13px`. */
  readonly write?: string;
  /** What to do or look at here, as a sentence, where nothing can be copied without knowing more. */
  readonly todo?: string;
  /** The change that settles it without judgement; `--fix` applies it. */
  readonly edits?: readonly Edit[];
}

export interface Example {
  readonly surface: Surface;
  readonly path: string;
  readonly text: string;
}

/** Everything known about one scan, for a rule that has to look past the file it is reading. */
export interface ScanContext {
  readonly surface: Surface;
  readonly sources: readonly Source[];
  /** Custom properties some scanned file declares. */
  readonly declared: ReadonlySet<string>;
}

/** One rule, whole: the scan, the messages, `--fix` and the written rules all read this record. */
export interface Rule {
  /** What an exception names, in kebab case. */
  readonly id: string;
  readonly level: Level;
  /** Order in a message: the higher, the more people it hurts. */
  readonly weight: number;
  readonly surfaces: readonly Surface[];
  /** What is wrong, in a few words. */
  readonly says: string;
  /** Why it matters to the person at the screen, one line. */
  readonly why: string;
  /** How it is found, one line, so a surprising report can be understood. */
  readonly how: string;
  /** What to write instead, copyable, for each surface the rule applies to. */
  readonly instead: Partial<Record<Surface, string>>;
  readonly bad: Example;
  readonly good: Example;
  find(source: Source, context: ScanContext): Iterable<Hit>;
}

export interface Finding extends Hit {
  readonly rule: string;
  readonly level: Level;
  readonly path: string;
  readonly line: number;
  /** That line as it stands, runs of space as one: what this place is known by when lines move. */
  readonly lineText: string;
  readonly column: number;
  /** How a comment is written on the line above: in code or a stylesheet, in HTML, between JSX tags. */
  readonly comment: "code" | "html" | "jsx";
}

/** What one comment excuses, with the reason it gives. */
export interface Excused {
  readonly rule: string;
  readonly path: string;
  /** The comment's line. */
  readonly line: number;
  readonly reason: string;
  /** The line of each finding it sets aside, as `Finding.lineText`. */
  readonly lines: readonly string[];
}

export interface Skipped {
  readonly path: string;
  /**
   * Someone else's code; a page drawn at one size to be photographed; bytes that are no UTF-8
   * text; or something nested deeper than anybody writes by hand.
   */
  readonly why: "library" | "picture" | "encoding" | "depth";
}

export interface ScanResult {
  readonly surface: Surface;
  /** Files read, by path. A scan that is given nothing it knows throws. */
  readonly files: readonly string[];
  /** Files left out for what is in them. */
  readonly skipped: readonly Skipped[];
  /** Worst rule first, then by place. */
  readonly findings: readonly Finding[];
  readonly excused: readonly Excused[];
  /** Exceptions that set nothing aside: the place was fixed since, or the rule's name is misspelt or missing (`""`). */
  readonly unused: readonly Omit<Excused, "lines">[];
}
