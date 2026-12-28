/** Which scopes a sign-in asks for. A scope list travels as one space separated string. */

export function splitScopes(scope: string | null | undefined): string[] {
  return [...new Set((scope ?? "").split(/\s+/).filter((s) => s !== ""))];
}

/** The scopes of `wanted` that `granted` lacks. */
export function missingScopes(wanted: string | null | undefined, granted: string | null): string[] {
  const have = new Set(splitScopes(granted));
  return splitScopes(wanted).filter((s) => !have.has(s));
}

/**
 * The entry's own list when it has one, because a person wrote it; else what the server's
 * challenge names; else everything its metadata lists. What a call was refused for is added to
 * what is granted already, so that a wider sign-in never loses anything. `offline_access` is added
 * where the authorization server knows it: without it many issue no refresh token.
 */
export function scopesToAsk(input: {
  configured?: string[];
  challenged?: string;
  supported?: string[];
  granted?: string | null;
  wanted?: string | null;
  serverScopes?: string[];
}): string[] {
  const base = input.configured ?? [];
  const chosen =
    base.length > 0
      ? base
      : input.challenged !== undefined
        ? splitScopes(input.challenged)
        : (input.supported ?? []);
  const more = splitScopes(input.wanted);
  const scopes = new Set([
    ...chosen,
    ...(more.length > 0 ? splitScopes(input.granted) : []),
    ...more,
  ]);
  if (scopes.size > 0 && input.serverScopes?.includes("offline_access")) {
    scopes.add("offline_access");
  }
  return [...scopes];
}
