/**
 * The top of a saved model's dialog: what it is called, with its id to copy and its maker's page, and
 * the four things a model is chosen by. All of it is read from the row as saved; what can be changed
 * is in the fold below (model-dialog-details.tsx).
 */
import type { ReactNode } from "react";
import {
  CopyButton,
  DialogHeader,
  DialogTitle,
  Link,
  Modalities,
  PageHeader,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMedia,
  PageHeaderTitle,
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatValue,
  formatTokenCount,
  useModalityNames,
} from "@prismshadow/penguin-kit";
import { ArrowRightIcon } from "lucide-react";
import { S, type Currency } from "@prismshadow/penguin-web/internal";
import { catalogEntryFor, modelHomepageUrl } from "../../model-catalog/index";
import { ModelMark } from "../brand-mark";
import { modelMakes, modelReads, previewName } from "./model-kinds";
import { PriceLine, SAVING, rowPrice } from "./model-price";
import { modelLabelOf, type RowState } from "./models-page";

export function ModelHeader({ row, currency }: { row: RowState; currency: Currency }) {
  const label = modelLabelOf(row.displayName, row.modelId);
  const { name, preview } = previewName(label);
  const price = rowPrice(row, currency);
  const saving = typeof price === "object" ? price.saving : undefined;
  const homepage = modelHomepageUrl(row.provider, row.modelId);
  return (
    <DialogHeader>
      <PageHeader size="md">
        <PageHeaderMedia className="self-center">
          <ModelMark
            plain
            provider={row.provider}
            modelId={row.modelId}
            name={label}
            className="size-7"
          />
        </PageHeaderMedia>
        <PageHeaderContent>
          <PageHeaderTitle render={<DialogTitle />}>
            {name}
            {preview && (
              <span className="text-xs font-normal text-muted-foreground">{S.models.preview}</span>
            )}
            {saving && <span className={SAVING}>{saving.label}</span>}
          </PageHeaderTitle>
          <PageHeaderDescription
            render={<div />}
            className="flex flex-wrap items-center gap-x-3 gap-y-1"
          >
            <span className="flex min-w-0 items-center gap-1 font-mono text-xs wrap-anywhere">
              {row.modelId}
              <CopyButton size="icon-xs" value={row.modelId} aria-label={S.models.copyModelId} />
            </span>
            {homepage && (
              <Link href={homepage} external variant="standalone">
                {S.models.homepage}
              </Link>
            )}
          </PageHeaderDescription>
        </PageHeaderContent>
      </PageHeader>
    </DialogHeader>
  );
}

function Fact({
  label,
  children,
  under,
}: {
  label: string;
  children: ReactNode;
  under?: ReactNode;
}) {
  return (
    <Stat variant="outline" size="sm">
      <StatLabel>{label}</StatLabel>
      <StatValue>
        {children ?? <span className="text-muted-foreground">{S.models.facts.unknown}</span>}
      </StatValue>
      {under && <StatDescription>{under}</StatDescription>}
    </Stat>
  );
}

export function ModelFacts({
  row,
  currency,
  usedTokens,
}: {
  row: RowState;
  currency: Currency;
  /** Lifetime Tokens spent on it, 0 where it never ran; undefined until they are read. */
  usedTokens?: number | undefined;
}) {
  const facts = S.models.facts;
  const reads = modelReads(row);
  const makes = modelMakes(row);
  const from = useModalityNames(reads);
  const to = useModalityNames(makes);
  const price = rowPrice(row, currency);
  // What the provider's API says, else what the catalogue does; a cap of one's own says it too.
  const longest =
    row.maxOutputTokens ??
    catalogEntryFor(row.provider, row.modelId)?.maxOutputTokens ??
    (row.maxTokens === "" ? undefined : Number(row.maxTokens));
  const used = usedTokens === undefined ? undefined : formatTokenCount(usedTokens);
  return (
    <StatGroup columns={2} className="[--stat-gap:--spacing(2.5)]">
      <Fact
        label={facts.handles}
        under={
          <>
            {from} <span aria-hidden>→</span> {to}
          </>
        }
      >
        <Modalities named kinds={reads} />
        <ArrowRightIcon aria-hidden className="mx-1 size-4 text-muted-foreground" />
        <Modalities named kinds={makes} />
      </Fact>
      <Fact
        label={typeof price === "object" && !price.byToken ? facts.priceAlone : facts.price}
        under={
          typeof price === "object" && (
            <span className="flex flex-wrap gap-x-3">
              {price.list && <span>{facts.listPrice(price.list.join(" / "))}</span>}
              {price.billed.length > 1 && <span>{facts.cacheHit(price.cacheHit)}</span>}
              {price.hours && <span className="basis-full">{price.hours}</span>}
            </span>
          )
        }
      >
        {price === "free" ? S.models.freeBadge : price && <PriceLine figures={price.billed} />}
      </Fact>
      <Fact
        label={facts.context}
        under={longest !== undefined && used !== undefined && usedTokens !== 0 && facts.used(used)}
      >
        {row.contextWindow ? formatTokenCount(Number(row.contextWindow)) : undefined}
      </Fact>
      {longest === undefined ? (
        <Fact label={facts.usedAlone}>
          {used ?? (
            <>
              <span aria-hidden>–</span>
              <span className="sr-only">{facts.unknown}</span>
            </>
          )}
        </Fact>
      ) : (
        <Fact
          label={facts.maxOutput}
          under={row.maxTokens !== "" && facts.ownCap(formatTokenCount(Number(row.maxTokens)))}
        >
          {formatTokenCount(longest)}
        </Fact>
      )}
    </StatGroup>
  );
}
