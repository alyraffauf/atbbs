// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loginReturnPath, localReturnPath } from "./returnPath";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  finalizeAuthorization: vi.fn(),
  resolveIdentity: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@atcute/oauth-browser-client", () => ({
  configureOAuth: vi.fn(),
  createAuthorizationUrl: vi.fn(),
  deleteStoredSession: vi.fn(),
  getSession: mocks.getSession,
  finalizeAuthorization: mocks.finalizeAuthorization,
  OAuthUserAgent: class {
    constructor(readonly sub: string) {}
    signOut = mocks.signOut;
    handle = vi.fn();
  },
}));
vi.mock("@atbbs/core/identity", () => ({
  resolveIdentity: mocks.resolveIdentity,
}));
vi.mock("@atbbs/atproto", () => ({
  fetchJson: async () => ({
    client_id: "https://bbs.example/client-metadata.json",
    redirect_uris: ["https://bbs.example/oauth/callback"],
    scope: "atproto",
  }),
}));
vi.mock("@atbbs/core", () => ({
  createAtbbsWriterForSession: (_client: unknown, did: string) => ({ did }),
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) =>
    getSnapshot(),
}));

const accountKey = "atbbs:current-did";
const firstDid = "did:plc:first";
const secondDid = "did:plc:second";
const identity = { handle: "reader.example", pds: "https://pds.example" };

function changeAccountFromAnotherTab(did: string | null) {
  if (did) localStorage.setItem(accountKey, did);
  else localStorage.removeItem(accountKey);
  window.dispatchEvent(
    new StorageEvent("storage", {
      key: accountKey,
      newValue: did,
      storageArea: localStorage,
    }),
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.spyOn(window, "addEventListener");
  vi.spyOn(document, "addEventListener");
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  mocks.getSession.mockImplementation(async (did: string) => did);
  mocks.resolveIdentity.mockResolvedValue(identity);
});
afterEach(() => {
  for (const [type, listener] of vi.mocked(window.addEventListener).mock
    .calls) {
    if (type === "storage") window.removeEventListener(type, listener);
  }
  for (const [type, listener] of vi.mocked(document.addEventListener).mock
    .calls) {
    if (type === "visibilitychange")
      document.removeEventListener(type, listener);
  }
  vi.useRealTimers();
});

describe("account transitions", () => {
  it("keeps the callback account after the previous restore finishes", async () => {
    const oldLookup = deferred<typeof identity>();
    const lookupStarted = deferred<void>();
    mocks.resolveIdentity.mockImplementation((did: string) => {
      if (did === firstDid) {
        lookupStarted.resolve();
        return oldLookup.promise;
      }
      return Promise.resolve(identity);
    });
    localStorage.setItem(accountKey, firstDid);
    const auth = await import("./auth");
    const restore = auth.ensureAuthReady();
    await lookupStarted.promise;

    history.replaceState(null, "", "/oauth/callback#code=test");
    mocks.finalizeAuthorization.mockResolvedValue({ session: secondDid });
    await auth.completeAuthCallback();
    oldLookup.resolve({ ...identity, handle: "previous.example" });
    await restore;

    expect(auth.useAuth().writer).toEqual({ did: secondDid });
    expect(auth.getCurrentUser()).toMatchObject({
      did: secondDid,
      handle: identity.handle,
    });
    expect(localStorage.getItem(accountKey)).toBe(secondDid);
  });

  it("clears the writer on cross-tab logout and ignores a pending restore", async () => {
    localStorage.setItem(accountKey, firstDid);
    const auth = await import("./auth");
    await auth.ensureAuthReady();
    expect(auth.useAuth().writer).toEqual({ did: firstDid });

    const lookup = deferred<typeof identity>();
    const lookupStarted = deferred<void>();
    mocks.resolveIdentity.mockImplementation(() => {
      lookupStarted.resolve();
      return lookup.promise;
    });
    changeAccountFromAnotherTab(secondDid);
    expect(auth.useAuth().writer).toBeNull();
    const restore = auth.ensureAuthReady();
    await lookupStarted.promise;

    changeAccountFromAnotherTab(null);
    lookup.resolve(identity);
    await restore;
    expect(auth.useAuth()).toMatchObject({
      status: "signedOut",
      user: null,
      writer: null,
    });
    expect(localStorage.getItem(accountKey)).toBeNull();
  });

  it("uses a DID fallback when identity resolution times out", async () => {
    vi.useFakeTimers();
    const lookupStarted = deferred<void>();
    mocks.resolveIdentity.mockImplementation(
      (_did: string, { timeoutMs }: { timeoutMs: number }) => {
        lookupStarted.resolve();
        return new Promise((_, reject) => {
          setTimeout(() => reject(new Error("Lookup timed out")), timeoutMs);
        });
      },
    );
    localStorage.setItem(accountKey, firstDid);
    const auth = await import("./auth");
    await lookupStarted.promise;
    expect(mocks.resolveIdentity).toHaveBeenCalledWith(firstDid, {
      timeoutMs: 5_000,
    });
    await vi.advanceTimersByTimeAsync(5_000);
    await auth.ensureAuthReady();

    expect(auth.useAuth()).toMatchObject({
      status: "signedIn",
      user: { did: firstDid, handle: firstDid },
      writer: { did: firstDid },
    });
  });

  it("drops an identity retry when the active account changes", async () => {
    mocks.resolveIdentity.mockRejectedValueOnce(new Error("Offline"));
    localStorage.setItem(accountKey, firstDid);
    const auth = await import("./auth");
    await auth.ensureAuthReady();

    const oldLookup = deferred<typeof identity>();
    mocks.resolveIdentity.mockReturnValueOnce(oldLookup.promise);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(mocks.resolveIdentity).toHaveBeenCalledTimes(2);

    changeAccountFromAnotherTab(secondDid);
    await auth.ensureAuthReady();
    oldLookup.resolve({ ...identity, handle: "previous.example" });
    await oldLookup.promise;

    expect(auth.getCurrentUser()).toMatchObject({
      did: secondDid,
      handle: identity.handle,
    });
  });

  it("keeps another tab's selection when local revocation finishes", async () => {
    const revoke = deferred<void>();
    const revocationStarted = deferred<void>();
    mocks.signOut.mockImplementation(() => {
      revocationStarted.resolve();
      return revoke.promise;
    });
    localStorage.setItem(accountKey, firstDid);
    const auth = await import("./auth");
    await auth.ensureAuthReady();
    const logout = auth.useAuth().logout();
    expect(auth.useAuth().writer).toBeNull();
    await revocationStarted.promise;
    changeAccountFromAnotherTab(secondDid);
    await auth.ensureAuthReady();
    revoke.resolve();
    await logout;

    expect(auth.useAuth().writer).toEqual({ did: secondDid });
    expect(localStorage.getItem(accountKey)).toBe(secondDid);
  });
});

describe("login destinations", () => {
  it("preserves reply navigation and removes the login control", () => {
    expect(
      loginReturnPath(
        new URL(
          "https://bbs.example/bbs/reader.example/thread?login=1&page=2&reply=abc#reply-abc",
        ),
      ),
    ).toBe("/bbs/reader.example/thread?page=2&reply=abc#reply-abc");
  });

  it("round-trips a protected route from the auth guard through the callback", async () => {
    const { requireAuth } = await import("./loaders");
    const destination = "/account/edit?section=boards#rules";
    const result = await requireAuth(
      new Request("https://bbs.example/account/edit?section=boards"),
      () => "#rules",
    ).catch((response: Response) => response);
    expect(result).toBeInstanceOf(Response);
    const loginUrl = new URL(
      (result as Response).headers.get("Location")!,
      "https://bbs.example",
    );
    expect(loginReturnPath(loginUrl)).toBe(destination);

    sessionStorage.setItem("atbbs:post-login-redirect", destination);
    history.replaceState(null, "", "/oauth/callback#code=test");
    mocks.finalizeAuthorization.mockResolvedValue({ session: firstDid });
    const { oauthCallbackLoader } = await import("./oauthLoader");
    const redirect = await oauthCallbackLoader().catch(
      (response: Response) => response,
    );
    if (!(redirect instanceof Response)) throw redirect;
    expect(redirect.headers.get("Location")).toBe(destination);
  });

  it.each([
    "//other.example",
    "/\\other.example",
    "/a/..//other.example",
    "/oauth/callback",
    "/%6fauth/callback",
  ])("rejects %s as a return destination", (destination) => {
    expect(localReturnPath(destination, "https://bbs.example")).toBeNull();
  });
});
