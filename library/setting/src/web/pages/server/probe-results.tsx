/** What the speed test found out: each provider by its logo and name, and the result beside it. */
import { memo } from "react";
import { Status } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { ProviderMark } from "@prismshadow/penguin-web/internal-hub";
import type { ProxyProbeDto, ProxyProbeProvider } from "@prismshadow/penguin-server/api";
import { MODEL_GROUP, PROVIDER_LABEL } from "../../proxy-providers";
import { T } from "./strings";

/** One provider. Memoised: a flipped switch draws none of them, an answer only its own. */
const Result = memo(function Result({
  id,
  answer,
  waiting,
}: {
  id: ProxyProbeProvider;
  /** Undefined too when the request for it failed: then nothing was measured, and it says so. */
  answer: ProxyProbeDto | undefined;
  waiting: boolean;
}) {
  return (
    <li className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 py-1 text-sm">
      <span className="flex size-4 shrink-0 items-center justify-center">
        <ProviderMark id={MODEL_GROUP[id]} label={PROVIDER_LABEL[id]} />
      </span>
      <span className="flex-auto">{PROVIDER_LABEL[id]}</span>
      {answer === undefined ? (
        <Status status={waiting ? "running" : "idle"} className="text-xs">
          {waiting ? T.probe.running : T.probe.unmeasured}
        </Status>
      ) : answer.outcome === "reachable" ? (
        <Status status="success" className="text-xs tabular-nums">
          {S.settings.proxyProbeLatency(answer.ms)}
        </Status>
      ) : (
        <Status status="error" className="text-xs">
          {S.settings.proxyProbeFailure[answer.outcome]}
        </Status>
      )}
    </li>
  );
});

export function ProbeResults({
  providers,
  results,
  probing,
}: {
  providers: readonly ProxyProbeProvider[];
  results: ReadonlyMap<ProxyProbeProvider, ProxyProbeDto>;
  probing: boolean;
}) {
  return (
    <ul data-slot="probe-results" aria-label={T.probe.providers} className="px-4 py-2">
      {providers.map((id) => {
        const answer = results.get(id);
        return (
          <Result key={id} id={id} answer={answer} waiting={probing && answer === undefined} />
        );
      })}
    </ul>
  );
}
