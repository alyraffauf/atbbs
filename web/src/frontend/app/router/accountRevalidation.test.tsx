// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, it, vi } from "vitest";
import AccountRoute from "../../features/auth/components/AccountRoute";
import type { AuthSnapshot, AuthUser } from "../../features/auth/auth";
import { syncAccountRoutesWithAuth } from "./accountRevalidation";

const authState = vi.hoisted(() => ({
  snapshot: {
    status: "signedIn",
    user: { did: "did:plc:alice", handle: "alice.test", pdsUrl: "" },
    writer: null,
  } as AuthSnapshot,
  listeners: new Set<() => void>(),
}));

vi.mock("../../features/auth/auth", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useAuth: () => ({
      ...useSyncExternalStore(
        (listener) => {
          authState.listeners.add(listener);
          return () => authState.listeners.delete(listener);
        },
        () => authState.snapshot,
        () => authState.snapshot,
      ),
      login: vi.fn(),
      logout: vi.fn(),
    }),
  };
});

function setAuth(snapshot: AuthSnapshot) {
  authState.snapshot = snapshot;
  authState.listeners.forEach((listener) => listener());
}

it("revalidates a mounted account route on settled account changes and withholds mismatched children", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const alice: AuthUser = {
    did: "did:plc:alice",
    handle: "alice.test",
    pdsUrl: "",
  };
  const bob: AuthUser = {
    did: "did:plc:bob",
    handle: "bob.test",
    pdsUrl: "",
  };
  setAuth({ status: "signedIn", user: alice, writer: null });

  const loader = vi.fn(() => ({ user: authState.snapshot.user ?? alice }));
  const router = createMemoryRouter(
    [
      {
        path: "/account/edit",
        loader,
        handle: { requiresAccount: true },
        element: (
          <AccountRoute>
            <p>Editor</p>
          </AccountRoute>
        ),
      },
    ],
    { initialEntries: ["/account/edit"] },
  );
  const unsubscribe = syncAccountRoutesWithAuth(router, (listener) => {
    const wrapped = () => listener(authState.snapshot);
    authState.listeners.add(wrapped);
    return () => authState.listeners.delete(wrapped);
  });

  const container = document.createElement("div");
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(<RouterProvider router={router} />);
    });
    await vi.waitFor(() => expect(container.textContent).toContain("Editor"));
    expect(loader).toHaveBeenCalledTimes(1);

    // Loading state withholds children without triggering revalidation yet.
    await act(async () => {
      setAuth({ status: "loading", user: null, writer: null });
    });
    expect(container.textContent).toBe("");
    expect(loader).toHaveBeenCalledTimes(1);

    // Settling on a different account revalidates the route.
    await act(async () => {
      setAuth({ status: "signedIn", user: bob, writer: null });
    });
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(container.textContent).toContain("Editor"));
  } finally {
    unsubscribe();
    await act(async () => root.unmount());
    router.dispose();
    vi.unstubAllGlobals();
  }
});
