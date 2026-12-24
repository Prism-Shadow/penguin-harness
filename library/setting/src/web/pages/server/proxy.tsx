/**
 * The server's way out: on top the picture of who goes through the proxy (route-picture.tsx) with
 * the test beside it, whose results stand at each provider's mark, then the address and the two
 * switches. What they do, and when, is use-proxy-settings.ts's.
 *
 * The picture follows the switches at once and shows the saved address, which is the one in use:
 * a typed one shows there once it is saved. The test goes by the saved address too, and asks
 * nobody before it is pressed. A password in the address is in neither the box nor the picture.
 */
import { Button, InfoPopover, Spinner, Status } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { ProxyProbeProvider } from "@prismshadow/penguin-server/api";
import { BotIcon, GaugeIcon, LinkIcon, ServerIcon } from "kubai-icons-react/line";
import { proxyPlace, PASSWORD_MASK } from "../../proxy-address";
import { ProxyAddressInput } from "../../proxy-address-input";
import { PROVIDER_LABEL } from "../../proxy-providers";
import {
  SettingsCard,
  SettingsFormFooter,
  SettingsRow,
  SettingsSwitchRow,
} from "../../settings-kit";
import { useProxySettings, type ProxySettingsState } from "../../use-proxy-settings";
import { RoutePicture } from "./route-picture";
import { T } from "./strings";

/** The providers there will be, until the server has named them. */
const KNOWN = Object.keys(PROVIDER_LABEL) as ProxyProbeProvider[];

/** What the test has found out about `provider`: nothing yet, that it is under way, or the result. */
function Result({
  provider,
  probe: { results, probing },
}: {
  provider: ProxyProbeProvider;
  probe: ProxySettingsState["probe"];
}) {
  const answer = results?.get(provider);
  if (answer === undefined) {
    return probing ? (
      <Status status="running" className="text-xs">
        {T.probe.running}
      </Status>
    ) : (
      <span className="text-xs text-muted-foreground">{T.probe.idle}</span>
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

/** How the last whole test went, in one line; undefined while there is none. */
function summary({ results, probing, targets }: ProxySettingsState["probe"]): string | undefined {
  if (results === null || probing || targets === null || results.size < targets.length) return;
  const reached = [...results.values()].filter((r) => r.outcome === "reachable").length;
  if (reached === 0) return T.probe.noneReached;
  return reached === results.size
    ? T.probe.allReached(reached)
    : T.probe.someReached(reached, results.size);
}

export function ServerProxy() {
  const { settings, hydrated, forApp, forAgent, held, heldHint, address, probe } =
    useProxySettings();
  const { targets, probing } = probe;
  const providers = targets?.length ? targets.map((t) => t.provider) : KNOWN;
  return (
    <>
      <SettingsCard title={T.route.title} footnote={T.route.note}>
        <RoutePicture
          through={hydrated ? { app: forApp.value, agents: forAgent.value } : null}
          proxy={settings?.proxyUrl ? proxyPlace(settings.proxyUrl) : null}
          providers={providers}
          resultOf={(provider) => <Result provider={provider} probe={probe} />}
        />
        <SettingsRow
          anchor="proxy-probe"
          icon={GaugeIcon}
          label={
            <span className="inline-flex items-center gap-1">
              {T.probe.label}
              {targets !== null && targets.length > 0 && (
                <InfoPopover subject={T.probe.label}>
                  {T.probe.addresses}
                  {targets.map((t) => (
                    <span key={t.provider} className="mt-1 block font-mono text-xs wrap-anywhere">
                      {t.url}
                    </span>
                  ))}
                </InfoPopover>
              )}
            </span>
          }
          description={address.dirty ? T.probe.savedOnly : T.probe.hint}
          status={<span role="status">{summary(probe) ?? "\u00a0"}</span>}
        >
          <Button
            size="sm"
            variant="outline"
            disabled={!hydrated || targets === null || targets.length === 0 || probing}
            aria-busy={probing}
            onClick={probe.run}
          >
            {probing && <Spinner />}
            {probing ? S.settings.proxyProbeRunning : S.settings.proxyProbeRun}
          </Button>
        </SettingsRow>
      </SettingsCard>

      <SettingsCard
        anchor="proxy"
        title={T.proxy.title}
        description={S.settingsPage.scopeServer}
        footer={
          <SettingsFormFooter
            dirty={address.dirty}
            busy={address.busy}
            onReset={address.reset}
            onSave={address.save}
            saveLabel={S.common.save}
            resetLabel={S.common.reset}
          />
        }
      >
        <SettingsRow
          anchor="proxy-address"
          icon={LinkIcon}
          label={T.proxy.address}
          description={T.proxy.addressHint}
          status={address.text.includes(PASSWORD_MASK) && T.proxy.passwordKept}
          labelFor={address.id}
          error={address.error}
        >
          {(describedBy) => (
            <div data-field className="w-72 max-w-full @max-lg:w-full">
              <ProxyAddressInput address={address} hydrated={hydrated} describedBy={describedBy} />
            </div>
          )}
        </SettingsRow>
        <SettingsSwitchRow
          anchor="proxy-app"
          icon={ServerIcon}
          label={T.proxy.forApp}
          description={S.settingsPage.hints.proxyForApp}
          status={heldHint}
          checked={forApp.value}
          onChange={(next) => void forApp.set(next)}
          disabled={held}
        />
        <SettingsSwitchRow
          anchor="proxy-agent"
          icon={BotIcon}
          label={T.proxy.forAgent}
          description={S.settingsPage.hints.proxyForAgent}
          status={heldHint}
          checked={forAgent.value}
          onChange={(next) => void forAgent.set(next)}
          disabled={held}
        />
      </SettingsCard>
    </>
  );
}
