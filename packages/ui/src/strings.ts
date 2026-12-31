/**
 * The package's own words: the accessibility fallbacks a primitive needs when its caller passes
 * none, and nothing else.
 *
 * Copy is the caller's. A title, a status label, an empty state's sentence or a tooltip that
 * names something in the app arrives as a prop, because only the app knows its concepts and its
 * dictionaries. What is left is the handful of strings a primitive announces on its own — the
 * close cross's name, the "Copied" confirmation a live region reads out, a busy fallback — and a
 * component that forgot them would be silent to a screen reader. Those live here, English by
 * default; the app injects its own per interface language through {@link UiStringsProvider},
 * once, around its tree.
 *
 * A key joins the interface when a component that moves into the package needs one; the app's
 * mapping from its dictionaries must then cover it in every language it ships.
 *
 * Three groups are chrome rather than accessibility fallbacks. `diagram` holds the words around a
 * Mermaid diagram, which renders from inside Markdown, where no caller stands between to pass
 * copy down as props. `reader` holds the Markdown reader's controls (its outline and its find), which
 * the file browser and the preview pane draw for their callers, who pass no copy for them.
 * `dates` holds the date and time pickers' own words (the placeholders, Today, the month steps,
 * the wheels' names) and the locale they write dates in, which no caller
 * has to pass.
 */
import { createContext, createElement, useContext } from "react";
import type { ReactElement, ReactNode } from "react";

/** The words around a Mermaid diagram (components/content/mermaid). */
export interface DiagramStrings {
  /** Stands in for the diagram while the text is still arriving. */
  composing: string;
  /** Its accessible name, and its placeholder while the renderer loads. */
  name: string;
  /** The one-line notice over a diagram that cannot be drawn, its source shown below. */
  cannotShow: (reason: string) => string;
  /** The toggle that shows its source under it. */
  showSource: string;
}

/** The Markdown reader's controls (components/content/markdown-reader). */
export interface ReaderStrings {
  /** The outline: its rail's title and accessible name, and the name of the button that opens it. */
  outline: string;
  /** The find button's name and tooltip. */
  find: string;
  /** The find box's placeholder and accessible name. */
  findPlaceholder: string;
  /** The find bar's steps and its close. */
  previousMatch: string;
  nextMatch: string;
  closeFind: string;
  /** The counter while the query matches nothing. */
  noResults: string;
}

/** The problem report's words (components/report): its action, its dialog, the crash notice. */
export interface ReportStrings {
  /** The text action that opens a report. */
  action: string;
  /** The report dialog's title. */
  title: string;
  /** The dialog's lead: what an error like this usually is, and what reporting it does. */
  lead: string;
  /** The line under it: what was taken out, and to check before sending. */
  check: string;
  /** The report block's accessible name. */
  label: string;
  /** The press that copies the report, and what it says once it did or could not. */
  copy: string;
  copied: string;
  copyFailed: string;
  /** The link to the project's bug form. */
  fileIssue: string;
  /** The crash notice's line, in the transcript marker's shape ("[Error]: …"). */
  crashed: string;
  /** The crash notice's press that reloads the page. */
  reload: string;
}

/** The date and time pickers' words (components/forms/date-time). */
export interface DateStrings {
  /**
   * The BCP 47 locale the pickers write dates and times in, and whose week and clock they follow:
   * `zh-CN`, or the reader's own English (`en-US`, `en-GB`).
   */
  locale: string;
  /** A field's placeholder while nothing is picked: the next step. */
  pickDate: string;
  pickTime: string;
  pickDateTime: string;
  pickRange: string;
  /** A field's accessible name: its title with what it shows ("Start at: Nov 12, 2026"). */
  fieldName: (label: string, shown: string) => string;
  /** The calendar's shortcut to today. */
  today: string;
  /** The press that empties an optional field. */
  clear: string;
  /** The calendar head's steps to the month before and after. */
  previousMonth: string;
  nextMonth: string;
  /** The calendar head's two menus, and a date-and-time picker's wheels. */
  month: string;
  year: string;
  hour: string;
  minute: string;
  /** The 12-hour clock's wheel of day periods. */
  dayPeriod: string;
  /** The row under a date-and-time calendar, whose pill opens the time wheels. */
  time: string;
  /** A range calendar's line once its first end is picked. */
  pickEnd: string;
  /** A range headline's two ends while they are not picked. */
  startDate: string;
  endDate: string;
  /** A range picker's two actions: nothing is written until the second. */
  cancel: string;
  confirm: string;
  /** What joins a span's two dates: "-" in Chinese, an en dash with spaces in English. */
  rangeSeparator: string;
  /** The press that closes a picker whose panel stays open while it is used (a time, a date and time). */
  done: string;
}

export interface UiStrings {
  /** The close cross's accessible name (`CloseButton`). */
  close: string;
  /** What a live region announces once something has been copied to the clipboard. */
  copied: string;
  /** A busy fallback a primitive may announce while its caller has named nothing. */
  loading: string;
  /** The name of a password field's reveal toggle while the value is masked (`PasswordInput`). */
  showPassword: string;
  /** The same toggle's name while the value is shown. */
  hidePassword: string;
  /** The name of a search box's clear button (`SearchInput`). */
  clearSearch: string;
  /** The "?" disclosure's name when it names no subject, and a help fold's row text. */
  moreInfo: string;
  /** The same name with the subject folded in ("More info: Vault"): InfoPopover, HelpFold. */
  moreInfoAbout: (subject: string) => string;
  /** The toast stack's name as a live region and landmark (`Toaster`). */
  notifications: string;
  /** What pressing a toast does, read after its text: it dismisses it (`Toaster`). */
  dismiss: string;
  /** The name and tooltip of a code block's copy button (`CodeBlock`). */
  copyCode: string;
  /** A collapsed group header's name: pressing it expands the group (`GroupHeader`). */
  expand: string;
  /** An expanded group header's name: pressing it collapses the group (`GroupHeader`). */
  collapse: string;
  /** A "more" row's text and name when its caller counts nothing (`MoreRow`, `FolderSection`). */
  more: string;
  /** The row that folds a revealed list back to its first page (`FolderSection`). */
  fewer: string;
  /** A pager's step back, as its name and tooltip (`Pager`). */
  previous: string;
  /** A pager's step forward, as its name and tooltip (`Pager`). */
  next: string;
  /** What a pager's "2/5" readout says aloud: the page, then how many there are (`Pager`). */
  pagePosition: (page: number, pageCount: number) => string;
  /** The words around a diagram. */
  diagram: DiagramStrings;
  /** The Markdown reader's words. */
  reader: ReaderStrings;
  /** The problem report's words. */
  report: ReportStrings;
  /** The date and time pickers' words. */
  dates: DateStrings;
}

/** The English fallbacks, used wherever no provider is mounted (a test, a stand-alone page). */
export const DEFAULT_UI_STRINGS: UiStrings = {
  close: "Close",
  copied: "Copied",
  loading: "Loading…",
  showPassword: "Show password",
  hidePassword: "Hide password",
  clearSearch: "Clear search",
  moreInfo: "More info",
  moreInfoAbout: (subject) => `More info: ${subject}`,
  notifications: "Notifications",
  dismiss: "Dismiss",
  copyCode: "Copy code",
  expand: "Expand",
  collapse: "Collapse",
  more: "More",
  fewer: "Show less",
  previous: "Previous page",
  next: "Next page",
  pagePosition: (page, pageCount) => `Page ${page} of ${pageCount}`,
  diagram: {
    composing: "Composing…",
    name: "Diagram",
    cannotShow: (reason) => `This diagram can't be shown: ${reason}`,
    showSource: "Show source",
  },
  reader: {
    outline: "Outline",
    find: "Find in document",
    findPlaceholder: "Find in document…",
    previousMatch: "Previous match",
    nextMatch: "Next match",
    closeFind: "Close find",
    noResults: "No results",
  },
  report: {
    action: "Report",
    title: "Report a problem",
    lead: "This may be a defect in PenguinHarness, or it may come from the network, a model provider or a connected machine. If PenguinHarness is at fault, please file an issue on GitHub.",
    check:
      "Keys, tokens and personal paths are taken out of the report; still check it for anything private before you send it.",
    label: "Report",
    copy: "Copy",
    copied: "Report copied",
    copyFailed: "Could not copy; select the report and copy it by hand",
    fileIssue: "File an issue on GitHub",
    crashed: "[Error]: this part of the page could not be shown",
    reload: "Reload",
  },
  dates: {
    locale: "en-US",
    pickDate: "Pick a date",
    pickTime: "Pick a time",
    pickDateTime: "Pick a date and time",
    pickRange: "Pick a date range",
    fieldName: (label, shown) => `${label}: ${shown}`,
    today: "Today",
    clear: "Clear",
    previousMonth: "Previous month",
    nextMonth: "Next month",
    month: "Month",
    year: "Year",
    hour: "Hour",
    minute: "Minute",
    dayPeriod: "AM/PM",
    time: "Time",
    pickEnd: "Pick the end date",
    startDate: "Start date",
    endDate: "End date",
    cancel: "Cancel",
    confirm: "OK",
    rangeSeparator: " – ",
    done: "Done",
  },
};

const UiStringsContext = createContext<UiStrings>(DEFAULT_UI_STRINGS);

/** Supplies the app's words for the whole tree below it; mount it once, per interface language. */
export function UiStringsProvider({
  strings,
  children,
}: {
  strings: UiStrings;
  children?: ReactNode;
}): ReactElement {
  return createElement(UiStringsContext.Provider, { value: strings }, children);
}

/** The words in effect: the nearest provider's, or the English defaults when none is mounted. */
export function useUiStrings(): UiStrings {
  return useContext(UiStringsContext);
}
