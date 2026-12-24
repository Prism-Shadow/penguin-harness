/**
 * The sandbox's settings as this page lays them out, in one form: the default permission as the
 * list at the top, and in the page's fold the rest of it (the switch, the presets table, the temporary
 * folder, the hidden paths, the backends with their checks). A column is stored on the click; the
 * table keeps its Save. What lets more through is asked first, the switch going off among it.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldIcon } from "kubai-icons-react/line";
import { S, UNCONFINED, sandboxSwitchOff } from "@prismshadow/penguin-web/internal";
import { fieldAnchor } from "../../plugin-config-draft";
import { PluginGroupPage } from "../../plugin-group-page";
import { SettingsUnread, type MachineGroupLayout } from "../../plugins-section";
import { ConfirmDialog, SettingsSwitchRow } from "../../settings-kit";
import { loosened } from "./permissions";
import { startOf, type Preset } from "./start";
import { LoosenedLines, StartCard, StartWaiting } from "./start-card";
import { T } from "./strings";
import { useStart } from "./use-start";

/** The notices the page's own list and warning say already. */
const SAID: readonly (string | undefined)[] = ["refused", "no-backend"];

/** The switch's field in the sandbox's settings. */
const SWITCH = "enabled";

export function AccessSettings({
  group,
  fold,
  onNamed,
}: {
  group: MachineGroupLayout;
  /** Where the settings for experts stand; null until the page has it. */
  fold: HTMLElement | null;
  /** Which backends' pages the checks link to. */
  onNamed: (pages: readonly string[]) => void;
}) {
  const { entry, live, machine, apply, disabled } = group;
  const { read, project, reload } = useStart(machine);
  const [turningOff, setTurningOff] = useState(false);
  const sandbox = read.state === "ready" ? read.defaults.sandbox : undefined;

  const checks = live ? (entry.report?.checks ?? []) : [];
  const linked = checks.flatMap((c) => (c.page === undefined ? [] : [c.page])).join("\n");
  useEffect(() => onNamed(linked === "" ? [] : linked.split("\n")), [linked, onNamed]);

  const { values } = entry;
  const maskPaths = Array.isArray(values.maskPaths) ? values.maskPaths : [];
  const recheck = entry.report?.recheck;
  const choose = async (preset: Preset) => {
    const off = sandbox !== undefined && sandboxSwitchOff(sandbox);
    await apply({ ...(off ? { [SWITCH]: true } : {}), defaultPreset: preset.id });
    // The list keeps the choice until the server says what it made of it.
    await reload();
  };

  const control: typeof group.control = (name, spec) =>
    name !== SWITCH ? (
      group.control(name, spec)
    ) : (
      <SettingsSwitchRow
        key={name}
        anchor={fieldAnchor(entry.name, name)}
        icon={ShieldIcon}
        label={T.sandbox}
        description={T.sandboxHint}
        checked={live}
        disabled={disabled}
        onChange={(on) => {
          if (
            !on &&
            sandbox !== undefined &&
            loosened(startOf(sandbox), startOf(UNCONFINED)).length > 0
          )
            setTurningOff(true);
          else void apply({ [SWITCH]: on });
        }}
      />
    );

  return (
    <>
      {read.state === "reading" && <StartWaiting />}
      {read.state === "failed" && (
        <SettingsUnread name={S.plugins.thisServer} reason={read.reason} onRetry={reload} />
      )}
      {read.state === "ready" && (
        <StartCard
          defaults={read.defaults}
          projectName={project?.name ?? ""}
          editing={{
            stored: typeof values.defaultPreset === "string" ? values.defaultPreset : undefined,
            extras: { hidesPaths: maskPaths.length > 0, closedTemp: values.writableTemp === false },
            busy: disabled,
            choose,
            install: group.installBackend,
            ...(recheck !== undefined ? { check: () => group.onAction(recheck) } : {}),
          }}
        />
      )}
      {fold !== null &&
        createPortal(
          <PluginGroupPage
            {...group}
            entry={{ ...entry, notices: entry.notices?.filter((n) => !SAID.includes(n.about)) }}
            control={control}
            // The page's fold is the one fold: what the settings call advanced stands open in it.
            drawn={group.drawn.map(([name, spec]) => [name, { ...spec, advanced: false }])}
          />,
          fold,
        )}
      <ConfirmDialog
        open={turningOff}
        title={T.loosen.offTitle}
        tone="default"
        onClose={() => setTurningOff(false)}
        onConfirm={() => {
          setTurningOff(false);
          void apply({ [SWITCH]: false });
        }}
        confirmLabel={T.loosen.offYes}
        cancelLabel={S.common.cancel}
      >
        {sandbox !== undefined && (
          <LoosenedLines from={startOf(sandbox)} to={startOf(UNCONFINED)} />
        )}
      </ConfirmDialog>
    </>
  );
}
