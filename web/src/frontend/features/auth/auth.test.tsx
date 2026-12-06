// @vitest-environment jsdom
import { act } from "react";
import {
  createMemoryRouter,
  MemoryRouter,
  RouterProvider,
} from "react-router-dom";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { syncAccountRoutesWithAuth } from "../../app/router/accountRevalidation";
import {
  checkAsyncProperty,
  checkProperty,
  CoverageTracker,
  createDeferred,
  swarmOperations,
  type Deferred,
} from "../../../testing/praxis";
import { mountReact, pressKey } from "../../../testing/dom";

const {
  initOAuthMock,
  createAuthorizationUrlMock,
  finalizeAuthorizationMock,
  getSessionMock,
  deleteStoredSessionMock,
  resolveIdentityMock,
  createWriterMock,
  signOutMock,
} = vi.hoisted(() => ({
  initOAuthMock: vi.fn(),
  createAuthorizationUrlMock: vi.fn(),
  finalizeAuthorizationMock: vi.fn(),
  getSessionMock: vi.fn(),
  deleteStoredSessionMock: vi.fn(),
  resolveIdentityMock: vi.fn(),
  createWriterMock: vi.fn(),
  signOutMock: vi.fn(),
}));

vi.mock("./browserOAuth", () => ({
  IDENTITY_TIMEOUT_MS: 5_000,
  initOAuth: initOAuthMock,
}));

vi.mock("@atcute/client", () => ({
  Client: class FakeClient {
    constructor(public options: unknown) {}
  },
}));

vi.mock("@atcute/oauth-browser-client", () => ({
  createAuthorizationUrl: createAuthorizationUrlMock,
  finalizeAuthorization: finalizeAuthorizationMock,
  getSession: getSessionMock,
  deleteStoredSession: deleteStoredSessionMock,
  OAuthUserAgent: class FakeOAuthUserAgent {
    sub: string;
    constructor(session: { info: { sub: string } }) {
      this.sub = session.info.sub;
    }
    signOut() {
      return signOutMock(this.sub);
    }
  },
}));

vi.mock("@atbbs/core/identity", () => ({
  resolveIdentity: resolveIdentityMock,
  searchHandles: vi.fn(async () => []),
}));

vi.mock("@atbbs/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@atbbs/core")>();
  return {
    ...actual,
    createAtbbsWriterForSession: createWriterMock,
  };
});

import * as authMod from "./auth";
import AccountRoute from "./components/AccountRoute";
import { LoginModalProvider, useLoginModal } from "./loginModal";
import LoginModal from "./components/LoginModal";

const CURRENT_DID_KEY = "atbbs:current-did";
const IDENTITY_KEY = "atbbs:identity-v1";
const POST_LOGIN_KEY = "atbbs:post-login-redirect";

async function flushMicrotasks() {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
  }
}

async function resetAuthToSignedOut() {
  localStorage.removeItem(CURRENT_DID_KEY);
  localStorage.removeItem(IDENTITY_KEY);
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  window.dispatchEvent(
    new StorageEvent("storage", {
      key: CURRENT_DID_KEY,
      storageArea: localStorage,
    }),
  );
  await authMod.ensureAuthReady();
}

afterEach(async () => {
  vi.restoreAllMocks();
  initOAuthMock.mockResolvedValue("atproto");
  signOutMock.mockResolvedValue(undefined);
  await resetAuthToSignedOut();
  vi.clearAllMocks();
});

describe("auth session concurrency & fault-injection state machine", () => {
  it("prevents stale out-of-order session restores from overwriting newer account state across storage switches and concurrent logouts", async () => {
    const coverage = new CoverageTracker();

    type AuthOp =
      | { type: "storageSwitch"; did: string | null }
      | { type: "logout" }
      | { type: "settleSession"; oldest: boolean; succeed: boolean }
      | { type: "settleIdentity"; oldest: boolean; succeed: boolean }
      | { type: "visibilityRetry" };

    const switchNonNullOp: fc.Arbitrary<AuthOp> = fc.record({
      type: fc.constant("storageSwitch" as const),
      did: fc.constantFrom("did:plc:alice", "did:plc:bob"),
    });
    const switchAnyOp: fc.Arbitrary<AuthOp> = fc.record({
      type: fc.constant("storageSwitch" as const),
      did: fc.constantFrom(null, "did:plc:alice", "did:plc:bob"),
    });
    const logoutOp: fc.Arbitrary<AuthOp> = fc.constant({
      type: "logout" as const,
    });
    const settleSessionOkOp: fc.Arbitrary<AuthOp> = fc.record({
      type: fc.constant("settleSession" as const),
      oldest: fc.boolean(),
      succeed: fc.constant(true),
    });
    const settleSessionAnyOp: fc.Arbitrary<AuthOp> = fc.record({
      type: fc.constant("settleSession" as const),
      oldest: fc.boolean(),
      succeed: fc.boolean(),
    });
    const settleIdentityOp: fc.Arbitrary<AuthOp> = fc.record({
      type: fc.constant("settleIdentity" as const),
      oldest: fc.boolean(),
      succeed: fc.boolean(),
    });
    const visibilityOp: fc.Arbitrary<AuthOp> = fc.constant({
      type: "visibilityRetry" as const,
    });

    const swarmArb = swarmOperations<AuthOp>(
      [
        {
          name: "identity-race",
          entries: [
            { weight: 3, arbitrary: switchNonNullOp },
            { weight: 5, arbitrary: settleSessionOkOp },
            { weight: 5, arbitrary: settleIdentityOp },
            { weight: 1, arbitrary: logoutOp },
            { weight: 1, arbitrary: visibilityOp },
          ],
        },
        {
          name: "switch-and-logout-storm",
          entries: [
            { weight: 4, arbitrary: switchAnyOp },
            { weight: 3, arbitrary: logoutOp },
            { weight: 4, arbitrary: settleSessionAnyOp },
            { weight: 3, arbitrary: settleIdentityOp },
            { weight: 1, arbitrary: visibilityOp },
          ],
        },
      ],
      { minLength: 8, maxLength: 20 },
    );

    await checkAsyncProperty(
      fc.asyncProperty(swarmArb, async ({ ops }) => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        await resetAuthToSignedOut();

        interface PendingSession {
          did: string;
          deferred: Deferred<{ info: { sub: string } }>;
        }
        interface PendingIdentity {
          did: string;
          deferred: Deferred<{ did: string; handle: string; pds: string }>;
        }
        const pendingSessions: PendingSession[] = [];
        const pendingIdentities: PendingIdentity[] = [];
        const logoutPromises: Promise<void>[] = [];

        initOAuthMock.mockResolvedValue("atproto");
        getSessionMock.mockImplementation((did: string) => {
          const deferred = createDeferred<{ info: { sub: string } }>();
          pendingSessions.push({ did, deferred });
          return deferred.promise;
        });
        resolveIdentityMock.mockImplementation((did: string) => {
          const deferred = createDeferred<{
            did: string;
            handle: string;
            pds: string;
          }>();
          pendingIdentities.push({ did, deferred });
          return deferred.promise;
        });
        createWriterMock.mockImplementation(
          (_c: unknown, did: string, pdsUrl: string) => ({
            did,
            pdsUrl,
          }),
        );
        signOutMock.mockResolvedValue(undefined);

        let latestSnapshot: authMod.AuthSnapshot = {
          status: "signedOut",
          user: authMod.getCurrentUser(),
          writer: null,
        };
        const unsub = authMod.subscribeAuth((snap) => {
          latestSnapshot = snap;
        });

        let latestHookLogout!: () => Promise<void>;
        function Reader() {
          const auth = authMod.useAuth();
          latestHookLogout = auth.logout;
          latestSnapshot = {
            status: auth.status,
            user: auth.user,
            writer: auth.writer,
          };
          return null;
        }
        const tree = await mountReact(<Reader />);

        try {
          for (const op of ops) {
            if (op.type === "storageSwitch") {
              if (op.did === null) localStorage.removeItem(CURRENT_DID_KEY);
              else localStorage.setItem(CURRENT_DID_KEY, op.did);

              await act(async () => {
                window.dispatchEvent(
                  new StorageEvent("storage", {
                    key: CURRENT_DID_KEY,
                    storageArea: localStorage,
                  }),
                );
                await flushMicrotasks();
              });
              coverage.hit("storageSwitch");
            } else if (op.type === "logout") {
              await act(async () => {
                logoutPromises.push(latestHookLogout());
                await flushMicrotasks();
              });
              expect(latestSnapshot.status).toBe("signedOut");
              expect(latestSnapshot.user).toBeNull();
              expect(latestSnapshot.writer).toBeNull();
              coverage.hit("logout");
            } else if (op.type === "settleSession") {
              const idx = op.oldest ? 0 : pendingSessions.length - 1;
              const entry = pendingSessions.splice(idx, 1)[0];
              if (!entry) continue;
              await act(async () => {
                if (op.succeed) {
                  entry.deferred.resolve({ info: { sub: entry.did } });
                } else {
                  entry.deferred.reject(new Error("session expired"));
                }
                await flushMicrotasks();
              });
              coverage.hit(op.succeed ? "session-ok" : "session-fail");
            } else if (op.type === "settleIdentity") {
              const idx = op.oldest ? 0 : pendingIdentities.length - 1;
              const entry = pendingIdentities.splice(idx, 1)[0];
              if (!entry) continue;
              await act(async () => {
                if (op.succeed) {
                  entry.deferred.resolve({
                    did: entry.did,
                    handle: `${entry.did.slice(8)}.test`,
                    pds: `https://pds.${entry.did.slice(8)}.test`,
                  });
                } else {
                  entry.deferred.reject(new Error("plc timeout"));
                }
                await flushMicrotasks();
              });
              coverage.hit(op.succeed ? "identity-ok" : "identity-fail");
            } else if (op.type === "visibilityRetry") {
              Object.defineProperty(document, "visibilityState", {
                configurable: true,
                value: "visible",
              });
              await act(async () => {
                document.dispatchEvent(new Event("visibilitychange"));
                await flushMicrotasks();
              });
              coverage.hit("visibilityRetry");
            }

            // Core auth invariants must ALWAYS hold after every single step:
            if (latestSnapshot.status === "signedIn") {
              expect(latestSnapshot.user).not.toBeNull();
              expect(latestSnapshot.writer).not.toBeNull();
              // A stale restore from an older DID can NEVER overwrite the current account!
              expect(latestSnapshot.user!.did).toBe(
                localStorage.getItem(CURRENT_DID_KEY),
              );
            } else {
              expect(latestSnapshot.user).toBeNull();
              expect(latestSnapshot.writer).toBeNull();
            }
            expect(authMod.getCurrentUser()).toEqual(latestSnapshot.user);
          }

          // Drain any queued deferreds so nothing leaks across runs.
          await act(async () => {
            while (pendingSessions.length > 0 || pendingIdentities.length > 0) {
              while (pendingSessions.length > 0) {
                const entry = pendingSessions.shift()!;
                entry.deferred.resolve({ info: { sub: entry.did } });
              }
              await flushMicrotasks();
              while (pendingIdentities.length > 0) {
                const entry = pendingIdentities.shift()!;
                entry.deferred.resolve({
                  did: entry.did,
                  handle: `${entry.did.slice(8)}.test`,
                  pds: `https://pds.${entry.did.slice(8)}.test`,
                });
              }
              await flushMicrotasks();
            }
            await Promise.all(logoutPromises);
          });
        } finally {
          unsub();
          await tree.unmount();
        }
      }),
      { numRuns: 30, maxRuns: 50 },
    );

    coverage.assertCovered(
      [
        "storageSwitch",
        "logout",
        "session-ok",
        "session-fail",
        "identity-ok",
        "identity-fail",
      ],
      1,
    );
  });

  it("regression: completeAuthCallback recovers cleanly after a failed callback so a subsequent callback attempt can succeed", async () => {
    await resetAuthToSignedOut();

    initOAuthMock.mockResolvedValue("atproto");
    resolveIdentityMock.mockResolvedValue({
      did: "did:plc:alice",
      handle: "alice.test",
      pds: "https://pds.alice.test",
    });
    createWriterMock.mockReturnValue({ did: "did:plc:alice" });
    finalizeAuthorizationMock.mockResolvedValue({
      session: { info: { sub: "did:plc:alice" } },
    });

    // First attempt: missing code/error -> rejects.
    window.history.replaceState(null, "", "/oauth/callback");
    await expect(authMod.completeAuthCallback()).rejects.toThrow(
      "missing code/error",
    );

    // Second attempt: valid code -> must NOT stay stuck on the previous rejected promise!
    window.history.replaceState(null, "", "/oauth/callback?code=good-code");
    await expect(authMod.completeAuthCallback()).resolves.toBeUndefined();
    expect(authMod.getCurrentUser()?.did).toBe("did:plc:alice");
  });

  it("takePostLoginRedirect clears storage and rejects non-local, malformed, or /oauth redirects", () => {
    checkProperty(
      fc.property(
        fc.constantFrom(
          "/bbs/alice.test",
          "//evil.example/pwn",
          "/oauth/callback",
          "https://evil.example/",
          "/\\[::1",
        ),
        (stored) => {
          sessionStorage.setItem(POST_LOGIN_KEY, stored);
          const result = authMod.takePostLoginRedirect();
          expect(sessionStorage.getItem(POST_LOGIN_KEY)).toBeNull();
          if (stored === "/bbs/alice.test") {
            expect(result).toBe("/bbs/alice.test");
          } else {
            expect(result).toBeNull();
          }
        },
      ),
      { numRuns: 20 },
    );
  });

  it("survives localStorage and sessionStorage exceptions without throwing", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: CURRENT_DID_KEY,
        storageArea: localStorage,
      }),
    );
    await expect(authMod.ensureAuthReady()).resolves.toBeUndefined();
    expect(authMod.getCurrentUser()).toBeNull();
    expect(authMod.takePostLoginRedirect()).toBeNull();
  });
});

describe("accountRevalidation & AccountRoute properties", () => {
  it("revalidates iff auth is settled, navigation is idle, and any requiresAccount match has a mismatched DID", () => {
    const coverage = new CoverageTracker();
    const didArb = fc.constantFrom(undefined, "did:plc:alice", "did:plc:bob");

    checkProperty(
      fc.property(
        fc.constantFrom(
          "loading" as const,
          "signedIn" as const,
          "signedOut" as const,
        ),
        didArb,
        fc.oneof(
          { weight: 3, arbitrary: fc.constant("idle" as const) },
          { weight: 1, arbitrary: fc.constant("loading" as const) },
          { weight: 1, arbitrary: fc.constant("submitting" as const) },
        ),
        fc.array(
          fc.record({
            id: fc.constantFrom("r1", "r2", "r3"),
            requiresAccount: fc.boolean(),
            loadedDid: didArb,
          }),
          { minLength: 1, maxLength: 3 },
        ),
        (status, currentDid, navState, rawMatches) => {
          const matches = [
            ...new Map(rawMatches.map((m) => [m.id, m])).values(),
          ];
          let listener:
            | ((snap: {
                status: typeof status;
                user: { did: string; handle: string; pdsUrl: string } | null;
                writer: null;
              }) => void)
            | null = null;
          const revalidate = vi.fn(async () => {});

          const loaderData: Record<string, { user?: { did: string } }> = {};
          for (const m of matches) {
            loaderData[m.id] = m.loadedDid
              ? { user: { did: m.loadedDid } }
              : {};
          }

          const unsubscribe = syncAccountRoutesWithAuth(
            {
              state: {
                navigation: { state: navState } as never,
                matches: matches.map((m) => ({
                  route: {
                    id: m.id,
                    handle: m.requiresAccount ? { requiresAccount: true } : {},
                  },
                })) as never,
                loaderData,
              },
              revalidate,
            },
            (cb) => {
              listener = cb as never;
              return () => {};
            },
          );

          const user =
            status === "signedIn" && currentDid
              ? {
                  did: currentDid,
                  handle: "a.test",
                  pdsUrl: "https://pds.test",
                }
              : null;
          listener!({ status, user, writer: null });
          unsubscribe();

          const shouldRevalidate =
            status !== "loading" &&
            navState === "idle" &&
            matches.some((m) => m.requiresAccount && m.loadedDid !== user?.did);

          expect(revalidate).toHaveBeenCalledTimes(shouldRevalidate ? 1 : 0);
          coverage.hit(shouldRevalidate ? "revalidated" : "skipped");
        },
      ),
      { numRuns: 200 },
    );

    coverage.assertCovered(["revalidated", "skipped"], 20);
  });

  it("AccountRoute renders children strictly when active auth user DID equals loaded user DID", async () => {
    initOAuthMock.mockResolvedValue("atproto");
    getSessionMock.mockResolvedValue({ info: { sub: "did:plc:alice" } });
    resolveIdentityMock.mockResolvedValue({
      did: "did:plc:alice",
      handle: "alice.test",
      pds: "https://pds.alice.test",
    });
    createWriterMock.mockReturnValue({ did: "did:plc:alice" });

    localStorage.setItem(CURRENT_DID_KEY, "did:plc:alice");
    localStorage.setItem(
      IDENTITY_KEY,
      JSON.stringify({
        version: 1,
        did: "did:plc:alice",
        handle: "alice.test",
        pdsUrl: "https://pds.alice.test",
      }),
    );
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: CURRENT_DID_KEY,
        storageArea: localStorage,
      }),
    );
    await authMod.ensureAuthReady();
    expect(authMod.getCurrentUser()?.did).toBe("did:plc:alice");

    for (const loadedDid of ["did:plc:alice", "did:plc:bob"]) {
      const router = createMemoryRouter(
        [
          {
            path: "/",
            loader: () => ({
              user: {
                did: loadedDid,
                handle: "u.test",
                pdsUrl: "https://pds.test",
              },
            }),
            element: (
              <AccountRoute>
                <span data-testid="secret">protected-editor</span>
              </AccountRoute>
            ),
          },
        ],
        { initialEntries: ["/"] },
      );

      const tree = await mountReact(<RouterProvider router={router} />);
      try {
        const present =
          tree.container.querySelector("[data-testid='secret']") !== null;
        expect(present).toBe(loadedDid === "did:plc:alice");
      } finally {
        await tree.unmount();
      }
    }
  });
});

describe("LoginModal lifecycle invariants", () => {
  it("always restores document.body.style.overflow and opener focus across open/close/cancel/backdrop cycles", async () => {
    // JSDOM does not implement HTMLDialogElement.prototype.showModal/close natively.
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute("open");
    };

    await resetAuthToSignedOut();

    type ModalOp = "open" | "closeButton" | "backdropClick" | "cancelEvent";
    const opArb = fc.constantFrom<ModalOp>(
      "open",
      "closeButton",
      "backdropClick",
      "cancelEvent",
    );

    await checkAsyncProperty(
      fc.asyncProperty(
        fc.constantFrom("", "auto", "scroll"),
        fc.array(opArb, { minLength: 2, maxLength: 10 }),
        async (initialOverflow, ops) => {
          document.body.style.overflow = initialOverflow;
          let openLoginFn!: () => void;

          function Opener() {
            const { openLogin } = useLoginModal();
            openLoginFn = openLogin;
            return (
              <button type="button" data-testid="opener" onClick={openLogin}>
                open
              </button>
            );
          }

          const tree = await mountReact(
            <MemoryRouter initialEntries={["/"]}>
              <LoginModalProvider>
                <Opener />
                <LoginModal />
              </LoginModalProvider>
            </MemoryRouter>,
          );

          let isOpen = false;
          let wasEverOpened = false;
          try {
            const opener = tree.container.querySelector(
              "[data-testid='opener']",
            ) as HTMLButtonElement;

            for (const op of ops) {
              if (op === "open") {
                if (!isOpen) {
                  opener.focus();
                  await act(async () => {
                    openLoginFn();
                  });
                  isOpen = true;
                  wasEverOpened = true;
                }
              } else if (isOpen) {
                const dialog = tree.container.querySelector("dialog")!;
                if (op === "closeButton") {
                  const btn = dialog.querySelector(
                    "button[aria-label='Close']",
                  ) as HTMLButtonElement;
                  await act(async () => {
                    btn.click();
                  });
                } else if (op === "backdropClick") {
                  await act(async () => {
                    dialog.click();
                  });
                } else {
                  await act(async () => {
                    dialog.dispatchEvent(
                      new Event("cancel", { bubbles: false, cancelable: true }),
                    );
                  });
                }
                isOpen = false;
              }

              const dialogNow = tree.container.querySelector("dialog");
              expect(dialogNow !== null).toBe(isOpen);
              expect(document.body.style.overflow).toBe(
                isOpen ? "hidden" : initialOverflow,
              );
              if (!isOpen && wasEverOpened) {
                expect(document.activeElement).toBe(opener);
              } else if (isOpen) {
                await pressKey(dialogNow!, "Tab");
              }
            }
          } finally {
            await tree.unmount();
            expect(document.body.style.overflow).toBe(initialOverflow);
          }
        },
      ),
      { numRuns: 16, maxRuns: 24 },
    );
  });
});
