/**
 * The desktop app's start window (packages/desktop/src/start-window-page.ts shows it and fills its
 * words in, each by its element's id).
 */
import {
  Button,
  buttonVariants,
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockTitle,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  StagedProgress,
  StagedProgressStage,
  StatusIcon,
  Text,
} from "@prismshadow/penguin-kit";
import { Notice, NoticeTitle } from "./notice";

/** The starting bar with one stage per step the server reports; the page moves it on. */
function StartBar({ steps }: { steps: number }) {
  return (
    <StagedProgress id="bar" value={0} aria-labelledby="step">
      {Array.from({ length: steps }, (_, step) => (
        <StagedProgressStage key={step} />
      ))}
    </StagedProgress>
  );
}

/** One stage finished, under way and still to come: what the page dresses a stage as. */
export function StageLooks() {
  return (
    <StagedProgress value={1}>
      <StagedProgressStage />
      <StagedProgressStage />
      <StagedProgressStage />
    </StagedProgress>
  );
}

export function StartWindow({ steps }: { steps: number }) {
  return (
    <>
      <main id="starting" className="flex flex-col items-center px-8 pt-10 text-center">
        <img id="icon" alt="" className="mb-3 size-12" />
        <NoticeTitle id="heading" />
        <div className="mt-4 w-56">
          <StartBar steps={steps} />
        </div>
        <Text variant="muted" id="step" className="min-h-lh mt-3" />
        <Text variant="muted" id="elapsed" className="min-h-lh tabular-nums" />
        <div id="slow-row" hidden>
          <Text variant="muted" id="slow" className="min-h-lh" />
          <div className="mt-3 flex justify-center gap-2">
            <Button id="slow-log" variant="outline" size="sm" data-command="open-log" />
            <Button id="slow-quit" variant="outline" size="sm" data-command="quit" />
          </div>
        </div>
      </main>
      <main id="failed" hidden className="h-full">
        <div className="flex h-full flex-col gap-4 p-6">
          <div className="flex gap-3">
            <StatusIcon status="error" className="mt-0.5 size-5" />
            <div className="min-w-0">
              <NoticeTitle id="f-heading" />
              <Text variant="muted" id="f-summary" className="min-h-lh mt-1" />
              <p
                id="f-reason"
                className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap select-text"
              />
            </div>
          </div>
          <DescriptionList size="sm" className="select-text">
            <DescriptionListItem id="f-step-row">
              <DescriptionListTerm id="f-step-label" />
              <DescriptionListDetails id="f-step" />
            </DescriptionListItem>
            <DescriptionListItem id="f-log-row">
              <DescriptionListTerm id="f-log-label" />
              <DescriptionListDetails id="f-log" />
            </DescriptionListItem>
          </DescriptionList>
          <div className="flex min-h-0 flex-1 flex-col">
            <CodeBlock id="f-output-block" size="sm" className="max-h-full min-h-0">
              <CodeBlockHeader>
                <CodeBlockTitle>
                  <span id="f-output-label" />
                </CodeBlockTitle>
              </CodeBlockHeader>
              <CodeBlockContent id="f-output" wrap className="select-text">
                {" "}
              </CodeBlockContent>
            </CodeBlock>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button id="f-open-log" variant="outline" className="me-auto" data-command="open-log" />
            <Button id="f-quit" variant="outline" data-command="quit" />
            <Button id="f-retry" data-command="retry" />
          </div>
        </div>
      </main>
    </>
  );
}

/** A window of the app whose own page did not load. It runs no script: Retry is a link. */
export function WindowFailed() {
  return (
    <Notice
      id="unloaded"
      title="{{title}}"
      text="{{text}}"
      action={
        <a href="{{href}}" className={buttonVariants()}>
          {"{{retry}}"}
        </a>
      }
    />
  );
}
