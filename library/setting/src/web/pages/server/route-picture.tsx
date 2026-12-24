/**
 * Who goes out by which way: the app itself and the Agents' commands on one side, the model
 * providers and the sites the commands visit on the other, the proxy between them. A line that
 * goes through the proxy is solid; one that goes past it is dashed; the words under each name say
 * the same. It follows the switches (`through`), so a flip is seen at once.
 *
 * A provider's test result stands beside its mark, and only what was measured (`resultOf`).
 *
 * Side by side while the card is 36rem wide or more, under each other below that. The lines are
 * drawn in per cents of the room (`preserveAspectRatio="none"`), which the grid's own shares
 * match, so nothing is measured; they run on behind the proxy's box, which covers them.
 */
import type { ReactNode } from "react";
import { cn } from "@prismshadow/penguin-kit";
import { ControlIcon } from "@prismshadow/penguin-web/internal";
import { ProviderMark } from "@prismshadow/penguin-web/internal-hub";
import type { ProxyProbeProvider } from "@prismshadow/penguin-server/api";
import { BotIcon, GlobeIcon, ServerIcon } from "kubai-icons-react/line";
import { MODEL_GROUP, PROVIDER_LABEL } from "../../proxy-providers";
import type { RowIcon } from "../../settings-kit";
import { T } from "./strings";

/** The columns' edges side by side, in per cent; the grid below has the same shares. */
const COLUMNS = "@xl:grid-cols-[28fr_8fr_24fr_8fr_32fr]";
const X = { from: 28, hubStart: 36, hubEnd: 60, to: 68 };

const curve = (x0: number, y0: number, x1: number, y1: number) => {
  const mid = (x0 + x1) / 2;
  return `M${x0} ${y0}C${mid} ${y0} ${mid} ${y1} ${x1} ${y1}`;
};

/** Both ways of each line, side by side: `rows` places stand at the end, the last the commands'. */
function wideLines(rows: number) {
  const at = (row: number) => ((row + 0.5) / rows) * 100;
  const providers = Array.from({ length: rows - 1 }, (_, i) => at(i));
  // Past the proxy a line keeps the height of the first (last) place, above (under) its box.
  const [over, under] = [at(0), at(rows - 1)];
  const fan = (y: number) => providers.map((end) => curve(X.hubEnd, y, X.to, end)).join("");
  return {
    app: {
      proxied: `${curve(X.from, 25, X.hubStart, 47)}H${X.hubEnd}${fan(47)}`,
      direct: `${curve(X.from, 25, X.hubStart, over)}H${X.hubEnd}${fan(over)}`,
    },
    agents: {
      proxied: `${curve(X.from, 75, X.hubStart, 53)}H${X.hubEnd}${curve(X.hubEnd, 53, X.to, under)}`,
      direct: `${curve(X.from, 75, X.hubStart, under)}H${X.to}`,
    },
  };
}

/** The same under each other: from the bottom of the names, beside the proxy's box, to the lists. */
const NARROW_LINES = {
  app: {
    proxied: "M25 0C25 30 42 20 42 50C42 80 29 70 29 100",
    direct: "M25 0C25 25 6 15 6 40V60C6 85 29 75 29 100",
  },
  agents: {
    proxied: "M75 0C75 30 58 20 58 50C58 80 80 70 80 100",
    direct: "M75 0C75 25 94 15 94 40V60C94 85 80 75 80 100",
  },
};

export interface Through {
  app: boolean;
  agents: boolean;
}

function Lines({
  lines,
  through,
  className,
}: {
  lines: typeof NARROW_LINES;
  through: Through;
  className: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      fill="none"
      strokeWidth={1.5}
      className={cn("pointer-events-none absolute inset-0 size-full", className)}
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

const BOX = "rounded-lg border bg-card";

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
  way: string;
  tone: string;
}) {
  return (
    <li data-box className={cn("flex min-w-0 flex-col gap-0.5 self-center px-3 py-2 text-xs", BOX)}>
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

function Place({ mark, name, children }: { mark: ReactNode; name: string; children?: ReactNode }) {
  return (
    <div
      data-box
      className={cn(
        "flex min-h-8 w-full min-w-0 flex-wrap items-center gap-x-2 px-2.5 py-1 text-sm",
        BOX,
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">{mark}</span>
      <span className="min-w-0 flex-1 text-pretty">{name}</span>
      {children}
    </div>
  );
}

export function RoutePicture({
  through,
  proxy,
  providers,
  resultOf,
}: {
  /** Who goes through the proxy; null until the settings have arrived: no line is drawn yet. */
  through: Through | null;
  /** Where the proxy is, without any password; null follows the system's. */
  proxy: string | null;
  providers: readonly ProxyProbeProvider[];
  resultOf: (provider: ProxyProbeProvider) => ReactNode;
}) {
  const words = T.route;
  const way = (proxied: boolean | undefined) =>
    proxied === undefined ? "\u00a0" : proxied ? words.proxied : words.direct;
  const unused = through !== null && !through.app && !through.agents;
  return (
    <div
      data-slot="proxy-route"
      className={cn("relative flex flex-col px-4 pt-4 pb-3 @xl:grid", COLUMNS)}
    >
      <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-1 @xl:grid-rows-2 @xl:gap-0">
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
      <div className="relative flex justify-center py-7 @xl:static @xl:col-start-3 @xl:items-center @xl:py-0">
        {through !== null && (
          <>
            <Lines
              lines={wideLines(providers.length + 1)}
              through={through}
              className="hidden @xl:block"
            />
            <Lines lines={NARROW_LINES} through={through} className="@xl:hidden" />
          </>
        )}
        <div
          data-box
          data-slot="proxy-hub"
          className={cn(
            "relative flex w-3/5 min-w-0 flex-col items-center gap-0.5 px-3 py-2 text-center text-xs text-muted-foreground @xl:w-full",
            BOX,
            unused && "border-dashed",
          )}
        >
          <span className={cn("text-sm", !unused && "text-foreground")}>
            {proxy === null ? words.systemProxy : words.proxy}
          </span>
          <span className="max-w-full wrap-anywhere">
            {proxy ?? (unused ? words.unused : words.systemNone)}
          </span>
        </div>
      </div>
      <div className="relative grid grid-cols-[3fr_2fr] gap-2 @xl:col-start-5 @xl:grid-cols-1 @xl:gap-0">
        <ul aria-label={words.providers} className="grid auto-rows-fr">
          {providers.map((id) => (
            <li key={id} className="flex items-center py-0.75">
              <Place
                mark={<ProviderMark id={MODEL_GROUP[id]} label={PROVIDER_LABEL[id]} />}
                name={PROVIDER_LABEL[id]}
              >
                {resultOf(id)}
              </Place>
            </li>
          ))}
        </ul>
        <div className="flex items-start py-0.75 @xl:items-center">
          <Place mark={<ControlIcon icon={GlobeIcon} />} name={words.sites} />
        </div>
      </div>
    </div>
  );
}
