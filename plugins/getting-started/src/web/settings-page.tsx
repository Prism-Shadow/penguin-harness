/**
 * Settings › Get started: whether the guide is shown in the page's corner, and where each of its
 * steps stands. It is the way back to a guide that was closed or has finished.
 */
import { useEffect } from "react";
import { SettingRow, SettingsGroup, Switch } from "@prismshadow/penguin-ui";
import { useCurrentProject, type SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { changeGuide, isShown, loadGuide, reopenGuide, useGuide } from "./guide-state";
import { noteOf } from "./guide-steps";
import { S } from "./strings";

function GuideSettings() {
  const projectId = useCurrentProject()?.projectId ?? null;
  const { guide, failed } = useGuide();
  useEffect(() => {
    void loadGuide(projectId, true);
  }, [projectId]);
  if (guide === null) {
    return failed ? <p className="text-sm text-fg-muted">{S.settings.loadFailed}</p> : null;
  }
  return (
    <div className="space-y-6">
      <SettingsGroup>
        <SettingRow title={S.settings.show}>
          <Switch
            aria-label={S.settings.show}
            checked={isShown(guide)}
            onChange={(on) =>
              void (on ? reopenGuide(projectId) : changeGuide(projectId, { view: "closed" }))
            }
          />
        </SettingRow>
      </SettingsGroup>
      {guide.steps.length > 0 && (
        <SettingsGroup title={S.settings.steps}>
          {guide.steps.map((step) => (
            <SettingRow key={step.id} title={S.titles[step.id]}>
              <span className="text-sm text-fg-muted">{noteOf(step) ?? S.states[step.state]}</span>
            </SettingRow>
          ))}
        </SettingsGroup>
      )}
    </div>
  );
}

export const guideSettingsPage: SettingsSectionCode = {
  label: () => S.title,
  Body: GuideSettings,
};
