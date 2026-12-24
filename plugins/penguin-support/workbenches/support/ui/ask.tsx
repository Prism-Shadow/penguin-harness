import { useRef, useState } from "react";
import {
  AppTitleRow,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PageFrame,
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Suggestion,
  Suggestions,
} from "@prismshadow/penguin-kit";
import { LONGEST, Refused, type Draft, type View } from "./shared.js";
import { toldBy } from "./tickets.js";

export function Ask({
  copy,
  store,
  go,
  first,
  draft,
  setDraft,
}: View & Draft & { first: boolean }) {
  const [refused, setRefused] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const send = async (text: string) => {
    if (!text.trim()) return;
    setRefused(null);
    try {
      const ticket = await store.send("/tickets", { text: text.trim() });
      if (!ticket) return;
      setDraft("");
      go(`/q/${ticket.id}`);
    } catch (error) {
      setRefused(toldBy(error, copy));
    }
  };
  return (
    <div className="flex h-dvh flex-col">
      <AppTitleRow
        title={first ? copy.title : copy.newTicket}
        {...(!first && {
          back: { id: "back", label: copy.allTickets, onPress: () => go("/") },
        })}
      />
      <PageFrame contentClassName="min-h-full max-w-3xl">
        <Empty className="px-0">
          <EmptyHeader className="max-w-none">
            <EmptyTitle className="text-2xl">{copy.ask}</EmptyTitle>
            <EmptyDescription>{copy.about}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="max-w-none">
            <div className="w-full text-start">
              <Refused>{refused}</Refused>
              <PromptInput variant="raised" onSubmit={({ text }) => send(text)}>
                <PromptInputBody>
                  <PromptInputTextarea
                    ref={field}
                    autoFocus={!first}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    hints={[copy.hint, copy.shortHint]}
                    aria-label={copy.question}
                    maxLength={LONGEST}
                    readOnly={store.busy}
                  />
                </PromptInputBody>
                <PromptInputFooter>
                  <PromptInputTools />
                  <PromptInputSubmit
                    status={store.busy ? "submitted" : "ready"}
                    aria-label={copy.submit}
                  />
                </PromptInputFooter>
              </PromptInput>
            </div>
            {first && (
              <Suggestions className="flex-wrap justify-center">
                {copy.examples.map((example) => (
                  <Suggestion
                    key={example}
                    suggestion={example}
                    onClick={() => {
                      setDraft(example);
                      field.current?.focus();
                    }}
                  />
                ))}
              </Suggestions>
            )}
          </EmptyContent>
        </Empty>
      </PageFrame>
    </div>
  );
}
