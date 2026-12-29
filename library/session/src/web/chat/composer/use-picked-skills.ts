/** The Skills picked for the message, and those of them picked for the run that is under way. */
import { useEffect, useRef, useState } from "react";
import { toggleSkillName } from "@prismshadow/penguin-web/internal-hub";

import type { ChatInputProps } from "./props";

export function usePickedSkills({
  skills,
  skillsAnswer,
  initialSkills = [],
  initialSteeringSkills = [],
  onSkillsChange,
}: ChatInputProps) {
  const [selectedSkills, setSelected] = useState(initialSkills);
  const [steeringSkills, setSteering] = useState(initialSteeringSkills);
  const pick = (names: string[], steering: string[]) => {
    setSelected(names);
    setSteering(steering);
    onSkillsChange?.(names, steering);
  };

  // A pick the Agent turns out not to have is dropped, but only by a list that was read after this
  // box opened: an older one may not know a new Skill yet, and is asked for again, once. In a draft
  // that moves to another Agent the picks were for the last one, so any answer counts.
  const [openedAt] = useState(() => Date.now());
  const hasDoubted = useRef(false);
  const offeredBy = useRef<string | null>(null);
  useEffect(() => {
    if (!skillsAnswer || skillsAnswer.agent === null) return;
    const { agent, at, doubt } = skillsAnswer;
    const moved = offeredBy.current !== null && offeredBy.current !== agent;
    if (moved || skills.length > 0) offeredBy.current = agent;
    const known = selectedSkills.filter((name) => skills.some((s) => s.name === name));
    if (known.length === selectedSkills.length) return;
    if (!moved && (at === null || at <= openedAt)) {
      if (!hasDoubted.current) doubt();
      hasDoubted.current = true;
      return;
    }
    pick(
      known,
      steeringSkills.filter((name) => known.includes(name)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pick` is made of what is listed
  }, [skills, skillsAnswer, openedAt, selectedSkills, steeringSkills, onSkillsChange]);

  return {
    selectedSkills,
    steeringSkills,
    /** Without a word to the page: a sent message takes them, and the page knows. */
    setSelected,
    setSteering,
    toggle: (name: string, isRunning: boolean) => {
      const next = toggleSkillName(selectedSkills, name);
      const steers = (skill: string) =>
        steeringSkills.includes(skill) || (isRunning && skill === name);
      pick(next, next.filter(steers));
    },
    add: (next: string[]) => {
      if (next.length !== selectedSkills.length) pick(next, steeringSkills);
    },
    replace: (names: string[], always = false) => {
      const isSame =
        steeringSkills.length === 0 &&
        names.length === selectedSkills.length &&
        names.every((name, i) => name === selectedSkills[i]);
      if (always || !isSame) pick(names, []);
    },
  };
}
