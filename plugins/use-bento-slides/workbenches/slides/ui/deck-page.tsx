import { useEffect, useRef } from "react";
import {
  AlertAction,
  AlertBanner,
  AlertTitle,
  Button,
  Spinner,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { ChatPanel } from "./chat-panel.js";
import { focusEditor, keepCopy, page, setEditorFrame, setSide } from "./deck.js";
import { S } from "./strings.js";

/** The deck in show: the arrow keys turn its pages, Escape goes back to the editor. */
function Player({ html, token, onClose }: { html: string; token: string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    // The keys go where the focus is, and the press that began this was in another document.
    // A frame that already counts as focused here takes no focus again, so it is let go first.
    const take = () => {
      frame.current?.blur();
      window.focus();
      frame.current?.focus();
    };
    take();
    const hear = ({ source, data }: MessageEvent) => {
      if (source !== frame.current?.contentWindow || data?.token !== token) return;
      if (data.type === "playing") take();
      if (data.type === "close") onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("message", hear);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("message", hear);
      window.removeEventListener("keydown", key);
      // The keyboard goes back to the slides, not away with the player.
      window.focus();
      focusEditor();
    };
  }, [token, onClose]);
  return (
    <iframe
      ref={frame}
      id="player-frame"
      title={S.present}
      sandbox="allow-scripts"
      srcDoc={html}
      className="absolute inset-0 size-full bg-background"
    />
  );
}

export function DeckPage({ show, onEndShow }: { show: string | null; onEndShow: () => void }) {
  const open = page.use((s) => s.open);
  const ready = page.use((s) => s.ready);
  const gone = page.use((s) => s.gone);
  const chat = page.use((s) => s.side === "chat");
  if (!open) return null;
  return (
    <>
      {gone && (
        <AlertBanner variant="warning">
          <AlertTitle>{S.gone}</AlertTitle>
          <AlertAction>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void keepCopy().catch(() => toast.error(S.createFailed))}
            >
              {S.keepCopy}
            </Button>
          </AlertAction>
        </AlertBanner>
      )}
      <div className="relative flex min-h-0 flex-1">
        {/* Without room for both the chat stands in the slides' place. */}
        <div
          role="region"
          aria-label={S.frameTitle}
          className={cn("relative min-w-0 flex-1", chat && "max-lg:invisible")}
        >
          <iframe
            key={open.token}
            ref={setEditorFrame}
            id="editor"
            title={S.frameTitle}
            sandbox="allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox"
            inert={!ready}
            srcDoc={open.html}
            className="absolute inset-0 size-full"
          />
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center bg-background">
              <Spinner />
            </div>
          )}
        </div>
        {chat && <ChatPanel onClose={() => setSide(null)} />}
        {show !== null && <Player html={show} token={open.token} onClose={onEndShow} />}
      </div>
    </>
  );
}
