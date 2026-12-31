/**
 * What a stop hook tells the reader (`ChatModule.hookViews`, PRFC-0060). A hook that put a
 * `notice` in its `output` gets a row of its own in the conversation: drawn by the component
 * contributed for that hook, or, while there is none or when it throws, the notice as Markdown
 * under the hook's name.
 */
import { useCallback, useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import type { HookView } from "@prismshadow/penguin-web-plugin";
import { Md } from "@prismshadow/penguin-ui";
import { S, useLocale } from "@prismshadow/penguin-web/internal";
import type { HookNoteItem } from "@prismshadow/penguin-web/internal";
import { Guard, contributedStore } from "./contributed";
import type { Contributed } from "./contributed";

export interface HookViewEntry extends Contributed {
  /** The hook package's name, as its `hook` events carry it. */
  hook: string;
  view: HookView;
}

const views = contributedStore<HookViewEntry>();
export const setHookViews = views.setBuiltIn;
export const setRuntimeHookViews = views.setAtRunTime;

export function HookNote({
  item,
  sessionId,
  fill,
}: {
  item: HookNoteItem;
  sessionId: string;
  fill?: ((text: string) => void) | undefined;
}): ReactElement {
  const { hook, output } = item;
  const drawing = useCallback(
    () => views.first((entry) => entry.hook === hook)?.view ?? null,
    [hook],
  );
  const View = useSyncExternalStore(views.subscribe, drawing, drawing);
  const { locale } = useLocale();
  const plain = (
    <>
      <p className="mb-1.5 text-xs text-fg-subtle">
        {S.chat.hookNote} <span className="font-mono">{hook}</span>
      </p>
      <div className="md-body">
        <Md text={item.said} />
      </div>
    </>
  );
  return (
    <div className="anim-msg mt-3 mb-6">
      {View === null ? (
        plain
      ) : (
        <Guard what={`What the hook ${hook} says`} fallback={plain}>
          <View
            output={output}
            sessionId={sessionId}
            lang={locale}
            {...(fill !== undefined ? { fill } : {})}
          />
        </Guard>
      )}
    </div>
  );
}
