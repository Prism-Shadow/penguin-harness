/**
 * A failure and the problem report it offers, as the Web App and a plugin's web half hand them to
 * each other. Building a report, masking it and showing it are the Web App's
 * (packages/web/src/lib/report).
 */
import type { ReactNode } from "react";

/** How this PenguinHarness is installed. */
export type InstallKind = "desktop" | "server" | "source";

/** Where the problem happened, as the host knows it; null for a fact not read yet. */
export interface ReportEnvironment {
  /** The running build's identity ("v0.2.18"). */
  version: string | null;
  install: InstallKind | null;
  /** The OS of the machine involved. */
  os: string | null;
  /** Set when that machine is not the one serving the window: its own version, when known. */
  remote?: { version: string | null } | null;
}

/**
 * What a report masks beyond what every report does: values the caller knows are private (a
 * machine's alias), and `hosts` where the raw text can name the person's machines (ssh's words, an
 * MCP server's error) — host names, IPv6 addresses and `user@host`.
 */
export interface ReportMask {
  values?: readonly string[];
  hosts?: boolean;
}

/** One fact of a report: its name and its value, in English. */
export type ReportFact = readonly [name: string, value: string];

export interface ErrorReport {
  /** The report's first line ("PenguinHarness model request failure"). */
  heading: string;
  /** The issue's title. */
  title: string;
  /** The issue summary's opening sentence, before the facts. */
  intro: string;
  /** What happened, as named facts. */
  facts: readonly ReportFact[];
  /** The raw text the report ends with, under its label; `missing` stands in when there is none. */
  output?: { label: string; text: string | null; missing: string } | null;
  /** Strings that look random but are safe to share and useful (a provider's request id). */
  keep?: readonly string[];
  /** Paths to keep out of the report, replaced with `<workspace>` (the Session's Workspace). */
  privatePaths?: readonly string[];
  /** What else to mask (`maskPrivate`): known private values, and host names in a machine's words. */
  mask?: ReportMask;
  /** Facts about where it ran that the host's environment does not know (another machine's OS). */
  environment?: Partial<ReportEnvironment>;
  /**
   * The dialog's title and lead in place of the shared ones (a provider failure's own words), and
   * its main button: `action` is what helps with this failure, and filing an issue steps back
   * behind it, or goes where the failure is not the app's (`issue: false`).
   */
  dialog?: {
    title?: string;
    lead?: ReactNode;
    action?: { label: string; onClick: () => void };
    issue?: boolean;
  };
}

/** A failure as a surface says it: its words, and its report when it offers one. */
export interface Failure {
  /** The failure in the interface's words. */
  text: string;
  /** Opened from 「[报告问题]」 after the words; null for a refusal, which offers none. */
  report: ErrorReport | (() => ErrorReport) | null;
}
