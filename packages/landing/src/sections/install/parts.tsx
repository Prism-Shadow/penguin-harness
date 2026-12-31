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
      className={`flex gap-6 border-b border-(--look-line) ${className}`}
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
              ? "border-(--look-light) text-(--look-ink)"
              : "border-transparent text-(--look-soft) hover:text-(--look-ink)"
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
    <ol className={`border-t border-(--look-line) ${className}`}>
      {steps.map((step, index) => (
        <li
          key={step}
          className="flex items-baseline gap-4 border-b border-(--look-line) py-3 text-sm leading-6"
        >
          <span aria-hidden="true" className="font-mono text-xs text-(--look-soft) tabular-nums">
            {index + 1}
          </span>
          {step}
        </li>
      ))}
    </ol>
  );
}
