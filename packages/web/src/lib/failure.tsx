/**
 * A failure as the Web App says it: the words, and the report 「[报告问题]」 opens when it offers
 * one (the UI package's `Failure`).
 *
 * - `failureOf(err)` is a caught error: its words are `apiErrorText`'s (or the surface's own, in
 *   `text`), and its report is offered for every failure and never for a refusal (`isReportable`).
 * - `toldFailure(text, told)` is a failure the app was told about in a result or a record (a model
 *   test, a plugin that did not load, a machine job): it always offers the report, built from what
 *   it was told.
 *
 * The `…Node` forms are the same as a node for an inline surface: the words alone for a refusal,
 * the words and 「[报告问题]」 after them for a failure (`failureWords`). The page and the time are
 * read when the failure is made, so make it when it happens (in the catch, the setter), not when
 * it is drawn.
 */
import type { ReactNode } from "react";
import { ReportIssueAction, reportFor, toldReport } from "@prismshadow/penguin-ui";
import type { Failure, ReportMask, ToldFailure } from "@prismshadow/penguin-ui";
import { apiErrorText } from "./api-error";

export interface FailureContext {
  /** The model a missing credential is about (apiErrorText's context). */
  modelId?: string;
  /** That model's provider: with it, the toast offers the place its key is set. */
  provider?: string;
  /** The words, when the surface has its own in place of apiErrorText's. */
  text?: string;
  /** What happened, for the report; "an action failed" when omitted. */
  what?: string;
  /** Paths to keep out of the report: the Workspace, a browsed directory. */
  privatePaths?: readonly string[];
  /** What else to mask: known private values, and host names when the error names a machine. */
  mask?: ReportMask;
}

export function failureOf(err: unknown, ctx?: FailureContext): Failure {
  return {
    text: ctx?.text ?? apiErrorText(err, ctx),
    report: reportFor(err, {
      what: ctx?.what ?? "an action failed",
      ...(ctx?.privatePaths !== undefined ? { privatePaths: ctx.privatePaths } : {}),
      ...(ctx?.mask !== undefined ? { mask: ctx.mask } : {}),
    }),
  };
}

/** A failure's words alone for a refusal, or with 「[报告问题]」 after them when it has a report. */
export function failureWords(failure: Failure): ReactNode {
  if (failure.report === null) return failure.text;
  return (
    <>
      {failure.text} <ReportIssueAction report={failure.report} />
    </>
  );
}

/** The same as a node: the words alone for a refusal, with 「[报告问题]」 for a failure. */
export function failureNode(err: unknown, ctx?: FailureContext): ReactNode {
  return failureWords(failureOf(err, ctx));
}

/** A failure the app was told about: its words, and the report built from what it was told. */
export function toldFailure(text: string, told: ToldFailure): Failure {
  return { text, report: toldReport(told) };
}

export function toldNode(text: string, told: ToldFailure): ReactNode {
  return failureWords(toldFailure(text, told));
}
