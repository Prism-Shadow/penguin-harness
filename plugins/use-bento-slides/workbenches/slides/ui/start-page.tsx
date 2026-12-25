import { useEffect, useState, type ReactNode } from "react";
import { MoreHorizontalIcon, PlusIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Item,
  ItemContent,
  ItemDescription,
  ItemHeader,
  ItemTitle,
  PageFrame,
  PageFrameBleed,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { createDeck, openDeck, page, refreshDecks } from "./deck.js";
import { MessageBox } from "./message-box.js";
import { takeStartChoice } from "./models.js";
import { SlidePicture } from "./slide-picture.js";
import { blankDeck, sampleDeck } from "./starters.js";
import { S, locale } from "./strings.js";
import { ask, setDraft, talk } from "./talk.js";
import { type TemplateId, deckTemplates, templateDeck } from "./templates.js";
import type { Cover, DeckDoc, DeckRow } from "./types.js";

const coverOf = (doc: DeckDoc): Cover => ({
  size: doc.size,
  theme: doc.theme,
  slide: doc.slides[0]!,
});

/** A deck as its first slide, with its name under it. */
function DeckItem({
  picture,
  title,
  about,
  small = false,
  ...props
}: {
  picture: ReactNode;
  title: string;
  about?: string;
  small?: boolean;
  onClick: () => void;
} & { [data: `data-${string}`]: string }) {
  return (
    <Item
      render={<button type="button" />}
      className={cn("h-full content-start p-1.5", small && "w-36")}
      {...props}
    >
      <ItemHeader>{picture}</ItemHeader>
      <ItemContent className={cn("px-1 pb-1", !small && "pe-8")}>
        <ItemTitle>{title}</ItemTitle>
        {about && <ItemDescription>{about}</ItemDescription>}
      </ItemContent>
    </Item>
  );
}

const DeckGrid = ({ children }: { children: ReactNode }) => (
  <div className="-mx-1.5 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
    {children}
  </div>
);

/** One row at every width, a step smaller than the decks people come back for. */
const Strip = ({ children }: { children: ReactNode }) => (
  <PageFrameBleed aria-label={S.layouts}>
    <div className="-mx-1.5 flex w-max gap-2">{children}</div>
  </PageFrameBleed>
);

function Compose() {
  const text = talk.use((s) => s.startDraft);
  const setText = (startDraft: string) => talk.set({ startDraft });
  const [busy, setBusy] = useState(false);
  async function create(about: string) {
    if (busy) return;
    setBusy(true);
    const title = about.split(/[\n。.!?！？]/)[0]!.slice(0, 40) || S.untitled;
    try {
      await createDeck(title, blankDeck(title));
    } catch {
      toast.error(S.createFailed);
      setBusy(false);
      return;
    }
    setText("");
    try {
      const model = await takeStartChoice();
      await ask(about, model);
    } catch (error) {
      // The deck is there and open: what was asked waits in its own message box.
      setDraft(about);
      toast.error(S.choiceFailed(String((error as Error).message || error)));
    }
  }
  return (
    <MessageBox
      start
      text={text}
      onText={setText}
      hints={[S.startPlaceholder, S.startShort]}
      onSend={create}
    />
  );
}

export type Starter = "blank" | TemplateId;

function Layouts({ onStart }: { onStart: (from: Starter) => void }) {
  const [sample, setSample] = useState<DeckDoc | null>(null);
  useEffect(() => {
    sampleDeck().then(setSample, () => {});
  }, []);
  return (
    <Section id="templates">
      <SectionHeader>
        <SectionTitle>{S.layouts}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <Strip>
          <DeckItem
            small
            data-template="blank"
            title={S.blankDeck}
            onClick={() => onStart("blank")}
            picture={
              <span className="relative w-full">
                <SlidePicture cover={null} />
                <PlusIcon className="absolute inset-0 m-auto text-muted-foreground" />
              </span>
            }
          />
          {deckTemplates(locale).map(({ id, label, title }) => (
            <DeckItem
              small
              key={id}
              data-template={id}
              title={label}
              onClick={() => onStart(id)}
              picture={<SlidePicture cover={coverOf(templateDeck(locale, id, title))} />}
            />
          ))}
          <DeckItem
            small
            data-template="sample"
            title={S.sample}
            onClick={() =>
              void sampleDeck()
                .then((doc) => createDeck(doc.title!, doc))
                .catch(() => toast.error(S.sampleFailed))
            }
            picture={<SlidePicture cover={sample && coverOf(sample)} />}
          />
        </Strip>
      </SectionContent>
    </Section>
  );
}

const dates = new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function Deck({
  deck,
  onRename,
  onRemove,
}: {
  deck: DeckRow;
  onRename: () => void;
  onRemove: () => void;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className="relative" />}>
        <DeckItem
          data-open-deck={deck.id}
          title={deck.title}
          about={`${S.slides(deck.slides)} · ${dates.format(deck.mtimeMs)}`}
          onClick={() => void openDeck(deck.id).catch(() => toast.error(S.openFailed))}
          picture={<SlidePicture cover={deck.cover ?? null} />}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`${S.more} · ${deck.title}`}
                className="absolute end-2.5 bottom-8"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem hotkey="r" onClick={onRename}>
              {S.rename}
            </DropdownMenuItem>
            <DropdownMenuItem hotkey="d" variant="destructive" onClick={onRemove}>
              {S.remove}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem hotkey="r" onClick={onRename}>
          {S.rename}
        </ContextMenuItem>
        <ContextMenuItem hotkey="d" variant="destructive" onClick={onRemove}>
          {S.remove}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function Recent(props: { onRename: (deck: DeckRow) => void; onRemove: (deck: DeckRow) => void }) {
  const decks = page.use((s) => s.decks);
  const list = page.use((s) => s.list);
  return (
    <Section id="recent-decks">
      <SectionHeader>
        <SectionTitle>{S.recent}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        {list === "error" && (
          <Alert>
            <AlertTitle>{S.listFailed}</AlertTitle>
            <AlertAction>
              <Button size="sm" variant="outline" onClick={() => void refreshDecks()}>
                {S.retry}
              </Button>
            </AlertAction>
          </Alert>
        )}
        {/* The last list stays usable through a read that failed. */}
        {decks.length > 0 ? (
          <DeckGrid>
            {decks.map((deck) => (
              <Deck
                key={deck.id}
                deck={deck}
                onRename={() => props.onRename(deck)}
                onRemove={() => props.onRemove(deck)}
              />
            ))}
          </DeckGrid>
        ) : list === "loading" ? (
          <DeckGrid>
            {[0, 1, 2, 3].map((n) => (
              <Skeleton key={n} className="m-1.5 aspect-video" />
            ))}
          </DeckGrid>
        ) : (
          list === "ready" && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{S.empty}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )
        )}
      </SectionContent>
    </Section>
  );
}

export function StartPage({
  onStart,
  onRename,
  onRemove,
}: {
  onStart: (from: Starter) => void;
  onRename: (deck: DeckRow) => void;
  onRemove: (deck: DeckRow) => void;
}) {
  return (
    <PageFrame className="min-h-0 flex-1" contentClassName="gap-10">
      <div className="mx-auto w-full max-w-2xl pt-6">
        <Compose />
      </div>
      <Layouts onStart={onStart} />
      <Recent onRename={onRename} onRemove={onRemove} />
    </PageFrame>
  );
}
