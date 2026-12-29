# @prismshadow/penguin-library-mcp

## Overview

Signing an Agent in to an MCP server that requires OAuth: the {@link McpCredentials} contract a running Session's requests go by, the {@link McpSignIn} contract behind the sign-in dialog and the CLI, the store of what a sign-in yielded, and the HTTP routes.

## Boundary

The MCP connection itself (transports, tools, calls) belongs to `@prismshadow/penguin-core`; it asks {@link McpCredentials} for a token before a request and reports a refusal. The OAuth protocol belongs to the official SDK, whose single functions are used; what the MCP specification asks of a client beyond them (PKCE must be advertised, the metadata must describe this server, which addresses may be contacted) is checked here. The server loads this package as a plugin (`src/plugin.ts`), which brings the tables and nothing else; their DDL lives in `src/schema.ts`. The services, reading an Agent's entries and vault, and the routes are the server's assembly, which takes them from the package's subpaths. The package's index is copied whole into that plugin, so it imports neither the SDK nor `undici`.

**Non-goals:** No sign-in for stdio servers, no credentials per user, no copy of a credential on another machine, no encryption at rest, and no lock across processes: one server owns a data root.

## Invariants

### A token never leaves the host's side

> No route answers with an access token, a refresh token, an authorization code, a PKCE verifier or a client secret, and no error of this package quotes what a remote server wrote.

A Session is given one access token per request through {@link McpCredentials}, and {@link McpCredentials.secrets} names every value that must not appear in a result.

### A credential is one server's

> {@link McpCredentials} hands out a token only while the entry has the canonical URL, and the issuer if it names one, that the credential was issued for.

Members, plugins and the Agent itself can edit an entry; without this, a changed URL would collect the token.

### One refresh, stored before it is used

> However many Sessions and platform generations ask, a credential is refreshed once at a time, and its result is written only over the credential it started from.

Many authorization servers accept a refresh token once and revoke the whole grant when it is seen again.

### The callback only deposits

> The route a browser is sent back to contacts nobody and stores nothing in the database; the code is redeemed on the owner's own signed-in poll or paste.

That route cannot ask for a session: the browser an authorization server redirects may hold none.
