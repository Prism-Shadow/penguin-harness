/** What the ways to install are made of: a choice between a few things, and numbered steps. */
export function Choice<Id extends string>({
  label,
  options,
  chosen,
  onChoose,
  className = "",
}: {
  label: string;
  options: readonly { id: Id; name: string }[];
  chosen: Id;
  onChoose: (id: Id) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`flex gap-6 border-b border-gray-200 dark:border-gray-800 ${className}`}
    >
      {options.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={id === chosen}
          onClick={() => onChoose(id)}
          className={`-mb-px min-h-11 border-b-2 text-sm font-medium transition-colors ${
            id === chosen
              ? "border-brand-600 text-gray-900 dark:border-brand-400 dark:text-gray-100"
              : "border-transparent text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
          }`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function Steps({ steps, className = "" }: { steps: readonly string[]; className?: string }) {
  return (
    <ol className={`border-t border-gray-200 dark:border-gray-800 ${className}`}>
      {steps.map((step, index) => (
        <li
          key={step}
          className="flex items-baseline gap-4 border-b border-gray-200 py-3 text-sm leading-6 dark:border-gray-800"
        >
          <span
            aria-hidden="true"
            className="font-mono text-xs text-gray-500 tabular-nums dark:text-gray-400"
          >
            {index + 1}
          </span>
          {step}
        </li>
      ))}
    </ol>
  );
}
