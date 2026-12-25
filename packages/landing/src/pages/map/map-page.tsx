/** The Harness Map (/map and every place under it), a chunk of its own (see router.tsx). */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { useDocumentMeta } from "../../lib/document-meta";
import { world } from "../../lib/map/data";
import { S } from "../../lib/strings";

export function MapPage() {
  const { locale } = useSiteLocale();
  useDocumentMeta(S.map.title, S.map.description);
  return (
    <section className="mx-auto max-w-5xl px-4 py-16">
      <h1 className="text-3xl font-semibold">{S.map.title}</h1>
      <ul className="mt-8">
        {world.nodes
          .filter((node) => node.parent === null)
          .map((node) => (
            <li key={node.id}>{node.title[locale]}</li>
          ))}
      </ul>
    </section>
  );
}
