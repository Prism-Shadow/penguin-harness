/** One of a few views, chosen by name: the shared tabs in the one look all parts of the map use. */
import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../../ui/src/primitives/tabs";
import "./switch.css";

export function Switch<K extends string>({
  label,
  groups,
  value,
  onChange,
  className,
  children,
}: {
  /** Names the switch to assistive technology. */
  label: string;
  /** What belongs together stands together. */
  groups: readonly (readonly { id: K; title: string }[])[];
  value: K;
  onChange(id: K): void;
  /** Of the view below. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tabs value={value} onValueChange={(id) => onChange(id as K)}>
      <TabsList className="map-switch" aria-label={label}>
        {groups.map((group) => (
          <div key={group[0]!.id} role="presentation">
            {group.map(({ id, title }) => (
              // One stop for the Tab key; the arrow keys go from name to name.
              <TabsTrigger key={id} value={id} tabIndex={id === value ? 0 : -1}>
                {title}
              </TabsTrigger>
            ))}
          </div>
        ))}
      </TabsList>
      <TabsContent value={value} tabIndex={-1} className={className}>
        {children}
      </TabsContent>
    </Tabs>
  );
}
