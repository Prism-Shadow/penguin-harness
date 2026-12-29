/** What is sent to change a task: a PUT replaces the whole file, so every field goes along. */
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import type {
  ScheduleItem,
  ScheduleUpsertRequest,
} from "@prismshadow/penguin-library-session/schedules";

/** The task's own model, never half a reference; null follows the Project's default. */
export const itemModelRef = (
  item: Pick<ScheduleItem, "provider" | "modelId">,
): ModelRefDto | null =>
  item.modelId && item.provider ? { provider: item.provider, modelId: item.modelId } : null;

/** When the task runs, as its file says it. */
export const writtenWhen = (item: ScheduleItem) => ({
  startAt: item.startAt,
  ...(item.period !== undefined ? { period: item.period } : {}),
  ...(item.days !== undefined ? { days: item.days } : {}),
  ...(item.endAt !== undefined ? { endAt: item.endAt } : {}),
});

/** The item resent as it is, with only `enabled` set to the given value. */
export function toggleBody(item: ScheduleItem, enabled: boolean): ScheduleUpsertRequest {
  const model = itemModelRef(item);
  return {
    prompt: item.prompt,
    enabled,
    ...writtenWhen(item),
    ...(item.sessionId !== undefined ? { sessionId: item.sessionId } : {}),
    ...(item.workspace !== undefined ? { workspace: item.workspace } : {}),
    ...(model ? { modelId: model.modelId, provider: model.provider } : {}),
  };
}

/**
 * A file name for a new task: the first Latin words of what it does (`check-the-nightly-build`),
 * else its first run (`task-1225-0900`), with a number after it where that name is
 * taken. Only the file and the CLI use it; a list shows `taskTitle`.
 */
export function taskFileName(prompt: string, startAt: string, taken: readonly string[]): string {
  const words = prompt.toLowerCase().match(/[a-z][a-z0-9]*/g) ?? [];
  const slug = words.slice(0, 4).join("-").slice(0, 40);
  const [, month = "", day = "", hour = "", minute = ""] =
    /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(startAt) ?? [];
  const stem = words.length >= 2 ? slug : `task-${month}${day}-${hour}${minute}`;
  let name = stem;
  for (let n = 2; taken.includes(name); n++) name = `${stem}-${n}`;
  return name;
}

/** What a list calls a task: the first line of what it does; its file's name for an empty prompt. */
export function taskTitle(item: Pick<ScheduleItem, "name" | "prompt">): string {
  return (
    item.prompt
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? item.name
  );
}
