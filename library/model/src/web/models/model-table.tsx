/**
 * The models of one provider as the page's list: a kit `Table` in parts, one for each thing models
 * are for (model-kinds.ts), or one for each provider while a search runs. The columns are what
 * models are chosen by, so two of them compare at a glance, and are named once, over the first part.
 *
 * - The name opens the model's dialog and covers its row (`TableRowButton`). Its maker's mark stands
 *   before it only where the rows' marks differ (OpenRouter), as one mark on every row says nothing.
 *   After it stand, as quiet words, "Preview", what the Project uses the model for, and a key of its
 *   own, or none that reaches it while its provider has one.
 *   What the Project uses is the one of them in color.
 * - What it reads besides text, the context window, the lifetime Tokens once there are some, and the
 *   price billed right now for what goes in and what comes out, with what it saves before it. Every
 *   bucket of the price is its hover note. A speed test adds its readings as a column.
 * - A model id its provider cannot route has the warning and the way out in a row under it.
 *
 * In a table too narrow for the columns a row has two lines: the name over what it reads, the
 * context over the price. The Tokens are then in the model's dialog alone.
 */
import { memo, useMemo, useRef, type ReactNode } from "react";
import type { ProviderConnectionDto } from "@prismshadow/penguin-server/api";
import {
  Badge,
  Button,
  Modalities,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableGroupHead,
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
  copyAndSay,
  modelTags,
  redactSecrets,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import { ModelMark, oneMark } from "../brand-mark";
import { inheritedConnection, rowKey } from "./connection";
import { modelReads, previewName } from "./model-kinds";
import { Price, rowPrice } from "./model-price";
import { canUse, modelLabelOf, unroutableFix, type RowState } from "./models-page";
import { formatLatency, tpsTone, ttftTone, type SpeedResult, type SpeedTone } from "./speed-test";

export type SpeedReading = SpeedResult | "pending";

/** What the page knows of one model beside its row. */
export interface ModelRowFacts {
  isDefault: boolean;
  isVisionModel: boolean;
  /** The bindings this model is chosen for, by name. */
  inUse: readonly string[];
  speed?: SpeedReading | undefined;
}

/** A part of the table, with its heading. */
export interface ModelTablePart {
  id: string;
  name: string;
  /** How its heading looks, where that is more than the name. */
  title?: ReactNode;
  rows: readonly RowState[];
  /** The provider's stored connection: what a row's blank fields follow. */
  group: ProviderConnectionDto | undefined;
  /** The provider's server has answered (canUse). */
  answered?: boolean;
}

/** A speed reading's tone, on its icon: the figure stays quiet ink, readable in every tone. */
const TONE: Record<SpeedTone, string> = {
  green: "text-success",
  yellow: "text-warning-mark",
  red: "text-destructive",
};

/** Beside the readings of a speed test the context steps aside, for the names' sake. */
const BESIDE_SPEED = "@max-3xl/models:hidden";
/** Where the columns fold into two lines a row, and what stands only there. */
const WIDE = "@max-xl/models:hidden";
const NARROW = "@xl/models:hidden";

export function ModelTable({
  parts,
  factsOf,
  currency,
  hourTick,
  onOpen,
  onMoveToCustom,
}: {
  parts: readonly ModelTablePart[];
  factsOf: (row: RowState) => ModelRowFacts;
  currency: Currency;
  /** The page's one reading of the time (epoch ms), so prices, discounts and the sort go by the same hour. */
  hourTick: number;
  onOpen: (row: RowState) => void;
  /** Opens the dialog with the row already moved to Custom; absent for a member. */
  onMoveToCustom?: ((row: RowState) => void) | undefined;
}) {
  const shown = parts.map((part) => ({ ...part, facts: part.rows.map(factsOf) }));
  const facts = shown.flatMap((part) => part.facts);
  const speed = facts.some((f) => f.speed !== undefined);
  const marks = useMemo(
    () =>
      !oneMark(
        parts
          .flatMap((part) => part.rows)
          .map((r) => ({
            provider: r.provider,
            modelId: r.modelId,
            name: modelLabelOf(r.displayName, r.modelId),
          })),
      ),
    [parts],
  );
  const columns = 4 + Number(speed);
  return (
    // Beside a sidebar that folds, the list takes its other form as one (web-app/fold-forms.ts).
    <div data-fold-form="" className="@container/models">
      <Table size="lg" getScrollLabel={() => S.models.title}>
        <TableHeader>
          <TableRow>
            <TableGroupHead>
              <span className="flex items-baseline justify-between gap-3">
                {/* A cell under it is a model's name, in every part: the first part's own name is its body's. */}
                <span className="sr-only">{S.models.columns.model}</span>
                <span aria-hidden>{shown[0] && (shown[0].title ?? shown[0].name)}</span>
                <span className={cn("text-xs font-normal text-muted-foreground", NARROW)}>
                  {S.models.columns.price}
                </span>
              </span>
            </TableGroupHead>
            <TableHead className={cn("min-w-22", WIDE)}>{S.models.columns.reads}</TableHead>
            <TableHead className={cn("min-w-16 text-end", speed ? BESIDE_SPEED : WIDE)}>
              {S.models.columns.context}
            </TableHead>
            {speed && (
              <TableHead className={cn("text-end", WIDE)}>{S.models.columns.speed}</TableHead>
            )}
            <TableHead className={cn("min-w-52 text-end", WIDE)}>
              {S.models.columns.price}
            </TableHead>
          </TableRow>
        </TableHeader>
        {shown.map((part, at) => (
          <TableBody
            key={part.id}
            data-part={part.id}
            aria-label={at === 0 ? part.name : undefined}
          >
            {at > 0 && (
              <TableRow>
                <TableGroupHead colSpan={columns}>{part.title ?? part.name}</TableGroupHead>
              </TableRow>
            )}
            {part.rows.map((row, i) => (
              <ModelTableRow
                key={`${row.provider}:${row.modelId}`}
                row={row}
                group={part.group}
                answered={part.answered ?? false}
                facts={part.facts[i]!}
                columns={columns}
                speed={speed}
                mark={marks}
                currency={currency}
                hourTick={hourTick}
                onOpen={onOpen}
                onMoveToCustom={onMoveToCustom}
              />
            ))}
          </TableBody>
        ))}
      </Table>
    </div>
  );
}

function ModelTableRow({
  row,
  group,
  answered,
  facts,
  columns,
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
  speed: boolean;
  mark: boolean;
  currency: Currency;
  hourTick: number;
  onOpen: (row: RowState) => void;
  onMoveToCustom?: ((row: RowState) => void) | undefined;
}) {
  const label = modelLabelOf(row.displayName, row.modelId);
  const { name, preview } = previewName(label);
  /** Saved before such an id was refused: every other sign of it is a request that fails. */
  const fix = unroutableFix(
    row.provider,
    row.modelId,
    row.clientType.trim() ||
      (inheritedConnection(row.provider, row.modelId, group).clientType ?? ""),
  );
  const key = rowKey(row, group);
  const price = useMemo(
    () => rowPrice(row, currency, new Date(hourTick)),
    [row, currency, hourTick],
  );
  const reads = modelReads(row).filter((kind) => kind !== "text");

  // Words with a hover note lie over the row's button, or the pointer never reaches them. A press on
  // them opens the row all the same, and the focus is on the name again once the dialog closes.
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
  /** What stands after its name: what it is used for, then what is its own. */
  const words: {
    id: string;
    label: string;
    title?: string | undefined;
    chosen?: boolean;
  }[] = [
    ...(preview ? [{ id: "preview", label: S.models.preview }] : []),
    // What it reads and what it costs have columns of their own.
    ...modelTags({
      isDefault: facts.isDefault,
      inUse: facts.inUse,
      vision: false,
      isVisionModel: facts.isVisionModel,
      fastMode: row.fastMode,
      free: false,
    }).map((tag) => ({
      id: tag.key,
      label: tag.label,
      title: tag.title,
      chosen: tag.tone === "info",
    })),
  ];
  if (key.source === "model") words.push({ id: "key", label: S.models.ownKey, title: key.masked });
  else if (group?.apiKeyMasked && !canUse(row, group, answered)) {
    words.push({ id: "key", label: S.models.noKey });
  }
  const context = row.contextWindow ? formatTokenCount(Number(row.contextWindow)) : undefined;
  const tiles = <Modalities kinds={reads} {...noted} />;
  const reading = <Speed row={row} speed={facts.speed} note={note} />;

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
        render={
          <TableRow
            data-model={`${row.provider}/${row.modelId}`}
            // The warning under it belongs to it: no rule between the two.
            joined={fix !== null}
          />
        }
      >
        {/* The name takes what the other columns leave, on as many lines as it needs there. */}
        <TableCell wrap className="w-full">
          {/* In two lines the name stands as high as in one, so the first row stays where it is. */}
          <div className="flex items-center gap-2 @max-xl/models:pt-1">
            {mark && <ModelMark plain provider={row.provider} modelId={row.modelId} name={label} />}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex min-w-0 items-baseline justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <TableRowButton
                    ref={button}
                    onClick={() => onOpen(row)}
                    className="min-w-0 font-medium wrap-anywhere"
                  >
                    {name}
                  </TableRowButton>
                  {words.map(({ id, label, title, chosen }) => {
                    const word = title === undefined ? label : note(title, label);
                    return chosen ? (
                      <Badge key={id} data-word={id} color="blue">
                        {word}
                      </Badge>
                    ) : (
                      <span key={id} data-word={id} className="text-xs text-muted-foreground">
                        {word}
                      </span>
                    );
                  })}
                </div>
                <span
                  className={cn(
                    "shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums",
                    NARROW,
                  )}
                >
                  {context}
                </span>
              </div>
              <div
                className={cn(
                  "flex flex-wrap items-center justify-between gap-x-3 gap-y-1",
                  NARROW,
                )}
              >
                <span className="flex items-center gap-x-3 text-xs text-muted-foreground">
                  {tiles}
                  {reading}
                </span>
                <span className="ms-auto tabular-nums">
                  <Price price={price} note={note} />
                </span>
              </div>
            </div>
          </div>
        </TableCell>
        <TableCell className={WIDE}>{tiles}</TableCell>
        <TableCell
          className={cn("text-end text-muted-foreground tabular-nums", speed ? BESIDE_SPEED : WIDE)}
        >
          {context ?? <span className="sr-only">{S.models.cardContextUnknown}</span>}
        </TableCell>
        {speed && (
          <TableCell className={cn("text-end text-muted-foreground tabular-nums", WIDE)}>
            {reading}
          </TableCell>
        )}
        <TableCell className={cn("text-end tabular-nums", WIDE)}>
          <Price price={price} note={note} />
        </TableCell>
      </ThingMenu>
      {fix !== null && (
        <TableRow>
          <TableCell colSpan={columns} className="whitespace-normal">
            <span className="flex flex-wrap items-center gap-2 pb-1.5 text-xs">
              <TriangleAlertIcon className="size-3.5 shrink-0 text-warning-mark" />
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
    const said = speed.message === undefined ? S.models.speedFailed : redactSecrets(speed.message);
    return note(said, S.models.speedFailed, "text-destructive");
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
