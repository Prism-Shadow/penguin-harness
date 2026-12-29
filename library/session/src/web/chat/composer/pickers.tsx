/** The two pickers that open from the box: the model `/model` goes on with, and the Skills. */
import { memo, type RefObject } from "react";
import type { ModelInfo, ModelRefDto } from "@prismshadow/penguin-server/api";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import { S } from "@prismshadow/penguin-web/internal";
import { ModelPickerModal } from "@prismshadow/penguin-web/internal-hub";

import { SkillPicker } from "./plus-menu";

export const BoxPickers = memo(function BoxPickers({
  modelsOpen,
  models,
  modelRef,
  defaultModel,
  skillsOpen,
  skills,
  selectedSkills,
  isSubagent,
  direction,
  plusRef,
  textareaRef,
  actions,
}: {
  modelsOpen: boolean;
  models: readonly ModelInfo[] | undefined;
  modelRef: ModelRefDto;
  defaultModel: ModelRefDto | null | undefined;
  skillsOpen: boolean;
  skills: readonly SkillMetadataItem[];
  selectedSkills: readonly string[];
  isSubagent: boolean;
  direction: "up" | "down";
  plusRef: RefObject<HTMLButtonElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  actions: {
    openModels: (open: boolean) => void;
    pickModel: (model: ModelRefDto) => void;
    openSkills: (open: boolean) => void;
    toggleSkill: (name: string) => void;
  };
}) {
  return (
    <>
      {models && (
        <ModelPickerModal
          open={modelsOpen}
          onClose={() => actions.openModels(false)}
          title={S.chat.switchModelTitle}
          models={models}
          value={modelRef}
          {...(defaultModel !== undefined ? { defaultModel } : {})}
          onPick={actions.pickModel}
        />
      )}
      <SkillPicker
        open={skillsOpen}
        onOpenChange={(open, { event }) => {
          // A press on the subagent's own button closes the list by itself, not once more here.
          const to = event instanceof FocusEvent ? event.relatedTarget : event.target;
          if (!open && isSubagent && plusRef.current?.contains(to as Node | null)) return;
          actions.openSkills(open);
        }}
        anchor={plusRef}
        returnFocus={textareaRef}
        skills={skills}
        selected={selectedSkills}
        onToggle={actions.toggleSkill}
        direction={direction}
      />
    </>
  );
});
