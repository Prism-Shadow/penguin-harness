/**
 * The chat page's place when its conversation has gone: deleted in another window or on another
 * device while it was open here, or a link to one that does not exist. It says so and stays, so
 * nothing typed after that lands in another conversation. What was not sent stays with it, the
 * messages in the queue, the words in the box and the files beside them, to go on with here, to
 * copy or to start a new chat with. The box is for words alone: nothing is sent from here.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  Button,
  CopyButton,
  Label,
  Spinner,
  Textarea,
} from "@prismshadow/penguin-kit";
import { FileTextIcon, SearchXIcon, Trash2Icon } from "lucide-react";
import { S, formatBytes, usePageArrival } from "@prismshadow/penguin-web/internal";
import type { AttachmentTray, TraySnapshot } from "@prismshadow/penguin-web/internal";

import { PaneState } from "./body/transcript-parts";

const NO_FILES: TraySnapshot = { images: [], audio: [], files: [] };
const never = () => () => {};

export function GoneConversation({
  deleted,
  typed,
  onTextChange,
  keep,
  tray,
  onNewChat,
  onOverview,
}: {
  /** This window heard that it was deleted. Otherwise the server does not have it for this user. */
  deleted: boolean;
  /** What was typed in it and not sent. */
  typed: () => string;
  onTextChange: (text: string) => void;
  /** Stores that text at once: whoever deleted the conversation has cleared it from this browser. */
  keep: (text: string) => void;
  /** What was attached in it and not sent; null until that is known. */
  tray: AttachmentTray | null;
  /** Starts a new chat with the text and the files waiting in it; null in company mode. */
  onNewChat: ((text: string) => void) | null;
  onOverview: () => void;
}) {
  const [left, setLeft] = useState(typed);
  const [text, setText] = useState(left);
  /** The files that went along: their tray is the new chat's now. */
  const [passedOn, setPassedOn] = useState<AttachmentTray | null>(null);
  const mine = tray === passedOn ? null : tray;
  const { images, files } = useSyncExternalStore(
    mine?.subscribe ?? never,
    mine?.getSnapshot ?? (() => NO_FILES),
  );
  const attached = images.length > 0 || files.length > 0;
  // Runs again each time the page is shown again: by then the box can hold more than was left.
  const now = useRef(text);
  now.current = text;
  // What went along into a new chat stays drawn until the page has gone, and is not here when it
  // comes back. The page is kept as it was in between.
  const wentAlong = useRef<{ tray: AttachmentTray | null } | null>(null);
  const arrival = usePageArrival();
  useLayoutEffect(() => {
    if (wentAlong.current === null) return;
    setPassedOn(wentAlong.current.tray);
    wentAlong.current = null;
    now.current = "";
    setLeft("");
    setText("");
    // `arrival` is no value read here: see composer-autofocus.ts.
  }, [arrival]);
  useEffect(() => keep(now.current), [keep]);
  // The box that had the caret is gone, in the middle of a word perhaps: this one goes on with it.
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (box.current === null || (at !== null && at !== document.body)) return;
    box.current.focus();
    box.current.setSelectionRange(box.current.value.length, box.current.value.length);
  }, []);
  const id = useId();
  return (
    <PaneState
      icon={deleted ? <Trash2Icon /> : <SearchXIcon />}
      // The conversation is gone from under whoever cannot see that: they hear it.
      title={<span role="alert">{deleted ? S.chat.sessionDeleted : S.chat.sessionNotFound}</span>}
      description={deleted ? null : S.chat.sessionNotFoundHint}
    >
      {(left !== "" || attached) && (
        <div className="flex w-full flex-col gap-2">
          <Label htmlFor={left === "" ? undefined : id}>{S.chat.typedBefore}</Label>
          {left !== "" && (
            <Textarea
              ref={box}
              id={id}
              value={text}
              onChange={(e) => {
                // Typed on after the press, when the page was held back: these words stay here.
                wentAlong.current = null;
                setText(e.target.value);
                onTextChange(e.target.value);
              }}
              className="max-h-60 resize-none text-wrap"
            />
          )}
          {attached && (
            <AttachmentGroup className="w-full text-start">
              {images.map((image) => (
                <Attachment key={image.id} size="sm" className="rounded-lg p-0">
                  <AttachmentMedia
                    variant={image.thumbUrl === null ? "icon" : "image"}
                    className="aspect-auto h-11 w-20 rounded-[inherit]"
                  >
                    {image.thumbUrl === null ? (
                      <Spinner />
                    ) : (
                      <img src={image.thumbUrl} alt={S.chat.imageAlt} />
                    )}
                  </AttachmentMedia>
                </Attachment>
              ))}
              {files.map((file) => (
                <Attachment key={file.id} size="sm" className="max-w-60 rounded-lg">
                  <AttachmentMedia variant="icon">
                    <FileTextIcon />
                  </AttachmentMedia>
                  <AttachmentContent className="min-w-24 pe-2">
                    <AttachmentTitle>{file.name}</AttachmentTitle>
                    <AttachmentDescription>{formatBytes(file.size)}</AttachmentDescription>
                  </AttachmentContent>
                </Attachment>
              ))}
            </AttachmentGroup>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onNewChat ? (
          <Button
            onClick={() => {
              wentAlong.current = { tray };
              onNewChat(text);
            }}
          >
            {text.trim() || attached ? S.chat.newChatWithTyped : S.nav.newChat}
          </Button>
        ) : (
          <Button onClick={onOverview}>{S.company.backToOverview}</Button>
        )}
        {text.trim() && (
          <CopyButton variant="outline" size="default" value={text}>
            {S.common.copy}
          </CopyButton>
        )}
      </div>
    </PaneState>
  );
}
