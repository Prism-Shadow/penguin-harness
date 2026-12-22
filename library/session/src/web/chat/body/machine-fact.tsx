/**
 * What a capsule over the composer says of another machine: its name, and while it is out of reach
 * its state in words. On a narrow row (a phone) the state stands for the name, which stays for a
 * screen reader. This machine needs no capsule: it is where everything runs unless one says so.
 */
import { cn } from "@prismshadow/penguin-kit";
import { MonitorIcon } from "lucide-react";
import { machineLinkWord, type MachineLink } from "@prismshadow/penguin-web/internal";

export function MachineFact({ name, link }: { name: string; link: MachineLink | null }) {
  const state = machineLinkWord(link);
  return (
    <>
      <MonitorIcon aria-hidden />
      <span className={cn("min-w-0 truncate", state !== null && "@max-[26rem]/tray:sr-only")}>{name}</span>
      {state !== null && <span className="shrink-0 text-foreground">{state}</span>}
    </>
  );
}
