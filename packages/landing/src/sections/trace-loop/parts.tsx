/** What the wide figure and the narrow one both show. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Case, Message } from "./records";
import { traceLoopStrings } from "./strings";

/** What was said in a conversation, line by line. */
export function Said({ messages }: { messages: readonly Message[] }) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  return (
    <div className="tl-talk">
      {messages.map((message) => (
        <p
          key={message.text}
          data-who={message.who}
          data-found={message.habit ? "habit" : message.fact ? "fact" : undefined}
        >
          <i>{message.who === "user" ? T.user : "Agent"}</i>
          <span>{message.text}</span>
        </p>
      ))}
    </div>
  );
}

/** Both versions' scores, case by case, and what follows from them. */
export function Versions({ cases, next }: { cases: readonly Case[]; next: string }) {
  return (
    <div className="tl-versions">
      {[1, 2].map((version) => (
        <div key={version}>
          <b>v{version}</b>
          {cases.map((item) => (
            <i key={item.name} data-lost={version === 1 && item.lost} />
          ))}
        </div>
      ))}
      <strong>{next}</strong>
    </div>
  );
}
