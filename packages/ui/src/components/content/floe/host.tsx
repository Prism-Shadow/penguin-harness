/**
 * What the page gives the Floe blocks on it. Two contexts:
 *
 * - The reply's actions are the ones the conversation already hands every reply (`A2uiActions`):
 *   whether this reply may still be answered, how text reaches the composer, the language, and
 *   where answers in progress are kept. A pick never sends anything.
 * - The Markdown renderer is the host's (`FloeMarkdownProvider`): the conversation passes the full
 *   reply pipeline, a page with no conversation its own light one. Without a provider the text is
 *   set as plain paragraphs, so this module pulls in no Markdown stack of its own.
 */
import { createContext, useContext, useSyncExternalStore } from "react";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { useA2uiActions } from "../a2ui/actions";
import type { A2uiActions } from "../a2ui/actions";
import type { RevealArrival } from "../prose/stream-arrivals";
import { FLOE_STRINGS } from "./strings";
import type { FloeStrings } from "./strings";

export interface FloeMarkdownProps {
  text: string;
  /** The text is still arriving. */
  streaming: boolean;
  /** The runs of `text` that have just arrived and are fading in, where the page fades text. */
  arrivals?: readonly RevealArrival[];
}

function PlainText({ text }: FloeMarkdownProps) {
  return (
    <>
      {text
        .split(/\n{2,}/)
        .filter((part) => part.trim() !== "")
        .map((part, i) => (
          <p key={i}>{part}</p>
        ))}
    </>
  );
}

const MarkdownContext = createContext<ComponentType<FloeMarkdownProps>>(PlainText);

/** Sets the renderer of the Markdown inside blocks. Pass a module constant: it is an element type. */
export function FloeMarkdownProvider({
  component,
  children,
}: {
  component: ComponentType<FloeMarkdownProps>;
  children?: ReactNode;
}): ReactElement {
  return <MarkdownContext.Provider value={component}>{children}</MarkdownContext.Provider>;
}

export function useFloeMarkdown(): ComponentType<FloeMarkdownProps> {
  return useContext(MarkdownContext);
}

export type FloeHost = A2uiActions;

export function useFloeHost(): FloeHost {
  return useA2uiActions();
}

const never = () => () => {};

/** What came of a message the reader sent after this reply, or undefined while nothing did. */
export function useLaterResult(text: string | undefined): string | undefined {
  const { later } = useFloeHost();
  const read = () => (text === undefined ? undefined : later?.resultOf(text));
  return useSyncExternalStore(later?.subscribe ?? never, read, read);
}

/** The blocks' own words in the reply's language. */
export function useFloeStrings(): FloeStrings {
  return FLOE_STRINGS[useA2uiActions().lang];
}
