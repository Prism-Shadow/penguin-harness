/**
 * The module requests page (admin only). Each server keeps its own requests, so while the Project
 * holds a connection to another machine a picker at the top switches between them.
 */
import { useState } from "react";
import { useSessionsIfAny } from "@prismshadow/penguin-web/internal";
import { PluginModuleRequests } from "./plugin-module-requests";
import { ConfigMachinePicker } from "./plugins-section";
import { SettingsSection } from "./settings-kit";

export function ModuleRequestsPage() {
  const sessions = useSessionsIfAny();
  const machineIds = sessions?.machineIds ?? [];
  const nameOf = (id: string) => sessions?.machineLabels.get(id) ?? id;
  /** The server whose requests the page shows: null for this one. */
  const [machine, setMachine] = useState<string | null>(null);
  return (
    <SettingsSection>
      {machineIds.length > 0 && (
        <ConfigMachinePicker
          machine={machine}
          machineIds={machineIds}
          nameOf={nameOf}
          disabled={false}
          onPick={setMachine}
        />
      )}
      <PluginModuleRequests
        key={machine ?? ""}
        machine={machine}
        machineName={machine === null ? undefined : nameOf(machine)}
      />
    </SettingsSection>
  );
}
