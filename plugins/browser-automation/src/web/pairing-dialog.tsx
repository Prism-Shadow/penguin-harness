/**
 * Connecting the user's own Chrome: three steps — install the PenguinHarness Browser extension
 * (from the Chrome Web Store, or from the release zip where the store is out of reach), open its
 * pairing page, paste the server's address and a one-time code —
 * as a dialog ("Connect your Chrome…" in the Browser panel's menu, Settings › Browser) and inline
 * in the panel while no Chrome is paired.
 *
 * The address is this page's own origin: the one the browser reaches the server at, which is the
 * right one behind a reverse proxy, where the server cannot know it. The code comes from the
 * window's one pairing code (pairing-code.ts): ten minutes, one use, replaced on request.
 *
 * The dialog waits for the server's word that a Chrome connected — the next one after it opened,
 * so connecting another Chrome while one is connected waits for the new one — then says so and
 * closes itself.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { DownloadIcon, PuzzleIcon } from "lucide-react";
import {
  Button,
  CopyButton,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Link,
  Spinner,
  Status,
} from "@prismshadow/penguin-kit";
import { ReportIssueAction } from "@prismshadow/penguin-ui";
import { S } from "./strings";
import { browserState, subscribeBrowser } from "./browser-store";
import {
  ensurePairingCode,
  forgetPairingCode,
  pairingCode,
  pairingCodeExpired,
  subscribePairingCode,
  type PairingCodeState,
} from "./pairing-code";

/** The extension's Chrome Web Store listing: the recommended install, which Chrome keeps updated. */
export const EXTENSION_STORE_URL =
  "https://chromewebstore.google.com/detail/penguinharness-browser/dodgfhpcbmkjfcbgnoidablfgjjhhmgp";

/**
 * The extension's release zip, loaded unpacked where the store is out of reach. The manifest's
 * pinned key gives it the store listing's id, so either install pairs the same way.
 */
export const EXTENSION_DOWNLOAD_URL =
  "https://github.com/Prism-Shadow/penguin-harness/releases/latest/download/penguin-browser-extension.zip";

/** How long "Connected" shows before the dialog closes itself. */
const CLOSE_AFTER_MS = 1200;

/** An ISO time as the local clock reads it, HH:mm. */
function clockTime(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** One value the user copies into the extension: its name, the value in the code face, Copy. */
function CopyValue({
  label,
  value,
  note,
  testId,
}: {
  label: string;
  value: string;
  note?: ReactNode;
  testId: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      {/* A well: the value breaks anywhere inside it, so a long code fills each line to the
          well's edge (never one stray character on a line of its own), and Copy holds the first
          line's end whatever the value's length. */}
      <div className="flex items-start gap-1 rounded-md bg-muted/50 py-1 ps-2.5 pe-1">
        <code
          data-testid={testId}
          className="min-w-0 flex-1 self-center font-mono text-sm font-medium break-all"
        >
          {value}
        </code>
        <CopyButton value={value} aria-label={`${S.common.copy}: ${label}`} />
      </div>
      {note}
    </div>
  );
}

/** The code's slot: the code with its expiry, or why there is none, with "New code". */
function CodeValue({ state, now }: { state: PairingCodeState; now: number }) {
  const renew = (
    <Button variant="link" size="sm" onClick={() => void ensurePairingCode(true)}>
      {S.builtinBrowser.pairNewCode}
    </Button>
  );
  if (state.status === "ready" && !pairingCodeExpired(state, now)) {
    return (
      <CopyValue
        label={S.builtinBrowser.pairCode}
        value={state.code}
        testId="browser-pairing-code"
        note={
          <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {S.builtinBrowser.pairCodeExpiry(clockTime(state.expiresAt))}
            {renew}
          </p>
        }
      />
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground">{S.builtinBrowser.pairCode}</p>
      <div className="flex flex-wrap items-center gap-1 text-xs">
        {state.status === "failed" ? (
          <span className="text-destructive">
            {S.builtinBrowser.pairCodeFailed(state.failure.text)}
            {state.failure.report !== null && (
              <>
                {" "}
                <ReportIssueAction report={state.failure.report} />
              </>
            )}
          </span>
        ) : state.status === "ready" ? (
          <span className="text-muted-foreground">{S.builtinBrowser.pairCodeExpired}</span>
        ) : (
          <Spinner aria-label={S.common.loading} />
        )}
        {state.status !== "loading" && state.status !== "idle" && renew}
      </div>
    </div>
  );
}

/**
 * The three steps with the address and the code. Showing them asks for a code when the window
 * holds no fresh one, and re-renders when the one shown lapses.
 */
export function PairingSteps({ origin }: { origin: string }) {
  const state = useSyncExternalStore(subscribePairingCode, pairingCode, pairingCode);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    void ensurePairingCode();
  }, []);
  const expiresAt = state.status === "ready" ? Date.parse(state.expiresAt) : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  return (
    <ol className="flex list-decimal flex-col gap-4 ps-5 text-sm marker:text-muted-foreground">
      <li>
        <div className="flex flex-col items-start gap-1">
          <p>{S.builtinBrowser.pairStepInstall}</p>
          <Link href={EXTENSION_STORE_URL} external variant="standalone">
            <PuzzleIcon aria-hidden className="me-1 size-4" />
            {S.builtinBrowser.pairStore}
          </Link>
          {/* The zip is the way round a store the network cannot reach: a quieter second option. */}
          <p className="mt-2 text-xs text-muted-foreground">
            {S.builtinBrowser.pairStepInstallZip}
          </p>
          <Link href={EXTENSION_DOWNLOAD_URL} external variant="standalone" className="text-xs">
            <DownloadIcon aria-hidden className="me-1 size-3.5" />
            {S.builtinBrowser.pairDownload}
          </Link>
        </div>
      </li>
      <li>
        <p>{S.builtinBrowser.pairStepOpen}</p>
      </li>
      <li>
        <div className="flex flex-col gap-3">
          <p>{S.builtinBrowser.pairStepPaste}</p>
          <CopyValue
            label={S.builtinBrowser.pairServer}
            value={origin}
            testId="browser-pairing-server"
          />
          <CodeValue state={state} now={now} />
        </div>
      </li>
    </ol>
  );
}

/** The dialog's foot: waiting for the extension, then connected. */
export function PairingStatus({ connected }: { connected: boolean }) {
  return (
    <p role="status" className="flex items-center text-sm text-muted-foreground">
      {connected ? (
        <Status status="success">{S.builtinBrowser.pairConnected}</Status>
      ) : (
        <span className="flex items-center gap-2">
          <Spinner aria-hidden />
          {S.builtinBrowser.pairWaiting}
        </span>
      )}
    </p>
  );
}

/**
 * Whether a Chrome connected after the dialog opened: the server's word on the user's Chrome
 * counted past the count it opened at, the latest of them a connection.
 */
export function connectedSince(
  openedAt: number,
  news: { seq: number; last: string | null },
): boolean {
  return news.seq > openedAt && news.last === "connected";
}

export function PairingDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const readNews = () => browserState().extension;
  const news = useSyncExternalStore(subscribeBrowser, readNews, readNews);
  // The count at the opening: the news after it is what the dialog waits for.
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  useEffect(() => {
    setOpenedAt(open ? browserState().extension.seq : null);
  }, [open]);
  const connected = openedAt !== null && connectedSince(openedAt, news);

  useEffect(() => {
    if (!connected) return;
    forgetPairingCode();
    const timer = window.setTimeout(onClose, CLOSE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [connected, onClose]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.builtinBrowser.pairTitle}</DialogTitle>
        </DialogHeader>
        {open && <PairingSteps origin={window.location.origin} />}
        <PairingStatus connected={connected} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {S.common.close}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
