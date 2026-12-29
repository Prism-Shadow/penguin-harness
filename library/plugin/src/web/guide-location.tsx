/** Where the install guide puts a plugin: the Agents to choose from, and a new blank one. */
import { useId } from "react";

import {
  AgentAvatar,
  IconTile,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  RadioGroup,
  RadioGroupItem,
  Truncate,
  cn,
} from "@prismshadow/penguin-kit";
import { PlusIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { NEW_AGENT } from "./install-run";

/** One Agent the location offers. */
export interface GuideTarget {
  key: string;
  agentId: string;
  name: string;
  /** The machine it lives on, by alias; null for this server. */
  machine: string | null;
  avatarSrc?: string | undefined;
  /** It carries the whole plugin already: shown, and not a choice. */
  installed: boolean;
  /** Why it cannot take the plugin right now (out of reach, installs unread); null when it can. */
  held: string | null;
}

/** The new blank Agent's mark, where an Agent's avatar would be: a plus in a dashed tile. */
export function NewAgentMark({ size }: { size: number }) {
  return (
    <IconTile variant="dashed" size={size}>
      <PlusIcon className="size-3.5" />
    </IconTile>
  );
}

/** Another Agent has its name; the same Agent on another machine is told by its machine. */
const isTwin = (t: GuideTarget, all: readonly GuideTarget[]) =>
  all.some((other) => other.agentId !== t.agentId && other.name === t.name);

/** An Agent as the location names it: namesakes carry their id, and a machine's its machine. */
export function targetLabel(t: GuideTarget, all: readonly GuideTarget[]): string {
  return [
    t.name,
    ...(isTwin(t, all) ? [t.agentId] : []),
    ...(t.machine !== null ? [S.chat.machineTag(t.machine)] : []),
  ].join(" ");
}

/**
 * The location's choices, one at a time: every Agent — one that has the plugin shown as
 * installed, one out of reach with why, neither a choice — then 「新建空白 Agent」 last. A kit
 * `RadioGroup` of `Item` rows, each row the label of its radio.
 */
export function GuideLocationList({
  targets,
  chosen,
  newAgentName,
  onChoose,
}: {
  targets: readonly GuideTarget[];
  chosen: string | null;
  /** The new Agent's name; null when the location has no such choice. */
  newAgentName: string | null;
  onChoose: (key: string) => void;
}) {
  const words = S.plugins.guide;
  // One group per list: a guide kept mounted behind another must not share its radios.
  const group = useId();
  const chosenTarget = targets.find((t) => t.key === chosen);
  const value = chosen === NEW_AGENT || chosenTarget?.installed === false ? chosen : null;
  return (
    <RadioGroup
      name={group}
      aria-label={words.locationList}
      value={value}
      onValueChange={(next) => onChoose(next as string)}
    >
      <ItemGroup variant="outline" className="max-h-52">
        {targets.map((t) => {
          const label = targetLabel(t, targets);
          const off = t.installed || t.held !== null;
          return (
            <Item
              key={t.key}
              size="sm"
              render={<label />}
              className={cn("rounded-none", t.held !== null && t.machine !== null && "opacity-60")}
            >
              <RadioGroupItem value={t.key} disabled={off} aria-label={label} />
              <ItemMedia>
                <AgentAvatar id={t.agentId} size={22} src={t.avatarSrc} />
              </ItemMedia>
              <ItemContent className="gap-0">
                <ItemTitle className="w-full">
                  <span className="truncate">{t.name}</span>
                  {isTwin(t, targets) && (
                    <span className="text-xs font-normal text-muted-foreground">{t.agentId}</span>
                  )}
                </ItemTitle>
                {t.machine !== null && (
                  <ItemDescription className="truncate">
                    {S.chat.machineTag(t.machine)}
                  </ItemDescription>
                )}
              </ItemContent>
              {t.installed ? (
                <ItemActions className="text-xs text-muted-foreground">
                  {words.alreadyInstalled}
                </ItemActions>
              ) : (
                t.held !== null && (
                  <ItemActions className="max-w-2/5 text-xs text-muted-foreground">
                    <Truncate>{t.held}</Truncate>
                  </ItemActions>
                )
              )}
            </Item>
          );
        })}
        {newAgentName !== null && (
          <Item size="sm" render={<label />} className="rounded-none">
            <RadioGroupItem value={NEW_AGENT} aria-label={S.plugins.blankAgent} />
            <ItemMedia>
              <NewAgentMark size={22} />
            </ItemMedia>
            <ItemContent className="gap-0">
              <ItemTitle className="w-full">
                <span className="truncate">{S.plugins.blankAgent}</span>
              </ItemTitle>
              <ItemDescription className="truncate">
                {words.newAgentHint(newAgentName)}
              </ItemDescription>
            </ItemContent>
          </Item>
        )}
      </ItemGroup>
    </RadioGroup>
  );
}
