/**
 * The conversation as the person has it: in the chat app they use, as that app draws a message.
 * The app is the reader's to choose; what is said is the same in every one of them.
 */
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { CHAT_APPS, said } from "./run";
import type { ChatApp, Round } from "./run";
import { ChatAppMark } from "./logos";
import type { AdaptersStrings, Reply } from "./strings";

const LOGO = `${import.meta.env.BASE_URL}penguin-logo.svg`;

function ReplyText({ reply }: { reply: Reply }) {
  const List = reply.ordered ? "ol" : "ul";
  return (
    <>
      <p>{reply.heading ? <b>{reply.head}</b> : reply.head}</p>
      <List>
        {reply.items.map(({ term, text }) => (
          <li key={text}>
            {term && <b>{term}</b>}
            {text}
          </li>
        ))}
      </List>
    </>
  );
}

export function ChatWindow({
  s,
  first,
  moment,
}: {
  s: AdaptersStrings;
  /** The app shown until the reader chooses another. */
  first: ChatApp;
  moment: number;
}) {
  const [app, setApp] = useState<ChatApp>(first);
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const step = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const at = (CHAT_APPS.indexOf(app) + by + CHAT_APPS.length) % CHAT_APPS.length;
    setApp(CHAT_APPS[at]!);
    tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[at]?.focus();
  };
  return (
    <div className="chat">
      <div ref={tabs} className="chat-tabs" role="tablist" aria-label={s.chatIn} onKeyDown={step}>
        {CHAT_APPS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${id}-${name}`}
            aria-controls={`${id}-chat`}
            aria-selected={name === app}
            aria-label={s.apps[name]}
            tabIndex={name === app ? 0 : -1}
            onClick={() => setApp(name)}
          >
            <span className="adapters-tile" aria-hidden="true">
              <ChatAppMark app={name} />
            </span>
            {name === app && <span aria-hidden="true">{s.apps[name]}</span>}
          </button>
        ))}
      </div>
      <div
        id={`${id}-chat`}
        role="tabpanel"
        aria-labelledby={`${id}-${app}`}
        className="look-panel chat-app"
        data-app={app}
      >
        <p className="chat-head">
          <img src={LOGO} alt="" width={28} height={28} />
          <strong>{s.agent}</strong>
          <small>{s.bot}</small>
        </p>
        {s.rounds.map(({ ask, reply }, i) => {
          const now = said(moment, i as Round);
          return (
            <div key={ask} className="chat-round" data-round={i}>
              <p className="chat-mine" data-said={now.question}>
                {ask}
              </p>
              <div className="chat-reply" data-said={now.reply}>
                <ReplyText reply={reply} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
