/** Every page here as plain markup, for scripts/generate.mjs. */
import { renderToStaticMarkup } from "react-dom/server";
import { ServerStarting } from "./server-starting";
import { SignInResult } from "./sign-in-result";
import { StageLooks, StartWindow, WindowFailed } from "./start-window";

export function renderPages(input: { steps: number; logo: string }) {
  return {
    startWindow: renderToStaticMarkup(<StartWindow steps={input.steps} />),
    stageLooks: renderToStaticMarkup(<StageLooks />),
    windowFailed: renderToStaticMarkup(<WindowFailed />),
    serverStarting: renderToStaticMarkup(<ServerStarting logo={input.logo} />),
    signInDone: renderToStaticMarkup(<SignInResult ok />),
    signInFailed: renderToStaticMarkup(<SignInResult ok={false} />),
  };
}
