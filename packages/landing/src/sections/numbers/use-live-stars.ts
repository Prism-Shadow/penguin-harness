/** The repository's stars as GitHub has them now; the figure of the last build until it answers. */
import { useEffect, useState } from "react";
import { REPO_API_URL } from "../../lib/links";

export function useLiveStars(built: number): number {
  const [stars, setStars] = useState(built);
  useEffect(() => {
    const controller = new AbortController();
    // The header asks with the same request, so the browser answers one of the two from its cache.
    fetch(REPO_API_URL, {
      signal: controller.signal,
      headers: { Accept: "application/vnd.github+json" },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { stargazers_count?: unknown } | null) => {
        if (!controller.signal.aborted && typeof data?.stargazers_count === "number")
          setStars(data.stargazers_count);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return stars;
}
