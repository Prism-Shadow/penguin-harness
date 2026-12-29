/** The skills that a message calls, in place of its block. */
import { BookOpenIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

import { HarnessNote } from "./body/transcript-parts";

export function SkillsBanner({ names }: { names: string[] }) {
  return (
    <HarnessNote
      icon={<BookOpenIcon />}
      label={S.chat.skillsLabel(names.length)}
      subject={S.chat.nameList(names)}
    />
  );
}
