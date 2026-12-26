/** Playwright's reporter of the job "What the owner sees", with what its test hands it. */
export default class OwnerSeesReporter {
  onBegin(config: unknown, suite: { allTests(): unknown[] }): void;
  onError(error: { message?: string; value?: string }): void;
  onEnd(result: { status: string }): { status: string } | undefined;
  printsToStdio(): boolean;
}
