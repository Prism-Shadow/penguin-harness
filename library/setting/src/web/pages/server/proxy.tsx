/**
 * The server's way out: the proxy's address and the two switches that say who uses it, then the
 * speed test. What they do, and when, is use-proxy-settings.ts's.
 *
 * The test asks nobody before it is pressed; its providers are listed from then on, each with its
 * own result, and go when a change makes the results untrue. A password in the address is not in
 * the box.
 */
import { Button, InfoPopover, Spinner } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { BotIcon, GaugeIcon, LinkIcon, ServerIcon } from "kubai-icons-react/line";
import { PASSWORD_MASK } from "../../proxy-address";
import { ProxyAddressInput } from "../../proxy-address-input";
import {
  SettingsCard,
  SettingsFormFooter,
  SettingsRow,
  SettingsSwitchRow,
} from "../../settings-kit";
import { useProxySettings, type ProxySettingsState } from "../../use-proxy-settings";
import type { ReadServerSettings } from "../../server-settings";
import { ProbeResults } from "./probe-results";
import { T } from "./strings";

/** How the last whole test went, in one line that is always there, so a result moves nothing. */
function summary({ results, probing, targets }: ProxySettingsState["probe"]): string {
  if (probing) return "\u00a0";
  if (results === null || targets === null || results.size === 0) return T.probe.idle;
  const reached = [...results.values()].filter((r) => r.outcome === "reachable").length;
  if (reached === 0) return T.probe.noneReached;
  return reached === targets.length
    ? T.probe.allReached(reached)
    : T.probe.someReached(reached, targets.length);
}

export function ServerProxy({ read }: { read: ReadServerSettings }) {
  const { hydrated, forApp, forAgent, held, heldHint, address, probe } = useProxySettings(read);
  const { targets, results, probing } = probe;
  return (
    <>
      <SettingsCard
        anchor="proxy"
        title={T.proxy.title}
        description={S.settingsPage.scopeServer}
        footnote={T.proxy.note}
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

      {/* The test goes by the saved address, so it follows the form and its Save. */}
      <SettingsCard>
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
          status={<span role="status">{summary(probe)}</span>}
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
      {/* A card of their own: the rows of one list have one kind of icon, and these have logos. */}
      {targets !== null && results !== null && (probing || results.size > 0) && (
        <SettingsCard>
          <ProbeResults
            providers={targets.map((t) => t.provider)}
            results={results}
            probing={probing}
          />
        </SettingsCard>
      )}
    </>
  );
}
