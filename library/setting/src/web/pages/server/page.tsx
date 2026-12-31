/** Settings › Server, an administrator's: how the server reaches the network and who may call it. */
import { ResourceLimitsSection } from "@prismshadow/penguin-library-sandbox/web";
import { S } from "@prismshadow/penguin-web/internal";
import { AgentApiSection } from "../../agent-api-section";
import { AgentStateEngineCard } from "../../agent-state-engine-row";
import { ServerProxy } from "./proxy";
import { ServerSettingsRead } from "../../server-settings";
import { UploadsSection } from "../../uploads-section";
import { SettingsFold } from "../fold";
import { T } from "./strings";

export function ServerPage() {
  return (
    <ServerSettingsRead otherwise={<AgentStateEngineCard />}>
      {(read) => (
        <>
          <ServerProxy read={read} />
          <AgentApiSection read={read} />
          <SettingsFold
            id="server-advanced"
            title={S.settingsPage.advanced}
            holds={T.advancedHolds}
          >
            <UploadsSection read={read} />
            <ResourceLimitsSection read={read} />
            <AgentStateEngineCard />
          </SettingsFold>
        </>
      )}
    </ServerSettingsRead>
  );
}
