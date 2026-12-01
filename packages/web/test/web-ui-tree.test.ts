/**
 * The Web App's bridge onto the L1 Web UI state tree (state/web-ui-tree.tsx), by value:
 *
 * - `navigationFromPathname` names the page family, the scope the URL opened and the resource
 *   inside it — and nothing on a page that opens no scope; a segment that is not valid
 *   percent-encoding stays as it is.
 * - `actorFromAuth` carries the identity record as-is, the flags derived from it, and the
 *   permission words the app knows today.
 * - `hostFromAuth` carries the server's deployment flags; `features` and `plugins` are empty
 *   until their registries have a source at this layer.
 *
 * The components are effect-only mirrors; the tree-side behavior they drive is the store's,
 * covered in the web-plugin package's state-tree suite and the mount suite beside this one.
 */
import { describe, expect, it } from "vitest";
import type { UserInfo } from "@prismshadow/penguin-server/api";
import { actorFromAuth, hostFromAuth, navigationFromPathname } from "../src/state/web-ui-tree";

const user = (overrides: Partial<UserInfo> = {}): UserInfo => ({
  userId: "amy",
  isAdmin: false,
  passwordIsInitial: false,
  createdAt: "2026-01-01T00:00:00Z",
  ...overrides,
});

describe("navigationFromPathname", () => {
  it("a root or family page names the view and no scope", () => {
    expect(navigationFromPathname("/")).toEqual({
      pathname: "/",
      activeScopeKey: null,
      activeResourceQid: null,
      activeView: null,
    });
    expect(navigationFromPathname("/settings")).toEqual({
      pathname: "/settings",
      activeScopeKey: null,
      activeResourceQid: null,
      activeView: "settings",
    });
  });

  it("an instance page names the scope; a deeper segment names the resource", () => {
    expect(navigationFromPathname("/chat/abc")).toEqual({
      pathname: "/chat/abc",
      activeScopeKey: "chat/abc",
      activeResourceQid: null,
      activeView: "chat",
    });
    expect(navigationFromPathname("/chat/abc/res")).toEqual({
      pathname: "/chat/abc/res",
      activeScopeKey: "chat/abc",
      activeResourceQid: "res",
      activeView: "chat",
    });
    expect(navigationFromPathname("/org/p1/o1/chart")).toEqual({
      pathname: "/org/p1/o1/chart",
      activeScopeKey: "org/p1",
      activeResourceQid: "o1",
      activeView: "org",
    });
  });

  it("decodes a percent-encoded segment, and keeps a malformed one", () => {
    expect(navigationFromPathname("/chat/a%20b").activeScopeKey).toBe("chat/a b");
    expect(navigationFromPathname("/chat/a%zz").activeScopeKey).toBe("chat/a%zz");
  });

  it("a trailing slash is not an instance", () => {
    expect(navigationFromPathname("/chat/abc/").activeScopeKey).toBe("chat/abc");
  });
});

describe("actorFromAuth", () => {
  it("the me request still initializing is loading and unauthenticated", () => {
    expect(actorFromAuth(undefined)).toEqual({
      user: null,
      authenticated: false,
      loading: true,
      permissions: [],
    });
  });

  it("signed out is neither loading nor authenticated", () => {
    expect(actorFromAuth(null)).toEqual({
      user: null,
      authenticated: false,
      loading: false,
      permissions: [],
    });
  });

  it("a member carries the identity record and no admin word", () => {
    const amy = user();
    expect(actorFromAuth(amy)).toEqual({
      user: amy,
      authenticated: true,
      loading: false,
      permissions: [],
    });
  });

  it("the built-in admin carries the admin word", () => {
    expect(actorFromAuth(user({ isAdmin: true })).permissions).toEqual(["admin"]);
  });
});

describe("hostFromAuth", () => {
  it("carries the deployment flags the me answer held", () => {
    expect(
      hostFromAuth({
        desktopMode: true,
        uploadLimits: { attachmentMaxMb: 100 },
        companyMode: false,
        previewIsolated: true,
      }),
    ).toEqual({
      desktopMode: true,
      uploadLimits: { attachmentMaxMb: 100 },
      companyMode: false,
      previewIsolated: true,
      features: [],
      plugins: [],
    });
  });
});
