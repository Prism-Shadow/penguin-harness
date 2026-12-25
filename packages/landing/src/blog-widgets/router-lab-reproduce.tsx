import { SiteCopyButton } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";

export function RouterLabPrompt({ label, text }: { label: string; text: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm leading-relaxed text-gray-900 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100">
      <div className="mb-2 flex items-center justify-between gap-2 font-semibold [&_button]:shrink-0 [&_button]:whitespace-nowrap">
        {label}
        <SiteCopyButton text={text} label={S.copy.copy} announcement={S.copy.copied} />
      </div>
      <div className="wrap-anywhere">{text}</div>
    </div>
  );
}
