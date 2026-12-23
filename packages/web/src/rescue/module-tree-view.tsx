/**
 * A version's whole module tree, read off its recorded interface table: the groups and
 * the nodes under them, each with what it requires, provides, exports and contributes.
 * Pure rendering over the table — the same data the CI page draws.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Alert,
  AlertDescription,
  Badge,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Empty,
  EmptyDescription,
  EmptyHeader,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon } from "lucide-react";

import * as api from "../api/endpoints";
import { S } from "../lib/strings";
import { failureNode } from "../lib/failure";

interface Manifest {
  name: string;
  kind?: "module" | "component";
  requires: Record<string, { iface: string; from?: string }>;
  provides: Record<string, string>;
  contributes: Record<string, unknown[]>;
  children: Array<string | { keyed: string }>;
  exports?: string[];
}
interface Table {
  hash: string;
  modules: Record<string, Manifest>;
  ifaces: Record<string, unknown>;
}

type NodeKind = "group" | "module" | "component";
const kindOf = (m: Manifest): NodeKind =>
  m.kind === "component" ? "component" : m.exports?.length ? "group" : "module";
const kindBadge: Record<NodeKind, "outline" | "secondary" | "success"> = {
  group: "outline",
  module: "secondary",
  component: "success",
};
const short = (key: string) => key.slice(key.indexOf("#") + 1);

/** A tree item's value: the path to the node, so a node listed under two parents stays two items. */
const SEP = "\u0000";
const nameOf = (value: string) => value.slice(value.lastIndexOf(SEP) + 1);

function Node({ name, table, path }: { name: string; table: Table; path: string }) {
  const value = path === "" ? name : path + SEP + name;
  const m = table.modules[name];
  if (m === undefined) {
    return (
      <TreeItem value={value} disabled>
        <TreeItemLabel className="text-muted-foreground">{name}</TreeItemLabel>
      </TreeItem>
    );
  }
  const kind = kindOf(m);
  const children = m.children.filter((c): c is string => typeof c === "string");
  const wildcard = m.children.length !== children.length;
  return (
    <TreeItem value={value}>
      <TreeItemLabel>
        <Badge variant={kindBadge[kind]}>{S.harnessHistory.kind[kind]}</Badge>
        <span className="min-w-0 break-all font-mono">{name}</span>
      </TreeItemLabel>
      {children.length > 0 || wildcard ? (
        <TreeGroup>
          {children.map((c) => (
            <Node key={c} name={c} table={table} path={value} />
          ))}
          {wildcard ? (
            <TreeItem value={value + SEP + "*"} disabled>
              <TreeItemLabel className="text-muted-foreground">
                {S.harnessHistory.extensionSlot}
              </TreeItemLabel>
            </TreeItem>
          ) : null}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
}

/** An interface named short, with its whole key on hover and focus. */
function Hinted({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

function Detail({ name, table }: { name: string; table: Table }) {
  const t = S.harnessHistory;
  const m = table.modules[name];
  if (m === undefined) return null;
  const kind = kindOf(m);
  const req = Object.entries(m.requires);
  const prov = Object.entries(m.provides);
  const contrib = Object.entries(m.contributes);
  const exportsSet = new Set(m.exports ?? []);
  const row = (label: string, body: ReactNode) => (
    <DescriptionListItem>
      <DescriptionListTerm>{label}</DescriptionListTerm>
      <DescriptionListDetails className="min-w-0">{body}</DescriptionListDetails>
    </DescriptionListItem>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Badge variant={kindBadge[kind]}>{t.kind[kind]}</Badge>
        <span className="min-w-0 break-all font-mono text-sm">{name}</span>
      </div>
      <DescriptionList>
        {row(
          t.requires,
          req.length === 0 ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <ul className="flex flex-col gap-px font-mono text-xs">
              {req.map(([f, r]) => (
                <li key={f}>
                  <Hinted hint={r.iface}>
                    {f}: {short(r.iface)}
                  </Hinted>
                  {r.from ? <span className="text-muted-foreground"> ← {r.from}</span> : null}
                </li>
              ))}
            </ul>
          ),
        )}
        {row(
          kind === "group" ? t.exports : t.provides,
          prov.length === 0 ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <ul className="flex flex-col gap-px font-mono text-xs">
              {prov.map(([a, k]) => (
                <li key={a}>
                  <Hinted hint={k}>
                    {a}
                    {a !== short(k) ? (
                      <span className="text-muted-foreground">: {short(k)}</span>
                    ) : null}
                  </Hinted>
                  {kind === "group" && !exportsSet.has(a) ? (
                    <span className="text-muted-foreground"> ({t.ownProvision})</span>
                  ) : null}
                </li>
              ))}
            </ul>
          ),
        )}
        {contrib.length > 0
          ? row(
              t.contributes,
              <ul className="flex flex-col gap-px font-mono text-xs">
                {contrib.map(([slot, items]) => (
                  <li key={slot}>
                    {slot} × {items.length}
                  </li>
                ))}
              </ul>,
            )
          : null}
      </DescriptionList>
    </div>
  );
}

export function ModuleTreeView({ hash }: { hash: string }) {
  const t = S.harnessHistory;
  const [table, setTable] = useState<Table | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setTable(null);
    setError(null);
    setSelected(null);
    void api
      .getVersionIfacesTable(hash)
      .then((data) => {
        if (!cancelled) setTable(data as Table);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          failureNode(err, {
            what: "a harness version's module tree could not be read",
          }),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [hash]);
  const roots = useMemo(() => {
    if (table === null) return [];
    const childOf = new Set<string>();
    for (const m of Object.values(table.modules))
      for (const c of m.children) if (typeof c === "string") childOf.add(c);
    return Object.keys(table.modules).filter((n) => !childOf.has(n));
  }, [table]);
  if (error !== null)
    return (
      <Alert variant="destructive" className="mt-2">
        <CircleAlertIcon />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  if (table === null) return <Skeleton className="mt-2 h-9 w-full" />;
  return (
    <div className="mt-2 grid gap-4 md:grid-cols-[minmax(280px,1fr)_minmax(280px,1fr)]">
      <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-border p-1">
        <Tree
          aria-label={t.viewTree}
          value={selected}
          onValueChange={setSelected}
          defaultExpanded={roots}
        >
          {roots.map((r) => (
            <Node key={r} name={r} table={table} path="" />
          ))}
        </Tree>
      </div>
      <div className="rounded-lg border border-border p-3">
        {selected === null || table.modules[nameOf(selected)] === undefined ? (
          <Empty className="border-0 p-4">
            <EmptyHeader>
              <EmptyDescription>{t.pickNode}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Detail name={nameOf(selected)} table={table} />
        )}
      </div>
    </div>
  );
}
