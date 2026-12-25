/** Links into the source on GitHub, at the commit the map was read from. */
import { world } from "../../lib/map/data";

export function sourceUrl(path: string, line?: number): string {
  const at = line === undefined ? "" : `#L${line}`;
  return `https://github.com/Prism-Shadow/penguin-harness/blob/${world.commit || "main"}/${path}${at}`;
}

/** A long path breaks at its slashes, never inside a name. */
export function BrokenPath({ path }: { path: string }) {
  return path.split("/").map((part, index, parts) => (
    <span key={index}>
      {part}
      {index < parts.length - 1 && (
        <>
          /<wbr />
        </>
      )}
    </span>
  ));
}

export function SourceLink({ path, line }: { path: string; line?: number }) {
  return (
    <a
      className="map-source"
      href={sourceUrl(path, line)}
      target="_blank"
      rel="noreferrer"
      title={line === undefined ? path : `${path}:${line}`}
    >
      <BrokenPath path={path} />
    </a>
  );
}
