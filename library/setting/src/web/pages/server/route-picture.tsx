/**
 * Who goes out by which way: the app itself and the Agents' commands on one side, the model
 * providers and the sites the commands visit on the other, the proxy between them. A line that
 * goes through the proxy is solid; one that goes past it is dashed; the words under each name say
 * the same. It follows the switches (`through`), so a flip is seen at once.
 *
 * A provider's test result stands beside its mark, and only what was measured (`results`).
 *
 * It is a drawing while the card is 36rem wide or more. Below that it is a plain list in the same
 * words: how each of the two goes out, then the providers with their results. The lines are drawn
 * in per cents of the room (`preserveAspectRatio="none"`), which the grid's own shares match, so
 * nothing is measured; they run on behind the proxy's box, which covers them. To the providers
 * goes one trunk that branches, and the two trunks never cross.
 */
import { memo, type CSSProperties, type ReactNode } from "react";
import { Status, cn } from "@prismshadow/penguin-kit";
import { ControlIcon, S } from "@prismshadow/penguin-web/internal";
import { ProviderMark } from "@prismshadow/penguin-web/internal-hub";
import type { ProxyProbeDto, ProxyProbeProvider } from "@prismshadow/penguin-server/api";
import { BotIcon, GlobeIcon, ServerIcon } from "kubai-icons-react/line";
import { MODEL_GROUP, PROVIDER_LABEL } from "../../proxy-providers";
import type { RowIcon } from "../../settings-kit";
import { T } from "./strings";

/** The columns' edges side by side, in per cent; the grid below has the same shares. */
const COLUMNS = "@xl:grid-cols-[27fr_7fr_23fr_7fr_36fr]";
const X = { from: 27, bend: 30.5, hubEnd: 57, commands: 59, app: 61, to: 64 };

/**
 * From a height `y0` along to `x`, up or down there, and along again from `y1`, round at both
 * bends (`r`, in per cent of the width and of the height).
 */
const step = (x: number, y0: number, y1: number, r = { x: 0.9, y: 2 }) => {
  const down = Math.sign(y1 - y0) * Math.min(r.y, Math.abs(y1 - y0) / 2);
  return `H${x - r.x}Q${x} ${y0} ${x} ${y0 + down}V${y1 - down}Q${x} ${y1} ${x + r.x} ${y1}`;
};

/** Both ways of each line, side by side: `rows` places stand at the end, the last the commands'. */
function wideLines(rows: number) {
  const at = (row: number) => ((row + 0.5) / rows) * 100;
  const providers = Array.from({ length: rows - 1 }, (_, i) => at(i));
  // Past the proxy a line keeps the height of the first (last) place, above (under) its box.
  const [over, under] = [at(0), at(rows - 1)];
  const branches = (y: number) =>
    providers
      .map((end) => `M${X.hubEnd} ${y}${end === y ? "" : step(X.app, y, end)}H${X.to}`)
      .join("");
  return {
    app: {
      proxied: `M${X.from} 25${step(X.bend, 25, 47)}H${X.hubEnd}${branches(47)}`,
      direct: `M${X.from} 25${step(X.bend, 25, over)}H${X.hubEnd}${branches(over)}`,
    },
    agents: {
      proxied: `M${X.from} 75${step(X.bend, 75, 53)}H${X.hubEnd}${step(X.commands, 53, under)}H${X.to}`,
      direct: `M${X.from} 75${step(X.bend, 75, under)}H${X.to}`,
    },
  };
}

export interface Through {
  app: boolean;
  agents: boolean;
}

function Lines({ rows, through }: { rows: number; through: Through }) {
  const lines = wideLines(rows);
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      fill="none"
      strokeWidth={1.5}
      className="pointer-events-none absolute inset-0 hidden size-full @xl:block"
    >
      {(["app", "agents"] as const).flatMap((who) =>
        (["proxied", "direct"] as const).map((way) => (
          <path
            key={`${who}-${way}`}
            data-line={who}
            data-way={way}
            data-shown={(way === "proxied") === through[who] || undefined}
            d={lines[who][way]}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={way === "direct" ? "4 4" : undefined}
            className={cn(
              "opacity-0 transition-opacity data-shown:opacity-100",
              who === "app" ? "stroke-kind-1" : "stroke-kind-2",
            )}
          />
        )),
      )}
    </svg>
  );
}

/** A box of the drawing; in the list a row of its own, without one. */
const BOX = "@xl:rounded-lg @xl:border @xl:bg-card";

function Who({
  icon,
  name,
  does,
  way,
  tone,
}: {
  icon: RowIcon;
  name: string;
  does: string;
  way: ReactNode;
  tone: string;
}) {
  return (
    <li
      data-box
      className={cn(
        "flex min-w-0 flex-col gap-1 py-2 text-xs @max-xl:first:pt-0 @xl:self-center @xl:px-3",
        BOX,
      )}
    >
      <span className="flex items-center gap-2 text-sm">
        <span className={cn("flex shrink-0", tone)}>
          <ControlIcon icon={icon} />
        </span>
        <span className="min-w-0 text-pretty">{name}</span>
      </span>
      <span className="text-muted-foreground">{does}</span>
      <span>{way}</span>
    </li>
  );
}

const PLACE = "flex min-h-8 w-full min-w-0 flex-wrap items-center gap-x-2 py-1 text-sm @xl:px-2.5";

function Place({
  mark,
  name,
  className,
  children,
}: {
  mark: ReactNode;
  name: string;
  className: string;
  children?: ReactNode;
}) {
  return (
    <div data-box className={cn(PLACE, className)}>
      <span className="flex size-4 shrink-0 items-center justify-center">{mark}</span>
      <span className="flex-auto">{name}</span>
      {children}
    </div>
  );
}

/** What the test has found out about a provider: nothing yet, that it is under way, or the result. */
function Result({ answer, probing }: { answer: ProxyProbeDto | undefined; probing: boolean }) {
  if (answer === undefined) {
    return (
      probing && (
        <Status status="running" className="text-xs">
          {T.probe.running}
        </Status>
      )
    );
  }
  return answer.outcome === "reachable" ? (
    <Status status="success" className="text-xs tabular-nums">
      {S.settings.proxyProbeLatency(answer.ms)}
    </Status>
  ) : (
    <Status status="error" className="text-xs">
      {S.settings.proxyProbeFailure[answer.outcome]}
    </Status>
  );
}

/** A provider's place. Memoised: a flipped switch draws none of them, a result only its own. */
const ProviderPlace = memo(function ProviderPlace({
  id,
  answer,
  probing,
}: {
  id: ProxyProbeProvider;
  answer: ProxyProbeDto | undefined;
  /** Its answer is still to come. */
  probing: boolean;
}) {
  return (
    <li className="flex items-center @xl:py-0.75">
      <Place
        mark={<ProviderMark id={MODEL_GROUP[id]} label={PROVIDER_LABEL[id]} />}
        name={PROVIDER_LABEL[id]}
        className={BOX}
      >
        <Result answer={answer} probing={probing} />
      </Place>
    </li>
  );
});

export function RoutePicture({
  through,
  proxy,
  providers,
  results,
  probing,
}: {
  /** Who goes through the proxy; null until the settings have arrived: no line is drawn yet. */
  through: Through | null;
  /** Where the proxy is, without any password; null follows the system's. */
  proxy: string | null;
  providers: readonly ProxyProbeProvider[];
  /** What the test has found out so far, null until it is first run, and whether it runs. */
  results: ReadonlyMap<ProxyProbeProvider, ProxyProbeDto> | null;
  probing: boolean;
}) {
  const words = T.route;
  const way = (proxied: boolean | undefined) => {
    if (proxied === undefined) return "\u00a0";
    if (!proxied) return words.direct;
    // The list has no box for the proxy, so it names it here.
    return (
      <>
        <span className="hidden @xl:inline">{words.proxied}</span>
        <span className="wrap-anywhere @xl:hidden">
          {proxy === null ? words.proxiedBySystem : words.proxiedAt(proxy)}
        </span>
      </>
    );
  };
  const unused = through !== null && !through.app && !through.agents;
  return (
    <div data-slot="proxy-route" className="px-4 pt-4 pb-3">
      <div className={cn("relative flex flex-col @xl:grid", COLUMNS)}>
        <ul className="divide-y @xl:grid @xl:grid-rows-2 @xl:divide-y-0">
          <Who
            icon={ServerIcon}
            name={words.app}
            does={words.appDoes}
            way={way(through?.app)}
            tone="text-kind-1"
          />
          <Who
            icon={BotIcon}
            name={words.agents}
            does={words.agentsDo}
            way={way(through?.agents)}
            tone="text-kind-2"
          />
        </ul>
        <div className="hidden items-center @xl:col-start-3 @xl:flex">
          {through !== null && <Lines rows={providers.length + 1} through={through} />}
          <div
            data-box
            data-slot="proxy-hub"
            className={cn(
              "relative flex w-full min-w-0 flex-col items-center gap-1 px-3 py-2 text-center text-xs text-muted-foreground",
              BOX,
              unused && "border-dashed",
            )}
          >
            <span className={cn("text-sm", !unused && "text-foreground")}>
              {proxy === null ? words.systemProxy : words.proxy}
            </span>
            <span className="max-w-full wrap-anywhere">{proxy ?? words.systemNone}</span>
            {unused && <span>{words.unused}</span>}
          </div>
        </div>
        <div
          className="relative border-t pt-2 @xl:col-start-5 @xl:grid @xl:grid-rows-(--places) @xl:border-t-0 @xl:pt-0"
          style={{ "--places": `${providers.length}fr 1fr` } as CSSProperties}
        >
          <p aria-hidden className="text-xs text-muted-foreground @xl:hidden">
            {words.providers}
          </p>
          <ul aria-label={words.providers} className="grid auto-rows-fr">
            {providers.map((id) => {
              const answer = results?.get(id);
              return (
                <ProviderPlace
                  key={id}
                  id={id}
                  answer={answer}
                  probing={probing && answer === undefined}
                />
              );
            })}
          </ul>
          <div className="hidden items-center py-0.75 @xl:flex">
            <Place mark={<ControlIcon icon={GlobeIcon} />} name={words.sites} className={BOX} />
          </div>
        </div>
      </div>
    </div>
  );
}
