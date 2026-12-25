import { useState } from "react";
import { S, zh } from "../lib/strings";

// v1.3.2: join the s-lora16 test predictions to outcomes_test.jsonl by id, keep
// scores <= 0.192046, then order by increasing score. Each row holds 22 answers.
const outcomes = [
  "×−×==+=×=−========−=+=",
  "=+==−==========+==×==×",
  "−=====−======×+====+==",
  "×=========×=×==−−−−−×=",
].join("");
const groups = [
  { start: 0, end: 88, zh: "全部 88 道", en: "All 88" },
  { start: 0, end: 81, zh: "前 81 道", en: "First 81" },
  { start: 81, end: 88, zh: "最后 7 道", en: "Last 7" },
] as const;
const keys = [
  {
    sign: "=",
    zh: "都答对",
    en: "Both right",
    color: "bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-200",
  },
  {
    sign: "×",
    zh: "都答错",
    en: "Both wrong",
    color: "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-100",
  },
  {
    sign: "−",
    zh: "由对变错",
    en: "Right to wrong",
    color: "bg-amber-600 text-white dark:bg-amber-400 dark:text-gray-950",
  },
  {
    sign: "+",
    zh: "由错变对",
    en: "Wrong to right",
    color: "bg-emerald-700 text-white dark:bg-emerald-400 dark:text-gray-950",
  },
];
const card =
  "mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100";

export function RouterLabOutcomes() {
  const lang = S === zh ? "zh" : "en";
  const [group, setGroup] = useState<(typeof groups)[number]>(groups[0]);
  const selected = outcomes.slice(group.start, group.end).split("");
  const count = (sign: string) => selected.filter((item) => item === sign).length;
  const delta = count("+") - count("−");
  return (
    <div className={card}>
      <fieldset className="min-w-0">
        <legend className="mb-3 font-semibold">
          {lang === "zh" ? "按难度分从低到高排列" : "Questions in order of increasing score"}
        </legend>
        <div className="grid grid-cols-3 gap-1">
          {groups.map((item) => (
            <label key={item.en} className="cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name="router-lab-range"
                checked={group === item}
                onChange={() => setGroup(item)}
              />
              <span className="block rounded-md bg-gray-100 py-2 text-center text-xs font-medium peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 sm:text-sm dark:bg-gray-800 dark:peer-checked:bg-brand-300 dark:peer-checked:text-gray-950">
                {item[lang]}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div
        aria-hidden="true"
        className="my-4 grid grid-cols-11 gap-1 sm:grid-cols-[repeat(22,minmax(0,1fr))]"
      >
        {outcomes.split("").map((sign, index) => (
          <span
            key={index}
            className={`flex aspect-square items-center justify-center rounded-xs text-xs leading-none font-semibold sm:rounded sm:text-sm ${keys.find((item) => item.sign === sign)?.color} ${index < group.start || index >= group.end ? "opacity-15" : ""}`}
          >
            {sign}
          </span>
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:gap-x-10 sm:text-sm">
          {keys.map((item) => (
            <div key={item.sign} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`inline-flex size-4 shrink-0 items-center justify-center rounded-sm font-semibold ${item.color}`}
              >
                {item.sign}
              </span>
              {item[lang]}
              <span className="ml-auto font-semibold">{count(item.sign)}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-3 font-medium dark:border-gray-800">
          <span>{lang === "zh" ? "答对题数变化" : "Change in correct answers"}</span>
          <span>
            {count("+")} − {count("−")} = {delta < 0 ? `−${-delta}` : delta}
          </span>
        </div>
      </div>
    </div>
  );
}
