/**
 * The models of one provider, as a kit `Table` in an `InsetGroup`: a row per model, its columns what
 * models are chosen by, so two of them compare at a glance.
 *
 * - The name opens the model's dialog and covers its row (`TableRowButton`). Its maker's mark stands
 *   before it only where the rows' marks differ (OpenRouter), as one mark on every row says nothing.
 *   After it stand what the Project uses the model for and what lowers its price today.
 * - Abilities, the context window, the lifetime Tokens, and the input and output price billed right
 *   now; every bucket of the price is its hover note. A speed test adds its readings as a column.
 * - The key belongs to the provider, so a row speaks of one only where it differs: a key of its own,
 *   or none that reaches it. A model without a key is quiet, as it can't be used yet.
 * - A model id its provider cannot route has the warning and the way out in a row under it.
 *
 * A column gives way to the table's own width: first the Tokens, then the context, then the
 * abilities, and with these the two prices share a column. The dialog has them all. A long name takes
 * a second line, as models of one family differ at its end.
 */
import { memo, useMemo, useRef, type ReactNode } from "react";
import type { ProviderConnectionDto } from "@prismshadow/penguin-server/api";
import {
  Badge,
  Button,
  InsetGroupContent,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowButton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  formatTokenCount,
} from "@prismshadow/penguin-kit";
import {
  ClockIcon,
  CopyIcon,
  SlidersHorizontalIcon,
  TriangleAlertIcon,
  ZapIcon,
} from "lucide-react";
import {
  MENU_KEY,
  S,
  ThingMenu,
  cardPriceSlot,
  copyAndSay,
  discountedPrice,
  isFreeModel,
  modelTags,
  type CardPriceSlot,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import { ModelMark, oneMark } from "../brand-mark";
import { cardPrice, cardPriceNote, cardPriceText } from "./card-price";
import { inheritedConnection, rowKey } from "./connection";
import { canUse, modelLabelOf, unroutableFix, type RowState } from "./models-page";
import { formatLatency, tpsTone, ttftTone, type SpeedResult, type SpeedTone } from "./speed-test";

export type SpeedReading = SpeedResult | "pending";

/** What the page knows of one model beside its row. */
export interface ModelRowFacts {
  isDefault: boolean;
  isVisionModel: boolean;
  /** The bindings this model is chosen for, by name. */
  inUse: readonly string[];
  /** Those a tool model can serve, by name: what it is able to do. */
  serves: readonly string[];
  speed?: SpeedReading | undefined;
  /** Lifetime Tokens spent on it; absent for a model that has never run. */
  usedTokens?: number | undefined;
}

/** A speed reading's tone, on its icon: the figure stays quiet ink, readable in every tone. */
const TONE: Record<SpeedTone, string> = {
  green: "text-success",
  yellow: "text-warning",
  red: "text-destructive",
};

/** Where a column leaves (see the header); a head and its cells share the word. */
const AT = {
  abilities: "@max-md/models:hidden",
  context: "@max-lg/models:hidden",
  used: "@max-2xl/models:hidden",
  /** The two prices side by side, or on a phone under each other in one column. */
  prices: "@max-md/models:hidden",
  price: "@md/models:hidden",
} as const;

export function ModelTable({
  rows,
  group,
  answered = false,
  factsOf,
  currency,
  hourTick,
  onOpen,
  onMoveToCustom,
}: {
  rows: readonly RowState[];
  /** The provider's stored connection: what a row's blank fields follow. */
  group: ProviderConnectionDto | undefined;
  /** The provider's server has answered (canUse). */
  answered?: boolean;
  factsOf: (row: RowState) => ModelRowFacts;
  currency: Currency;
  /** Bumped on the hour: the cue to read a time-of-day price again. */
  hourTick: number;
  onOpen: (row: RowState) => void;
  /** Opens the dialog with the row already moved to Custom; absent for a member. */
  onMoveToCustom?: ((row: RowState) => void) | undefined;
}) {
  const facts = rows.map(factsOf);
  const speed = facts.some((f) => f.speed !== undefined);
  const used = facts.some((f) => (f.usedTokens ?? 0) > 0);
  const marks = useMemo(
    () =>
      !oneMark(
        rows.map((r) => ({
          provider: r.provider,
          modelId: r.modelId,
          name: modelLabelOf(r.displayName, r.modelId),
        })),
      ),
    [rows],
  );
  return (
    <InsetGroupContent>
      <div className="@container/models">
        <Table getScrollLabel={() => S.models.title}>
          <TableHeader>
            <TableRow>
              <TableHead>{S.models.columns.model}</TableHead>
              <TableHead className={AT.abilities}>{S.models.columns.abilities}</TableHead>
              <TableHead className={cn("text-end", AT.context)}>
                {S.models.columns.context}
              </TableHead>
              {used && (
                <TableHead className={cn("text-end", AT.used)}>{S.models.columns.used}</TableHead>
              )}
              {speed && <TableHead className="text-end">{S.models.columns.speed}</TableHead>}
              {[
                { words: S.models.columns.input, at: AT.prices },
                { words: S.models.bucketOutput, at: AT.prices },
                { words: `${S.models.columns.input} / ${S.models.bucketOutput}`, at: AT.price },
              ].map(({ words, at }) => (
                <TableHead key={words} className={cn("text-end", at)}>
                  {words}
                  <span className="block text-xs">{S.models.perMillion}</span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => (
              <ModelTableRow
                key={`${row.provider}:${row.modelId}`}
                row={row}
                group={group}
                answered={answered}
                facts={facts[i]!}
                columns={6 + Number(used) + Number(speed)}
                used={used}
                speed={speed}
                mark={marks}
                currency={currency}
                hourTick={hourTick}
                onOpen={onOpen}
                onMoveToCustom={onMoveToCustom}
              />
            ))}
          </TableBody>
        </Table>
      </div>
    </InsetGroupContent>
  );
}

function ModelTableRow({
  row,
  group,
  answered,
  facts,
  columns,
  used,
  speed,
  mark,
  currency,
  hourTick,
  onOpen,
  onMoveToCustom,
}: {
  row: RowState;
  group: ProviderConnectionDto | undefined;
  answered: boolean;
  facts: ModelRowFacts;
  columns: number;
  used: boolean;
  speed: boolean;
  mark: boolean;
  currency: Currency;
  hourTick: number;
  onOpen: (row: RowState) => void;
  onMoveToCustom?: ((row: RowState) => void) | undefined;
}) {
  const name = modelLabelOf(row.displayName, row.modelId);
  /** Saved before such an id was refused: every other sign of it is a request that fails. */
  const fix = unroutableFix(
    row.provider,
    row.modelId,
    row.clientType.trim() ||
      (inheritedConnection(row.provider, row.modelId, group).clientType ?? ""),
  );
  const key = rowKey(row, group);
  const usable = canUse(row, group, answered);
  const discount = useMemo(() => discountedPrice(row), [row, hourTick]);
  const priced = Boolean(row.cacheRead || row.cacheWrite || row.output);
  // What the seller bills right now; the stored numbers are the list price.
  const shown = discount
    ? discount.billed
    : {
        cacheRead: Number(row.cacheRead || "0"),
        cacheWrite: Number(row.cacheWrite || "0"),
        output: Number(row.output || "0"),
        ...row.modalityPrices,
      };
  const price = (bucket: "cacheRead" | "cacheWrite" | "output") =>
    cardPriceText(cardPriceSlot(shown, bucket), currency);
  const prices = (["cacheWrite", "output"] as const).map((bucket) => (
    <Price key={bucket} slot={cardPriceSlot(shown, bucket)} currency={currency} />
  ));
  const modalityNote =
    row.modalityPrices !== undefined ? cardPriceNote(shown, currency) : undefined;
  const tags = modelTags({
    isDefault: facts.isDefault,
    inUse: facts.inUse,
    // A tool model's image input is no chat ability.
    vision: row.vision && row.chatEligible !== false,
    audio: row.audioInput === true && row.chatEligible !== false,
    isVisionModel: facts.isVisionModel,
    fastMode: row.fastMode,
    // Its price column says so.
    free: false,
    discount,
  });
  const abilities = tags.filter((t) => ["vision", "audio", "fastMode"].includes(t.key));
  const standing = tags.filter((t) => !abilities.includes(t));

  // A word with a hover note lies over the row's button, or the pointer never reaches it. A press on
  // it opens the row all the same, and the focus is on the name again once the dialog closes.
  const button = useRef<HTMLButtonElement>(null);
  const noted = {
    className: "relative cursor-default",
    onClick: () => {
      button.current?.focus({ preventScroll: true });
      onOpen(row);
    },
  };
  /** Words with a hover note, which is also spoken after them. */
  const note = (text: string, body: ReactNode, className?: string) => (
    <Tooltip>
      <TooltipTrigger
        {...noted}
        render={<span className={cn("inline-flex items-center gap-1", className)} />}
      >
        {body}
        <span className="sr-only">, {text}</span>
      </TooltipTrigger>
      <TooltipContent className="whitespace-pre-line">{text}</TooltipContent>
    </Tooltip>
  );
  const badge = (id: string, label: string, title?: string, filled = false) => {
    const variant = filled ? ("secondary" as const) : ("outline" as const);
    return title === undefined ? (
      <Badge key={id} variant={variant}>
        {label}
      </Badge>
    ) : (
      <Tooltip key={id}>
        <TooltipTrigger {...noted} render={<Badge variant={variant} />}>
          {label}
        </TooltipTrigger>
        <TooltipContent>{title}</TooltipContent>
      </Tooltip>
    );
  };
  const priceNote = `${S.models.cardPriceTitle(price("cacheRead"), price("cacheWrite"), price("output"))}${
    modalityNote === undefined ? "" : `\n${modalityNote}`
  }`;

  return (
    <>
      <ThingMenu
        getItems={() => [
          {
            id: "open",
            label: S.common.open,
            icon: <SlidersHorizontalIcon />,
            group: "open",
            hotkey: MENU_KEY.open,
            onSelect: () => onOpen(row),
          },
          {
            id: "copy-id",
            label: S.models.copyModelId,
            icon: <CopyIcon />,
            group: "copy",
            hotkey: MENU_KEY.copy,
            onSelect: () => void copyAndSay(row.modelId),
          },
        ]}
        render={<TableRow data-model={`${row.provider}/${row.modelId}`} />}
      >
        {/* The name takes what the other columns leave, on as many lines as it needs there. */}
        <TableCell className="w-full max-w-0 min-w-36 whitespace-normal">
          <div className="flex items-center gap-2">
            {mark && <ModelMark provider={row.provider} modelId={row.modelId} name={name} />}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <TableRowButton
                ref={button}
                onClick={() => onOpen(row)}
                className={cn("min-w-0 wrap-anywhere", !usable && "text-muted-foreground")}
              >
                {name}
              </TableRowButton>
              {standing.map((t) => badge(t.key, t.label, t.title, t.tone === "info"))}
              {key.source === "model" && badge("key", S.models.ownKey, key.masked)}
              {!usable && group?.apiKeyMasked && badge("key", S.models.noKey)}
            </div>
          </div>
        </TableCell>
        <TableCell className={cn("text-muted-foreground", AT.abilities)}>
          <span className="flex gap-2">
            {(row.chatEligible === false ? facts.serves : abilities.map((t) => t.label)).map(
              (ability) => (
                <span key={ability}>{ability}</span>
              ),
            )}
          </span>
        </TableCell>
        <TableCell className={cn("text-end text-muted-foreground tabular-nums", AT.context)}>
          {row.contextWindow ? (
            formatTokenCount(Number(row.contextWindow))
          ) : (
            <Unknown words={S.models.cardContextUnknown} />
          )}
        </TableCell>
        {used && (
          <TableCell className={cn("text-end text-muted-foreground tabular-nums", AT.used)}>
            {(facts.usedTokens ?? 0) > 0 &&
              note(S.models.usedTokensTitle, formatTokenCount(facts.usedTokens!))}
          </TableCell>
        )}
        {speed && (
          <TableCell className="text-end text-muted-foreground tabular-nums">
            <Speed row={row} speed={facts.speed} note={note} />
          </TableCell>
        )}
        {isFreeModel(row) || !priced ? (
          [AT.prices, AT.price].map((at) => (
            <TableCell key={at} colSpan={at === AT.prices ? 2 : 1} className={cn("text-end", at)}>
              {isFreeModel(row) ? (
                S.models.freeBadge
              ) : (
                <span className="text-muted-foreground">
                  <Unknown words={S.models.priceUnknown} />
                </span>
              )}
            </TableCell>
          ))
        ) : (
          <>
            {prices.map((price, i) => (
              <TableCell key={i} className={cn("text-end tabular-nums", AT.prices)}>
                {note(priceNote, price)}
              </TableCell>
            ))}
            <TableCell className={cn("text-end tabular-nums", AT.price)}>
              {note(priceNote, prices, "flex-col items-end gap-0")}
            </TableCell>
          </>
        )}
      </ThingMenu>
      {fix !== null && (
        <TableRow>
          <TableCell colSpan={columns} className="whitespace-normal">
            <span className="flex flex-wrap items-center gap-2 text-xs">
              <TriangleAlertIcon className="size-3.5 shrink-0 text-warning" />
              <span className="min-w-40 flex-1">{S.models.vendorRowUnroutable}</span>
              {onMoveToCustom && (
                <Button size="xs" variant="outline" onClick={() => onMoveToCustom(row)}>
                  {S.models.moveToCustomGroup}
                </Button>
              )}
            </span>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** A bucket's price; what it is for stands under it where that isn't text. */
function Price({ slot, currency }: { slot: CardPriceSlot; currency: Currency }) {
  if (slot.tag === undefined || slot.tag === "tool") {
    return <span>{cardPriceText(slot, currency)}</span>;
  }
  return (
    <span className="flex flex-col items-end">
      {cardPrice(slot.usd, currency)}
      <span className="text-xs text-muted-foreground">{S.models.modalityTag[slot.tag]}</span>
    </span>
  );
}

/** A dash, spoken as what is not known. */
function Unknown({ words }: { words: string }) {
  return (
    <>
      <span aria-hidden>–</span>
      <span className="sr-only">{words}</span>
    </>
  );
}

/** One model's readings from its provider's speed test. */
const Speed = memo(function Speed({
  row,
  speed,
  note,
}: {
  row: RowState;
  speed: SpeedReading | undefined;
  note: (text: string, body: ReactNode, className?: string) => ReactNode;
}) {
  if (speed === undefined) return null;
  if (speed === "pending") {
    return (
      <span className="inline-flex items-center gap-1">
        <Spinner />
        {S.models.speedPending}
      </span>
    );
  }
  if (speed.skipped !== undefined) return note(speed.skipped, S.models.speedSkipped);
  if (!speed.ok) {
    return note(speed.message ?? S.models.speedFailed, S.models.speedFailed, "text-destructive");
  }
  // A tool model is not chatted with: one reading, how long its request took, which no colour
  // grades, as what is fast differs by job.
  if (row.chatEligible === false && speed.latencyMs !== undefined) {
    return note(S.models.latencyTitle, formatLatency(speed.latencyMs));
  }
  return (
    <span className="inline-flex items-center gap-2">
      {speed.ttftMs !== undefined &&
        note(
          S.models.ttftTitle,
          <>
            <ClockIcon className={cn("size-3", TONE[ttftTone(speed.ttftMs)])} />
            {Math.round(speed.ttftMs)}ms
          </>,
        )}
      {speed.tps !== undefined &&
        note(
          S.models.tpsTitle,
          <>
            <ZapIcon className={cn("size-3", TONE[tpsTone(speed.tps)])} />
            {speed.tps} tok/s
          </>,
        )}
    </span>
  );
});
