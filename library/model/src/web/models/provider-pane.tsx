/**
 * One provider beside the Models page's list: its mark, name and key, what can be done with it, the
 * way to connect it while it has no key, and its models.
 *
 * Its actions stand in one order (group-header.ts): the balance once it is known, "Connected" and
 * its menu where the provider signs in, the speed test, then the "…" menu with the rest.
 */
import { useEffect, useRef, type ReactNode } from "react";
import type { ProviderConnectionDto } from "@prismshadow/penguin-server/api";
import {
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  InsetGroup,
  InsetGroupAction,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupHeader,
  InsetGroupLabel,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
} from "@prismshadow/penguin-kit";
import { PlusIcon, StarIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import type { ModelProviderInfo } from "../../model-catalog/index";
import { ProviderMark } from "../brand-mark";
import { canUse, hasKey, keyStatusNote, keyStatusText, type RowState } from "./models-page";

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
  speedTest,
  balance,
  connection,
  menu,
  connect,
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
  /** Starts, and while it runs stops, the speed test; absent for a member, or with nothing to test. */
  speedTest?: { running: boolean; disabled: boolean; onClick: () => void } | undefined;
  balance?: ReactNode;
  connection?: ReactNode;
  /** The "…" menu. */
  menu: ReactNode;
  /** The way to connect it; absent once it can be used, and for a member. */
  connect?: ReactNode;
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
      <InsetGroupHeader>
        <div>
          <InsetGroupLabel
            ref={heading}
            tabIndex={-1}
            className="flex flex-wrap items-center gap-2 outline-none"
          >
            <ProviderMark id={provider.id} label={provider.label} />
            <Truncate>{provider.label}</Truncate>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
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
            {provider.recommended && <Badge variant="outline">{S.models.recommendedGroup}</Badge>}
          </InsetGroupLabel>
          {/* What connects it, right under the heading, says that it isn't yet. */}
          {!connect && (
            <InsetGroupDescription>{keyLine(rows, group, answered)}</InsetGroupDescription>
          )}
        </div>
        <InsetGroupAction>
          {balance}
          {connection}
          {speedTest && (
            <Button
              size="sm"
              variant="outline"
              disabled={speedTest.disabled}
              onClick={speedTest.onClick}
            >
              {speedTest.running && <Spinner />}
              {speedTest.running ? S.models.speedTestStop : S.models.speedTest}
            </Button>
          )}
          {menu}
        </InsetGroupAction>
      </InsetGroupHeader>
      {connect}
      <InsetGroup>
        {rows.length > 0 ? (
          table
        ) : (
          <InsetGroupContent>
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
          </InsetGroupContent>
        )}
      </InsetGroup>
    </section>
  );
}
