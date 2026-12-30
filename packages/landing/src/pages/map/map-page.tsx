/**
 * The Harness Map (/map and every place under it), a chunk of its own (see router.tsx): a prompt
 * that hands it to an Agent, the architecture over its four trees, the repositories, the documents of
 * each module, and the scenarios. The address is the state (lib/map/address.ts): the entry that is
 * held lit, or the place whose details are open.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { hasEscLayers, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { AtlasIndex } from "../../../../docs/map/src/types";
import { Architecture } from "../../components/map/architecture/architecture";
import { CopyButton } from "../../components/map/copy-button";
import { Drawer } from "../../components/map/drawer";
import { NeonBackground } from "../../components/neon-bg";
import { useDocumentMeta } from "../../lib/document-meta";
import { readAddress, siteHref, writeAddress } from "../../lib/map/address";
import { loadIndex, world } from "../../lib/map/data";
import { threadOf } from "../../lib/map/thread";
import { S } from "../../lib/strings";
import "../../components/map/map.css";

const Parts = lazy(() => import("../../components/map/parts"));
const loadPanel = () => import("../../components/map/panel");
const DetailPanel = lazy(() => loadPanel().then((panel) => ({ default: panel.DetailPanel })));

// Kept for the visit: switching the language remounts the page.
let index: AtlasIndex | null = null;

/** The map as one text (scripts/map-plugin.ts), on whichever host the page is read. */
const textUrl = (locale: "zh" | "en") =>
  new URL(siteHref(locale === "zh" ? "/harness-map.zh.md" : "/harness-map.md"), location.href).href;

export function MapPage() {
  const { locale } = useSiteLocale();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { id, mark } = useMemo(() => readAddress(pathname, search), [pathname, search]);

  const [atlas, setAtlas] = useState(index);
  useEffect(() => {
    if (atlas) return;
    // A chunk that fails to load reloads the page (main.tsx): nothing to handle here.
    loadIndex().then(
      (loaded) => setAtlas((index = loaded)),
      () => undefined,
    );
    loadPanel().catch(() => undefined);
  }, [atlas]);
  const nodes = useMemo(
    () => new Map((atlas?.nodes ?? world.nodes).map((node) => [node.id, node])),
    [atlas],
  );

  const node = id === null ? undefined : nodes.get(id);
  useEffect(() => {
    if (!atlas || id === null || node) return;
    // A place that has gone: the nearest one its address still names.
    let near = id;
    while (near.includes("/") && !nodes.has(near)) near = near.slice(0, near.lastIndexOf("/"));
    void navigate(writeAddress({ id: nodes.has(near) ? near : null }), { replace: true });
  }, [atlas, id, node, nodes, navigate]);
  const thread = useMemo(
    () => (node ? threadOf(node.id, nodes, atlas?.edges ?? []) : new Set<string>()),
    [atlas, node, nodes],
  );

  const hold = useCallback(
    (entry: string | null) => void navigate(writeAddress({ mark: entry })),
    [navigate],
  );
  const open = useCallback(
    (place: string | null) => void navigate(writeAddress({ id: place })),
    [navigate],
  );
  const chosen = id !== null || mark !== null;
  useEffect(() => {
    if (!chosen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog over the page takes the key for itself.
      if (event.key === "Escape" && !event.defaultPrevented && !hasEscLayers()) open(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [chosen, open]);

  useDocumentMeta(
    node ? `${node.title[locale]} | ${S.map.title}` : S.map.title,
    node ? node.line[locale] : S.map.description,
  );

  const onClick = (event: MouseEvent) => {
    if (
      chosen &&
      !(event.target as Element).closest("a, button, summary, pre, aside, [role=dialog]")
    )
      open(null);
  };
  const prompt = S.map.prompt.text(textUrl(locale));
  return (
    <div className="map site-ui" data-ready={atlas ? "" : undefined} onClick={onClick}>
      <header className="map-top">
        {/* The light the site's other pages stand in, here behind the head alone. */}
        <div className="map-ground">
          <NeonBackground />
        </div>
        <h1>{S.map.title}</h1>
        <p>{S.map.lead}</p>
        <div className="map-prompt">
          <div>
            <h2>{S.map.prompt.title}</h2>
            <CopyButton className="map-copy" label={S.map.prompt.copy} text={prompt} />
          </div>
          <pre>{prompt}</pre>
        </div>
      </header>
      <section id="architecture" className="map-part" aria-labelledby="map-architecture">
        <h2 id="map-architecture">{S.map.architecture.title}</h2>
        <p>{S.map.architecture.how}</p>
        <Architecture nodes={nodes} chosen={id} held={mark} onChoose={open} onHold={hold} />
      </section>
      <Suspense fallback={<div className="map-rest" />}>
        <Parts />
      </Suspense>
      {node && (
        <Drawer>
          <Suspense>
            <DetailPanel
              key={node.id}
              node={node}
              nodes={nodes}
              footprint={atlas?.footprints[node.id]}
              thread={thread}
              locale={locale}
              onClose={() => open(null)}
            />
          </Suspense>
        </Drawer>
      )}
    </div>
  );
}
