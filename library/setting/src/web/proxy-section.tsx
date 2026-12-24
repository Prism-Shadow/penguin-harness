/**
 * Proxy options (admin only, server-global): two switches — "Application uses the proxy" (the
 * server's own outbound dispatcher) and "Agent environment uses the proxy" (command subprocess
 * environments) — sharing one proxy address.
 *
 * What the switches, the address and the test do, and when, is use-proxy-settings.ts's; this file
 * draws it. Settings hydrate when the section mounts, and the controls stay disabled until then.
 *
 * The reachability test sits BELOW the save row, in its own block, because it measures the
 * SAVED configuration: a typed-but-unsaved address is not in the path the probes travel. It is the
 * page's last block: its rows are as tall as the addresses the server names, which nobody knows
 * before they come, and nothing stands under it to be pushed away.
 *
 * The targets — name and exact URL — come from the server and are listed before anyone presses
 * the button, so the page shows concretely what will be requested and a reader can see that
 * these are plain unauthenticated GETs. A frontend copy of that list could drift from the URLs
 * the server really fetches, so it is fetched, not hard-coded.
 */
import { Fragment, type ReactNode } from "react";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { ProxyAddressInput } from "./proxy-address-input";
import { MODEL_GROUP, PROVIDER_LABEL } from "./proxy-providers";
import {
  SettingsCard,
  SettingsFormFooter,
  SettingsRow,
  SettingsRowSkeleton,
  SettingsSwitchRow,
} from "./settings-kit";
import { useProxySettings } from "./use-proxy-settings";
import { ProviderMark } from "@prismshadow/penguin-web/internal-hub";
import { BotIcon, GaugeIcon, LinkIcon, ServerIcon } from "kubai-icons-react/line";

/** A URL that wraps only after a "/" or a "." (never inside a word), so its host stays readable. */
function breakableUrl(url: string): ReactNode {
  return url.split(/(?<=[/.])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** `children` are the page's other cards, between the address and its test. */
export function ProxySection({ children }: { children?: ReactNode }) {
  const { hydrated, forApp, forAgent, held, heldHint, address, probe } = useProxySettings();
  const { targets, results, probing } = probe;
  return (
    <>
      <SettingsCard
        anchor="proxy"
        title={S.settings.proxyTitle}
        description={S.settings.proxyInfo}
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
          label={S.settings.proxyAddress}
          description={S.settingsPage.hints.proxyAddress}
          labelFor={address.id}
          error={address.error}
        >
          {(describedBy) => (
            <div data-field className="w-72 max-w-full @max-lg:w-full">
              <ProxyAddressInput address={address} hydrated={hydrated} describedBy={describedBy} />
            </div>
          )}
        </SettingsRow>
        {/* The switches act on the saved address: with edits pending they wait for Save. */}
        <SettingsSwitchRow
          anchor="proxy-app"
          icon={ServerIcon}
          label={S.settings.proxyForApp}
          description={S.settingsPage.hints.proxyForApp}
          status={heldHint}
          checked={forApp.value}
          onChange={(next) => void forApp.set(next)}
          disabled={held}
        />
        <SettingsSwitchRow
          anchor="proxy-agent"
          icon={BotIcon}
          label={S.settings.proxyForAgent}
          description={S.settingsPage.hints.proxyForAgent}
          status={heldHint}
          checked={forAgent.value}
          onChange={(next) => void forAgent.set(next)}
          disabled={held}
        />
      </SettingsCard>

      {children}

      {/* The test measures the SAVED configuration, so it follows the form and its Save. */}
      <SettingsCard anchor="proxy-probe" title={S.settings.proxyProbe}>
        {/* First, so it stands still when the server names its providers late: their rows are
            taller than the placeholders where an address wraps. */}
        <SettingsRow
          icon={GaugeIcon}
          label={S.settings.proxyProbeAll}
          description={S.settingsPage.hints.proxyProbe}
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
        {targets === null &&
          Object.keys(PROVIDER_LABEL).map((id) => <SettingsRowSkeleton key={id} />)}
        {targets?.map((t) => {
          // This row's own answer, shown the moment it exists; the rows still waiting say so.
          const answer = results?.get(t.provider);
          const outcomeText =
            answer !== undefined
              ? answer.outcome === "reachable"
                ? S.settings.proxyProbeLatency(answer.ms)
                : S.settings.proxyProbeFailure[answer.outcome]
              : probing
                ? S.settings.proxyProbeRunning
                : S.settings.proxyProbeIdle;
          const reachable = answer !== undefined && answer.outcome === "reachable";
          return (
            <Item key={t.provider} size="sm">
              <ItemMedia variant="icon">
                <ProviderMark id={MODEL_GROUP[t.provider]} label={PROVIDER_LABEL[t.provider]} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="font-normal">{PROVIDER_LABEL[t.provider]}</ItemTitle>
                {/* The whole URL, since it is what the probe requests. */}
                <ItemDescription className="font-mono wrap-break-word">
                  {breakableUrl(t.url)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <span
                  className={`text-sm tabular-nums transition-colors ${
                    answer === undefined
                      ? // No verdict yet: secondary text, not a status tone.
                        "text-muted-foreground"
                      : reachable
                        ? "text-success"
                        : "text-destructive"
                  }`}
                >
                  {outcomeText}
                  {/* A bare number does not say "reachable"; the word travels with it. */}
                  {reachable && (
                    <span className="sr-only"> · {S.settings.proxyProbeReachableState}</span>
                  )}
                </span>
              </ItemActions>
            </Item>
          );
        })}
      </SettingsCard>
    </>
  );
}
