/**
 * One provider beside the list: its header, one row about its connection, its models. Without a key
 * that row is the way to connect it.
 */
import { useEffect, useRef, type ReactNode } from "react";
import type { ProviderConnectionDto } from "@prismshadow/penguin-server/api";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  PageHeader,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMedia,
  PageHeaderTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { PlusIcon, StarIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import type { ModelProviderInfo } from "../../model-catalog/index";
import { ProviderMark } from "../brand-mark";
import { canUse, hasKey, keyStatusNote, keyStatusText, type RowState } from "./model-rows";

/** The provider's key in one line: its mask, or where another one comes from. */
function keyLine(
  rows: readonly RowState[],
  group: ProviderConnectionDto | undefined,
  answered: boolean,
): ReactNode {
  if (group?.apiKeyMasked) return S.models.keyLine(group.apiKeyMasked);
  const row = rows.find((r) => hasKey(r, group));
  if (row === undefined) {
    return rows.some((r) => canUse(r, group, answered))
      ? S.models.noKeyNeeded
      : S.models.notConnectedYet;
  }
  // The environment's key, or keys the models hold one by one.
  const from = keyStatusNote(row, group);
  return from !== undefined
    ? S.models.keyLine(keyStatusText(row, group), from)
    : S.models.keysPerModel;
}

export function ProviderPane({
  provider,
  rows,
  group,
  answered,
  favourite,
  onFavourite,
  onStopSpeedTest,
  balance,
  connection,
  menu,
  connect,
  onSignIn,
  onChangeKey,
  table,
  onAddModel,
  onAddPresets,
}: {
  provider: ModelProviderInfo;
  /** Its models in their order. */
  rows: readonly RowState[];
  group: ProviderConnectionDto | undefined;
  /** Its server has answered (canUse). */
  answered: boolean;
  favourite: boolean;
  onFavourite: () => void;
  /** While its speed test runs: stops it. The "…" menu starts one. */
  onStopSpeedTest?: { disabled: boolean; onClick: () => void } | undefined;
  balance?: ReactNode;
  connection?: ReactNode;
  /** The "…" menu. */
  menu: ReactNode;
  /** The way to connect it; absent once it can be used, and for a member. */
  connect?: ReactNode;
  /** Its sign-in, where its models work on other keys: their own, or the environment's. */
  onSignIn?: { disabled: boolean; onClick: () => void } | undefined;
  /** Opens its settings from the key's row; absent for a member. */
  onChangeKey?: (() => void) | undefined;
  table: ReactNode;
  /** Adds a model by hand, where the provider takes them. */
  onAddModel?: (() => void) | undefined;
  /** Adds the built-in models this Project lacks, where they are this provider's too. */
  onAddPresets?: (() => void) | undefined;
}) {
  // Connected, the card with the pressed button is gone: the keyboard goes on from the heading.
  const heading = useRef<HTMLHeadingElement>(null);
  const connecting = Boolean(connect);
  const before = useRef(connecting);
  useEffect(() => {
    if (before.current && !connecting && document.activeElement === document.body) {
      heading.current?.focus({ preventScroll: true });
    }
    before.current = connecting;
  }, [connecting]);
  const verb = favourite ? S.models.unpinGroup : S.models.pinGroup;
  return (
    <section data-provider={provider.id} className="flex flex-col gap-4">
      <PageHeader size="md">
        <PageHeaderMedia className="self-center">
          <ProviderMark plain id={provider.id} label={provider.label} className="size-8" />
        </PageHeaderMedia>
        {/* So narrow that its actions stay beside it on a phone. */}
        <PageHeaderContent className="basis-24">
          <PageHeaderTitle ref={heading} tabIndex={-1} render={<h2 />} className="outline-none">
            {provider.label}
          </PageHeaderTitle>
          <PageHeaderDescription render={<MetaLine />}>
            <MetaLineItem>{S.models.modelCount(rows.length)}</MetaLineItem>
            {provider.recommended && <MetaLineItem>{S.models.recommendedGroup}</MetaLineItem>}
          </PageHeaderDescription>
        </PageHeaderContent>
        <div className="flex items-center gap-1">
          {/* Its row gives way to connecting: a balance pinned beside the user name is unpinned here. */}
          {connect && balance}
          {onStopSpeedTest && (
            <Button
              size="sm"
              variant="outline"
              disabled={onStopSpeedTest.disabled}
              onClick={onStopSpeedTest.onClick}
            >
              <Spinner />
              {S.models.speedTestStop}
            </Button>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  data-pin=""
                  aria-pressed={favourite}
                  aria-label={`${S.models.pinGroup} ${provider.label}`}
                  onClick={onFavourite}
                />
              }
            >
              <StarIcon className={favourite ? "fill-current" : "fill-transparent"} />
            </TooltipTrigger>
            <TooltipContent>{verb}</TooltipContent>
          </Tooltip>
          {menu}
        </div>
      </PageHeader>
      {connect || (
        <Item variant="muted">
          <ItemContent>
            <ItemTitle>{keyLine(rows, group, answered)}</ItemTitle>
          </ItemContent>
          <ItemActions>
            {balance}
            {onSignIn && (
              <Button
                size="sm"
                variant="outline"
                disabled={onSignIn.disabled}
                onClick={onSignIn.onClick}
              >
                {S.models.signInAction}
              </Button>
            )}
            {connection ||
              (onChangeKey && (
                <Button size="sm" variant="outline" onClick={onChangeKey}>
                  {group?.apiKeyMasked ? S.models.changeKey : S.models.groupSettingsEntry}
                </Button>
              ))}
          </ItemActions>
        </Item>
      )}
      {rows.length > 0 ? (
        table
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{S.models.groupEmptyHint}</EmptyTitle>
          </EmptyHeader>
          {(onAddPresets ?? onAddModel) && (
            <EmptyContent>
              <Button size="sm" variant="outline" onClick={onAddPresets ?? onAddModel}>
                <PlusIcon />
                {onAddPresets ? S.models.addPresets : S.models.addToGroup}
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}
    </section>
  );
}
