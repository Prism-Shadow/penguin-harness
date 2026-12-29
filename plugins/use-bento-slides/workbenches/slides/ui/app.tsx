// The AI PPT page: the decks to open or have made, and the open one, which is the Bento editor in a
// sandboxed frame with the conversation about it at its side.
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AppTitleRow,
  type AppTitleRowButton,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  FileUpload,
  FileUploadOverlay,
  toast,
  useFileUpload,
  useUnsavedChanges,
} from "@prismshadow/penguin-kit";
import { captureSave, pressedAround } from "./bridge.js";
import {
  type Sync,
  createDeck,
  deckPage,
  download,
  page,
  playerHtml,
  pressInEditor,
  savedSnapshot,
  saveCurrent,
  setSide,
  showFiles,
  start,
} from "./deck.js";
import { DeckPage } from "./deck-page.js";
import {
  ChoiceDialog,
  CreateDialog,
  HistoryDialog,
  LeaveDialog,
  RemoveDialog,
  RenameDialog,
} from "./dialogs.js";
import { loadChoices, useConfirm } from "./models.js";
import { exportPowerPoint } from "./powerpoint.js";
import { type Starter, StartPage } from "./start-page.js";
import { S, locale } from "./strings.js";
import { deckFromHtml, parseDeck } from "./sync.js";
import type { DeckDoc, DeckRow } from "./types.js";

type Dialog =
  | { kind: "create"; from: Starter }
  | { kind: "rename" | "remove"; deck: DeckRow }
  | { kind: "history" };

async function importFile(file: File) {
  try {
    const text = await file.text();
    const doc = /\.json$/i.test(file.name) ? parseDeck(text) : deckFromHtml(text);
    await createDeck(doc.title || file.name.replace(/\.(bento\.)?(html|json)$/i, ""), doc);
  } catch (error) {
    toast.error(S.importFailed(error instanceof Error ? error.message : String(error)));
  }
}

async function exportAs(suffix: string, make: (doc: DeckDoc) => Blob | string | Promise<Blob>) {
  const { open } = page.get();
  if (!open) return;
  try {
    const doc = await savedSnapshot(open);
    await download(doc.title, suffix, await make(doc));
  } catch (error) {
    toast.error(
      (error as Error).message === "unsupportedPowerPoint"
        ? S.unsupportedPowerPoint
        : S.transferFailed,
    );
  }
}

/** The save key, wherever in the app the focus is while this page is the one in use. */
function useSaveKey() {
  useEffect(() => {
    const save = (event: Event) => {
      if (page.get().open && captureSave(event)) void saveCurrent();
    };
    window.addEventListener("keydown", save, true);
    let host: Window | null = null;
    const hear = (event: Event) => {
      const onRow = document.documentElement.hasAttribute("data-title-row");
      if (pressedAround(event, window.frameElement, host!, onRow)) save(event);
    };
    try {
      if (window.parent !== window) {
        window.parent.addEventListener("keydown", hear, true);
        host = window.parent;
      }
    } catch {
      // The app around this page can be of another origin: its keys are its own.
    }
    const leave = () => host?.removeEventListener("keydown", hear, true);
    window.addEventListener("pagehide", leave, { once: true });
    return () => {
      window.removeEventListener("keydown", save, true);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
}

const SAVE_KEYS = /Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘S" : "Ctrl+S";

/** What the page must not be left with unasked: only the editor has it. */
const UNSAVED: Sync[] = ["saving", "merged", "offline", "notSaved"];

function App() {
  const view = page.use((s) => s.view);
  const open = page.use((s) => s.open);
  const title = page.use((s) => s.title);
  const sync = page.use((s) => s.sync);
  const ready = page.use((s) => s.ready);
  const gone = page.use((s) => s.gone);
  const side = page.use((s) => s.side);
  const leaving = page.use((s) => s.leaving !== null);
  const asking = useConfirm() !== null || leaving;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [show, setShow] = useState<string | null>(null);
  const { open: pickFile } = useFileUpload();
  const endShow = useCallback(() => setShow(null), []);
  useSaveKey();
  useUnsavedChanges(gone || UNSAVED.includes(sync));
  useEffect(() => {
    void start();
    loadChoices();
  }, []);
  useEffect(() => {
    if (view !== "deck") setShow(null);
  }, [view]);

  const close = () => setDialog(null);
  const importDeck = { label: S.importDeck, onPress: pickFile };
  async function present() {
    if (!open) return;
    try {
      setShow(playerHtml(await savedSnapshot(open), open.token));
    } catch {
      toast.error(S.transferFailed);
    }
  }
  const waits = !ready || gone;
  const buttons: AppTitleRowButton[] = [
    {
      id: "file-button",
      label: S.fileMenu,
      menu: [
        [
          {
            id: "new",
            label: S.newDeck,
            onPress: () => setDialog({ kind: "create", from: "blank" }),
          },
          { id: "import", ...importDeck },
        ],
        [
          {
            id: "save",
            label: S.saveDeck,
            shortcut: SAVE_KEYS,
            disabled: waits,
            onPress: () => void saveCurrent(),
          },
          { id: "history", label: S.history, onPress: () => setDialog({ kind: "history" }) },
          {
            id: "properties",
            label: S.properties,
            disabled: waits,
            onPress: () => pressInEditor("properties"),
          },
        ],
        [
          {
            id: "pptx",
            label: S.pptx,
            disabled: waits,
            onPress: () => void exportAs("pptx", exportPowerPoint),
          },
          {
            id: "images",
            label: S.exportImages,
            disabled: waits,
            onPress: () => pressInEditor("images"),
          },
          {
            id: "export",
            label: S.exportDeck,
            disabled: waits,
            onPress: () => void exportAs("bento.html", deckPage),
          },
        ],
        [
          {
            id: "more",
            label: S.more,
            disabled: waits,
            menu: [
              {
                id: "pictures",
                label: S.compressPictures,
                onPress: () => pressInEditor("pictures"),
              },
              { id: "json", label: S.replaceJson, onPress: () => pressInEditor("json") },
              { id: "keys", label: S.shortcuts, onPress: () => pressInEditor("keys") },
            ],
          },
        ],
      ],
    },
    {
      id: "format",
      label: S.format,
      pressed: side === "format",
      hint: side === "format" ? S.hideFormat : S.showFormat,
      disabled: !ready,
      onPress: () => setSide(side === "format" ? null : "format"),
    },
    {
      id: "rail-toggle",
      label: S.askAi,
      pressed: side === "chat",
      hint: side === "chat" ? S.hideChat : S.showChat,
      onPress: () => setSide(side === "chat" ? null : "chat"),
    },
    {
      id: "present",
      label: S.present,
      icon: "play",
      primary: true,
      disabled: waits,
      onPress: () => void present(),
    },
  ];
  return (
    <div id="app" data-view={view} className="flex min-h-0 flex-1 flex-col">
      {view !== "deck" ? (
        <AppTitleRow
          title={S.startTitle}
          buttons={view === "start" ? [{ id: "start-import", ...importDeck }] : []}
          disabled={dialog !== null}
        />
      ) : show !== null ? (
        <AppTitleRow
          title={title}
          back={{ id: "player-close", label: S.backToEdit, onPress: endShow }}
        />
      ) : (
        <AppTitleRow
          title={title}
          status={sync && S[sync]}
          back={{ id: "show-decks", label: S.backToDecks, onPress: () => void showFiles() }}
          buttons={buttons}
          disabled={dialog !== null || asking}
        />
      )}
      {view === "deck" ? (
        <DeckPage show={show} onEndShow={endShow} />
      ) : view === "unsupported" ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{S.unsupportedTitle}</EmptyTitle>
            <EmptyDescription>{S.unsupportedBody}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <StartPage
          onStart={(from) => setDialog({ kind: "create", from })}
          onRename={(deck) => setDialog({ kind: "rename", deck })}
          onRemove={(deck) => setDialog({ kind: "remove", deck })}
        />
      )}
      {dialog?.kind === "create" && <CreateDialog from={dialog.from} onClose={close} />}
      {dialog?.kind === "rename" && <RenameDialog deck={dialog.deck} onClose={close} />}
      {dialog?.kind === "remove" && <RemoveDialog deck={dialog.deck} onClose={close} />}
      {dialog?.kind === "history" && open && <HistoryDialog deck={open} onClose={close} />}
      <ChoiceDialog />
      <LeaveDialog />
    </div>
  );
}

document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
createRoot(document.getElementById("root")!).render(
  <FileUpload
    className="h-dvh overflow-hidden"
    accept=".html,.json"
    value={[]}
    onValueChange={([file]) => file && void importFile(file)}
    onFileReject={() => toast.error(S.importKinds)}
  >
    <App />
    <FileUploadOverlay title={S.dropDeck} />
  </FileUpload>,
);
