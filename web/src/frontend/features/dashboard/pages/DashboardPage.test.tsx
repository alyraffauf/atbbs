// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { fetchActivityResult, fetchMyThreads } from "@atbbs/core/dashboard";
import DashboardPage from "./DashboardPage";

vi.mock("../../auth/auth", () => ({ useAuth: () => ({ writer: null }) }));
vi.mock("@atbbs/core/dashboard", () => ({
  fetchActivityResult: vi.fn(),
  fetchMyThreads: vi.fn(),
}));
vi.mock("@atbbs/core/community", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/core/community")>()),
  fetchDiscoveryResult: async () => ({ items: [], isPartial: false }),
  fetchHomeSysopInfo: async () => ({ hasBBS: false, bbsName: null }),
  fetchPins: async () => [],
}));

it("retries failed activity and waits to scan threads until the Threads view opens", async () => {
  const user = {
    did: "did:plc:viewer",
    handle: "viewer.example",
    pdsUrl: "https://pds.example",
  };
  vi.mocked(fetchActivityResult)
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ items: [], isPartial: false });
  vi.mocked(fetchMyThreads).mockResolvedValue([]);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const container = document.createElement("div");
  const root = createRoot(container);
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find(
      (element) => element.textContent === label,
    );
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <DashboardPage user={user} />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "activity",
      ),
    );
    expect(fetchMyThreads).not.toHaveBeenCalled();

    await act(async () => button("Retry")?.click());
    await vi.waitFor(() =>
      expect(container.textContent).toContain("No activity yet."),
    );
    expect(fetchActivityResult).toHaveBeenCalledTimes(2);

    await act(async () => button("Threads")?.click());
    await vi.waitFor(() => expect(fetchMyThreads).toHaveBeenCalledOnce());
  } finally {
    await act(async () => root.unmount());
    client.clear();
    vi.unstubAllGlobals();
  }
});
